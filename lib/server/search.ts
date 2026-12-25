// Hybrid search over notes with S3 Vectors: local sentence embeddings for
// meaning plus the index's built-in BM25 text search for exact terms.
import { createHash } from "node:crypto";
import {
  GetObjectCommand,
  PutObjectCommand,
} from "@aws-sdk/client-s3";
import {
  CreateIndexCommand,
  GetIndexCommand,
  PutVectorsCommand,
  DeleteVectorsCommand,
  QueryVectorsCommand,
  type PutInputVector,
} from "@aws-sdk/client-s3vectors";
import { embed } from "../../dense.mjs";
import type { Clients, Storage } from "./clients";
import { isNote, type createStore } from "./store";

export const MODEL = "potion-base-8M-96d-3bit";
const DIMENSION = 96;
const CHUNK = 1200;
const MAX_CHUNKS = 200;
const BATCH = 100;

type Indexed = Record<string, { h: string; n: number }>;
/** What is indexed; `stale` is what another model indexed, still to be removed. */
type State = { model: string; files: Indexed; stale?: Indexed };

const missing = (e: any) =>
  e?.name === "NotFoundException" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
const pathId = (path: string) => createHash("sha256").update(path).digest("hex").slice(0, 40);

export function chunks(text: string) {
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
  const blocks = body.split(/\n(?=#{1,6} )|\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const out: string[] = [];
  let current = "";
  const flush = () => {
    if (current) out.push(current);
    current = "";
  };
  for (let block of blocks) {
    while (block.length > CHUNK) {
      flush();
      const cut = block.lastIndexOf(" ", CHUNK);
      const at = cut > CHUNK / 2 ? cut : CHUNK;
      out.push(block.slice(0, at).trim());
      block = block.slice(at).trim();
    }
    if (current && current.length + block.length + 2 > CHUNK) flush();
    current = current ? current + "\n\n" + block : block;
  }
  flush();
  return out.slice(0, MAX_CHUNKS);
}
const title = (path: string) => path.split("/").pop()!.replace(/\.md$/i, "");
function vector(text: string): number[] | null {
  const v = embed(text);
  return v.some((x) => x !== 0) ? Array.from(v) : null;
}

export function createSearch({
  s3,
  vectors,
  bucket,
  vectorBucket,
  store,
  now = Date.now,
}: {
  s3: Storage;
  vectors: Clients["vectors"];
  bucket: string;
  vectorBucket?: string;
  store: Pick<ReturnType<typeof createStore>, "loadManifest" | "readBlob">;
  now?: () => number;
}) {
  const ensured = new Set<string>();
  const indexName = (account: string) => "n-" + account.slice(0, 60);
  const stateKey = (account: string) => "v2/" + account + "/index.json";

  async function ensureIndex(account: string) {
    const indexName_ = indexName(account);
    if (ensured.has(indexName_)) return indexName_;
    try {
      await vectors.send(new GetIndexCommand({ vectorBucketName: vectorBucket, indexName: indexName_ }));
    } catch (e: any) {
      if (!missing(e)) throw e;
      try {
        await vectors.send(
          new CreateIndexCommand({
            vectorBucketName: vectorBucket,
            indexName: indexName_,
            dataType: "float32",
            dimension: DIMENSION,
            distanceMetric: "cosine",
            metadataConfiguration: {
              nonFilterableMetadataKeys: ["path", "text"],
              textSearchConfigurations: [{ metadataKey: "text" }],
            },
          }),
        );
      } catch (e: any) {
        if (e?.name !== "ConflictException") throw e;
      }
    }
    ensured.add(indexName_);
    return indexName_;
  }
  async function loadState(account: string): Promise<{ state: State; etag?: string }> {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: stateKey(account) }));
      const state = JSON.parse(await r.Body!.transformToString());
      if (state.model !== MODEL) return { state: { model: MODEL, files: {}, stale: state.files }, etag: r.ETag };
      return { state, etag: r.ETag };
    } catch (e: any) {
      if (missing(e)) return { state: { model: MODEL, files: {} }, etag: undefined };
      throw e;
    }
  }
  async function saveState(account: string, state: State, etag?: string) {
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: stateKey(account),
          Body: JSON.stringify(state),
          ContentType: "application/json",
          ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
        }),
      );
      return true;
    } catch (e: any) {
      // Another invocation indexed concurrently. Its state wins; work repeats safely.
      if ([409, 412].includes(e?.$metadata?.httpStatusCode)) return false;
      throw e;
    }
  }
  const keysFor = (path: string, from: number, to: number) => Array.from({ length: Math.max(0, to - from) }, (_, i) => pathId(path) + ":" + (from + i));
  async function remove(index: string, keys: string[]) {
    for (let i = 0; i < keys.length; i += 500)
      await vectors.send(
        new DeleteVectorsCommand({ vectorBucketName: vectorBucket, indexName: index, keys: keys.slice(i, i + 500) }),
      );
  }

  // Brings the vector index up to date with the manifest within a time budget.
  // Remaining work is reported so callers can continue later.
  async function catchUp(account: string, budget = 8000) {
    const start = now();
    const { manifest } = await store.loadManifest(account);
    const { state, etag } = await loadState(account);
    const notes = Object.entries(manifest.files).filter(([p]) => isNote(p));
    const live = new Map(notes.map(([p, f]) => [p, f.h]));
    const removals = Object.keys(state.files).filter((p) => !live.has(p));
    const stale = state.stale ? Object.entries(state.stale) : [];
    const updates = notes.filter(([p, f]) => state.files[p]?.h !== f.h);
    if (!removals.length && !updates.length && !stale.length) return { pending: 0 };
    const index = await ensureIndex(account);
    for (const [path, old] of stale) {
      if (now() - start > budget) break;
      await remove(index, keysFor(path, 0, old.n));
      delete state.stale![path];
    }
    if (state.stale && !Object.keys(state.stale).length) delete state.stale;
    for (const path of removals) {
      if (now() - start > budget) break;
      await remove(index, keysFor(path, 0, state.files[path].n));
      delete state.files[path];
    }
    for (const [path, { h }] of updates) {
      if (now() - start > budget) break;
      const text = await store.readBlob(account, h);
      const parts = chunks(text);
      const items: PutInputVector[] = [];
      parts.forEach((part, i) => {
        const data = vector(title(path) + "\n" + part);
        if (data)
          items.push({
            key: pathId(path) + ":" + i,
            data: { float32: data },
            metadata: { path, text: part },
          });
      });
      for (let i = 0; i < items.length; i += BATCH)
        await vectors.send(
          new PutVectorsCommand({ vectorBucketName: vectorBucket, indexName: index, vectors: items.slice(i, i + BATCH) }),
        );
      const indexed = new Set(items.map((x) => x.key));
      const old = state.files[path]?.n || 0;
      await remove(index, keysFor(path, 0, Math.max(old, parts.length)).filter((k) => !indexed.has(k)));
      state.files[path] = { h, n: parts.length };
    }
    await saveState(account, state, etag);
    const left =
      notes.filter(([p, f]) => state.files[p]?.h !== f.h).length +
      Object.keys(state.files).filter((p) => !live.has(p)).length +
      Object.keys(state.stale || {}).length;
    return { pending: left };
  }

  async function search(account: string, input: unknown, limit = 10) {
    if (typeof input !== "string" || !input.trim()) return [];
    const query = input.trim().slice(0, 1000);
    limit = Math.max(1, Math.min(20, Math.floor(limit) || 10));
    await catchUp(account, 2500);
    const { manifest } = await store.loadManifest(account);
    const index = await ensureIndex(account);
    const queryVector = vector(query);
    const r = await vectors.send(
      new QueryVectorsCommand({
        vectorBucketName: vectorBucket,
        indexName: index,
        topK: Math.min(100, limit * 4),
        ...(queryVector ? { queryVector: { float32: queryVector } } : {}),
        queryTexts: [{ metadataKey: "text", text: query }],
        returnMetadata: true,
        returnDistance: true,
        returnScores: true,
      }),
    );
    const results = new Map<string, { path: string; snippet: string; rank: number }>();
    let rank = 0;
    for (const v of r.vectors || []) {
      const metadata = v.metadata as { path?: string; text?: string } | undefined;
      const path = metadata?.path;
      rank++;
      if (!path || !manifest.files[path] || results.has(path)) continue;
      results.set(path, { path, snippet: String(metadata.text || "").slice(0, 500), rank });
    }
    // Title matches catch short notes whose body says little.
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const titled = Object.keys(manifest.files)
      .filter((p) => isNote(p) && !results.has(p) && terms.every((t) => p.toLowerCase().includes(t)))
      .slice(0, limit);
    const ordered = [
      ...titled.map((path) => ({ path, snippet: "", rank: 0 })),
      ...[...results.values()],
    ].slice(0, limit);
    return ordered.map(({ path, snippet }) => ({
      path,
      snippet,
      updated: new Date(manifest.files[path].t).toISOString(),
    }));
  }

  return { catchUp, search, ensureIndex, indexName };
}
