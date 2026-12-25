// Per-note account sync. The server stores each file body as a
// content-addressed object and keeps a path manifest. Only changed files
// transfer, directly to and from S3 through short-lived signed URLs.
import { attachmentType } from "../attachment.mjs";
import { digest, utf8 } from "./crypto";
import { conflictName, validPath, type Files } from "./engine";

export type CloudState = { version: 2; revision: number; base: Files };
export type CloudResult = {
  files: Files;
  state: CloudState;
  conflicts: string[];
  uploaded: number;
  downloaded: number;
  deleted: number;
  pending: number;
};
type Entry = { h: string; s: number; t: number };
type Manifest = { version: 2; revision: number; files: Record<string, Entry> };
export type CloudOptions = {
  files: Files;
  base?: Files;
  signal?: AbortSignal;
  // Adds the account header and same-origin credentials.
  api: (path: string, body: object, signal: AbortSignal) => Promise<Response>;
  storage: string;
};
const MAX_RETRIES = 3,
  BATCH = 500,
  COMMIT = 1000,
  PARALLEL = 8;
const lower = (s: string) => s.normalize("NFC").toLowerCase();
const attachmentChanged =
  "An attachment was changed or deleted. Restore the original and import a new copy under a different name before syncing: ";

export class CloudError extends Error {
  constructor(
    message: string,
    public status = 0,
  ) {
    super(message);
  }
}

async function call(options: CloudOptions, path: string, body: object, signal: AbortSignal) {
  let res: Response;
  try {
    res = await options.api(path, body, signal);
  } catch (e) {
    signal.throwIfAborted();
    throw e;
  }
  if (res.headers.get("X-Slate-Sync") !== "1") throw new CloudError("Account sync is unavailable. Fillament will retry.");
  if (res.status === 401 || res.status === 403)
    throw new CloudError("Sign in with the same account to resume sync.", res.status);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new CloudError(data?.error || "Sync service rejected the request (HTTP " + res.status + ").", res.status);
  return data;
}
function checkOrigin(options: CloudOptions, url: string) {
  if (new URL(url).origin !== options.storage) throw new CloudError("Unexpected storage endpoint");
}
async function transfer(options: CloudOptions, url: string, init: RequestInit, signal: AbortSignal) {
  checkOrigin(options, url);
  return fetch(url, {
    ...init,
    signal,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
}
async function pool<T>(items: T[], task: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARALLEL, items.length) }, async () => {
      while (next < items.length) await task(items[next++]);
    }),
  );
}

export async function remoteRevision(options: CloudOptions, signal: AbortSignal) {
  return (await call(options, "/v2/manifest", {}, signal)).revision as number;
}
async function loadManifest(options: CloudOptions, signal: AbortSignal): Promise<Manifest> {
  const grant = await call(options, "/v2/manifest", {}, signal);
  if (!grant.url) return { version: 2, revision: 0, files: {} };
  const res = await transfer(options, grant.url, { headers: grant.condition }, signal);
  // The manifest moved on between grant and download: start over.
  if (res.status === 412) throw new CloudError("Manifest changed", 409);
  if (!res.ok) throw new CloudError("Could not read the notes manifest (HTTP " + res.status + ").");
  const manifest = await res.json();
  if (manifest?.version !== 2 || !Number.isSafeInteger(manifest.revision) || typeof manifest.files !== "object")
    throw new CloudError("Invalid notes manifest.");
  return manifest;
}
async function download(options: CloudOptions, hashes: string[], signal: AbortSignal) {
  const out = new Map<string, string>();
  for (let i = 0; i < hashes.length; i += BATCH) {
    const batch = hashes.slice(i, i + BATCH);
    const { urls } = await call(options, "/v2/read", { hashes: batch }, signal);
    await pool(batch, async (hash) => {
      const res = await transfer(options, urls[hash], {}, signal);
      if (!res.ok) throw new CloudError("Could not download a note (HTTP " + res.status + ").");
      const text = await res.text();
      if ((await digest(text)) !== hash) throw new CloudError("A downloaded note failed its integrity check.");
      out.set(hash, text);
    });
  }
  return out;
}
async function upload(options: CloudOptions, blobs: Map<string, string>, signal: AbortSignal) {
  const list = [...blobs.entries()].map(([hash, text]) => ({ hash, text, bytes: utf8(text) }));
  for (let i = 0; i < list.length; i += BATCH) {
    const batch = list.slice(i, i + BATCH);
    const { urls } = await call(
      options,
      "/v2/upload",
      { blobs: batch.map((b) => ({ hash: b.hash, size: b.bytes.length })) },
      signal,
    );
    await pool(batch, async (b) => {
      const grant = urls[b.hash];
      const res = await transfer(options, grant.url, { method: "PUT", body: b.bytes, headers: grant.condition }, signal);
      // 412: identical bytes already stored under this hash.
      if (!res.ok && res.status !== 412) throw new CloudError("Could not upload a note (HTTP " + res.status + ").");
    });
  }
}

function merge(local: Files, localHash: Files, base: Files, remote: Manifest) {
  const files: Files = {};
  const copies: { path: string; hash: string; source: "local" | "remote" }[] = [];
  const need = new Set<string>();
  const take = new Map<string, string>();
  const paths = new Set([...Object.keys(local), ...Object.keys(remote.files), ...Object.keys(base)]);
  for (const key of paths) {
    const l = localHash[key],
      r = remote.files[key]?.h,
      b = base[key];
    if (
      attachmentType(key) &&
      ((b !== undefined && (b !== l || b !== r)) || (b === undefined && l !== undefined && r !== undefined && l !== r))
    )
      throw Error(attachmentChanged + key);
    if (l === r || (b === r && l !== b)) {
      if (l !== undefined) files[key] = local[key];
    } else if (b === l) {
      if (r !== undefined) {
        take.set(key, r);
        need.add(r);
      }
    } else {
      // Keep the remote original on edit/edit. Edit/delete removes the
      // original and keeps the edited bytes in a deterministic conflict copy.
      if (l !== undefined && r !== undefined) {
        take.set(key, r);
        need.add(r);
      }
      if (l !== undefined) copies.push({ path: key, hash: l, source: "local" });
      else {
        copies.push({ path: key, hash: r!, source: "remote" });
        need.add(r!);
      }
    }
  }
  return { files, take, need, copies };
}

// Callers must save the returned state only after applying result.files.
export async function runCloudSync(options: CloudOptions): Promise<CloudResult> {
  const signal = options.signal ?? new AbortController().signal;
  const local = { ...options.files };
  for (const key of Object.keys(local))
    if (!validPath(key))
      throw Error("Unsupported sync path. Use visible relative Markdown, Canvas, Base or supported media paths without reserved characters.");
  const localHash: Files = {};
  for (const key of Object.keys(local)) localHash[key] = await digest(local[key]);
  const base = options.base ?? {};
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      const remote = await loadManifest(options, signal);
      const { files, take, need, copies } = merge(local, localHash, base, remote);
      const fetched = await download(options, [...need], signal);
      for (const [key, hash] of take) files[key] = fetched.get(hash)!;
      const occupied = new Map(Object.keys(files).map((k) => [lower(k), k]));
      const conflicts: string[] = [];
      for (const { path, hash, source } of copies) {
        const text = source === "local" ? local[path] : fetched.get(hash)!;
        const key = conflictName(path, hash, occupied, files, text);
        files[key] = text;
        occupied.set(lower(key), key);
        conflicts.push(key);
      }
      const state: Files = {};
      for (const key of Object.keys(files))
        state[key] = take.has(key)
          ? take.get(key)!
          : files[key] === local[key]
            ? localHash[key]
            : await digest(files[key]);
      const known = new Set(Object.values(remote.files).map((f) => f.h));
      const blobs = new Map<string, string>();
      const put: [string, { hash: string; size: number }][] = [];
      for (const [key, hash] of Object.entries(state))
        if (remote.files[key]?.h !== hash) {
          put.push([key, { hash, size: utf8(files[key]).length }]);
          if (!known.has(hash)) blobs.set(hash, files[key]);
        }
      const removed = Object.keys(remote.files).filter((k) => state[k] === undefined);
      await upload(options, blobs, signal);
      let revision = remote.revision,
        pending = 0;
      const ops: (["put", string, { hash: string; size: number }] | ["delete", string])[] = [
        ...removed.map((k) => ["delete", k] as ["delete", string]),
        ...put.map(([k, e]) => ["put", k, e] as ["put", string, { hash: string; size: number }]),
      ];
      // Deletions go first so a rename that only changes letter case fits
      // one commit, and large first syncs split into bounded commits.
      for (let i = 0; i < ops.length; i += COMMIT) {
        const batch = ops.slice(i, i + COMMIT);
        const result = await call(
          options,
          "/v2/commit",
          {
            revision,
            put: Object.fromEntries(batch.filter((o) => o[0] === "put").map((o) => [o[1], o[2]])),
            delete: batch.filter((o) => o[0] === "delete").map((o) => o[1]),
          },
          signal,
        );
        revision = result.revision;
        pending = result.pending;
      }
      const downloaded = Object.keys(files).filter((k) => local[k] !== files[k]).length;
      return {
        files,
        state: { version: 2, revision, base: state },
        conflicts,
        uploaded: put.length + removed.length,
        downloaded,
        deleted: Object.keys(local).filter((k) => files[k] === undefined).length,
        pending,
      };
    } catch (e) {
      if (!(e instanceof CloudError && e.status === 409) || attempt + 1 >= MAX_RETRIES) throw e;
    }
  }
}

// Embedding runs on the server after each commit; continue any remainder.
export async function finishIndexing(options: CloudOptions, signal: AbortSignal) {
  for (let i = 0; i < 10; i++) {
    const { pending } = await call(options, "/v2/index", {}, signal);
    if (!pending) return;
  }
}
