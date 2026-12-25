// Server-readable note storage. Each file body is one content-addressed S3
// object; a per-account manifest maps paths to those objects. The bucket's
// default SSE-KMS key encrypts everything at rest and TLS covers transit.
import { createHash } from "node:crypto";
import {
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectsCommand,
} from "@aws-sdk/client-s3";
import { attachmentType } from "../../attachment.mjs";
import type { Clients, Storage } from "./clients";
import { Conflict, Invalid } from "./errors";

export const MAX_BLOB = 16 * 1024 * 1024;
export const MAX_FILES = 50000;
export const MAX_OPS = 1000;
export const MAX_GRANTS = 500;
const ORPHAN_DAYS = 7;

type FileEntry = { h: string; s: number; t: number; by?: string };
export type Manifest = {
  version: 2;
  revision: number;
  /** By path: content hash, size, time and who wrote it. */
  files: Record<string, FileEntry>;
  /** Unreferenced hashes and when they became so. */
  orphans: Record<string, number>;
};

const validHash = (h: unknown): h is string => typeof h === "string" && /^[A-Za-z0-9_-]{43}$/.test(h);
export const hashText = (text: string) =>
  createHash("sha256").update(text, "utf8").digest("base64url");
const toBase64 = (hash: string) => Buffer.from(hash, "base64url").toString("base64");
const lower = (s: string) => s.normalize("NFC").toLowerCase();
const utf8Length = (s: string) => Buffer.byteLength(s, "utf8");

// Mirrors sync/engine.ts validPath so every client accepts what the server stores.
export function validPath(k: unknown): k is string {
  if (
    typeof k !== "string" ||
    !k ||
    k.length > 1024 ||
    utf8Length(k) > 1024 ||
    /[\ud800-\udfff]/u.test(k) ||
    (!/\.(md|canvas|base)$/i.test(k) && !attachmentType(k))
  )
    return false;
  return k
    .split("/")
    .every(
      (p) =>
        p &&
        p.length <= 255 &&
        utf8Length(p) <= 255 &&
        !p.startsWith(".") &&
        !/[ .]$/.test(p) &&
        !/[<>:"\\|?*\x00-\x1f\x7f]/.test(p) &&
        !/^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
    );
}
export const isNote = (path: string) => /\.md$/i.test(path);

function checkLayout(files: Manifest["files"]) {
  const names = new Set<string>(),
    folders = new Set<string>();
  for (const key of Object.keys(files)) {
    const path = lower(key);
    if (names.has(path))
      throw new Invalid("Two paths differ only in case or Unicode spelling: " + key);
    names.add(path);
    let prefix = "";
    for (const part of path.split("/").slice(0, -1)) {
      prefix += part;
      folders.add(prefix);
      prefix += "/";
    }
  }
  for (const path of folders)
    if (names.has(path)) throw new Invalid("A path is both a folder and a file: " + path);
}

const status = (e: any) => e?.$metadata?.httpStatusCode;
const missing = (e: any) => e?.name === "NoSuchKey" || e?.name === "NotFound" || status(e) === 404;

async function pool<T, R>(items: T[], size: number, task: (item: T, index: number) => Promise<R>) {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await task(items[i], i);
      }
    }),
  );
  return results;
}

export function createStore({
  s3,
  sign,
  bucket,
  now = Date.now,
  maxBytes = Infinity,
}: {
  s3: Storage;
  sign: Clients["sign"];
  bucket: string;
  now?: () => number;
  maxBytes?: number;
}) {
  const root = (account: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/";
  };
  const manifestKey = (account: string) => root(account) + "manifest.json";
  const blobKey = (account: string, hash: unknown) => {
    if (!validHash(hash)) throw new Invalid("Invalid content hash");
    return root(account) + "blobs/" + hash;
  };
  const empty = (): Manifest => ({ version: 2, revision: 0, files: {}, orphans: {} });

  async function loadManifest(account: string): Promise<{ manifest: Manifest; etag?: string }> {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: manifestKey(account) }));
      const manifest = JSON.parse(await r.Body!.transformToString());
      if (manifest?.version !== 2 || !Number.isSafeInteger(manifest.revision))
        throw Error("Damaged manifest");
      manifest.orphans ||= {};
      return { manifest, etag: r.ETag };
    } catch (e: any) {
      if (missing(e)) return { manifest: empty(), etag: undefined };
      throw e;
    }
  }
  async function saveManifest(account: string, manifest: Manifest, etag?: string) {
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: manifestKey(account),
          Body: JSON.stringify(manifest),
          ContentType: "application/json",
          Metadata: { revision: String(manifest.revision) },
          ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
        }),
      );
    } catch (e: any) {
      if ([409, 412].includes(status(e))) throw new Conflict("Manifest changed");
      throw e;
    }
  }

  // The manifest can outgrow a Lambda response, so clients read it directly.
  async function manifestGrant(account: string) {
    let head;
    try {
      head = await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: manifestKey(account) }));
    } catch (e: any) {
      if (missing(e)) return { revision: 0 };
      throw e;
    }
    const url = await sign(
      s3,
      new GetObjectCommand({ Bucket: bucket, Key: manifestKey(account), IfMatch: head.ETag }),
      { expiresIn: 90, signableHeaders: new Set(["if-match"]) },
    );
    return {
      revision: Number(head.Metadata?.revision || 0),
      url,
      condition: { "If-Match": head.ETag },
    };
  }
  async function exists(account: string) {
    try {
      await s3.send(new HeadObjectCommand({ Bucket: bucket, Key: manifestKey(account) }));
      return true;
    } catch (e: any) {
      if (missing(e)) return false;
      throw e;
    }
  }

  function hashes(list: unknown): unknown[] {
    if (!Array.isArray(list) || !list.length || list.length > MAX_GRANTS)
      throw new Invalid("Request between 1 and " + MAX_GRANTS + " objects");
    return [...new Set(list)];
  }
  async function readGrants(account: string, list: unknown) {
    const urls: Record<string, string> = {};
    for (const hash of hashes(list))
      urls[hash as string] = await sign(
        s3,
        new GetObjectCommand({ Bucket: bucket, Key: blobKey(account, hash) }),
        { expiresIn: 90 },
      );
    return { urls };
  }
  // Content addressing binds each signed upload to its SHA-256, so a client
  // can never place different bytes under a hash the manifest trusts.
  async function uploadGrants(account: string, blobs: unknown) {
    if (!Array.isArray(blobs)) throw new Invalid("Invalid uploads");
    hashes(blobs.map((b) => b?.hash));
    const urls: Record<string, { url: string; condition: Record<string, string> }> = {};
    for (const { hash, size } of blobs) {
      if (!Number.isSafeInteger(size) || size < 0 || size > MAX_BLOB)
        throw new Invalid("Each file must be at most 16 MiB");
      const url = await sign(
        s3,
        new PutObjectCommand({
          Bucket: bucket,
          Key: blobKey(account, hash),
          IfNoneMatch: "*",
          ContentLength: size,
          ChecksumSHA256: toBase64(hash),
        }),
        { expiresIn: 90, signableHeaders: new Set(["content-length", "if-none-match"]) },
      );
      const signed = new URL(url).searchParams.get("X-Amz-SignedHeaders")?.split(";") || [];
      if (!signed.includes("content-length") || !signed.includes("if-none-match"))
        throw Error("Incomplete signature");
      urls[hash] = { url, condition: { "If-None-Match": "*" } };
    }
    return { urls };
  }
  async function verifyBlob(account: string, hash: string, size: number) {
    let head;
    try {
      head = await s3.send(
        new HeadObjectCommand({ Bucket: bucket, Key: blobKey(account, hash), ChecksumMode: "ENABLED" }),
      );
    } catch (e: any) {
      if (missing(e)) throw new Invalid("Upload missing for " + hash);
      throw e;
    }
    if (head.ContentLength !== size || (head.ChecksumSHA256 && head.ChecksumSHA256 !== toBase64(hash)))
      throw new Invalid("Upload does not match " + hash);
  }

  // Applies puts and deletes to exactly the given revision, or fails with
  // Conflict so the caller can merge again from the newer manifest.
  async function commit(account: string, input: Record<string, any>, by = "web") {
    const { revision, put = {}, delete: removed = [] } = input || {};
    if (!Number.isSafeInteger(revision) || revision < 0) throw new Invalid("Invalid revision");
    if (!put || typeof put !== "object" || Array.isArray(put) || !Array.isArray(removed))
      throw new Invalid("Invalid changes");
    const puts = Object.entries<{ hash: string; size: number }>(put);
    if (puts.length + removed.length > MAX_OPS)
      throw new Invalid("Commit at most " + MAX_OPS + " changes at once");
    for (const [path, entry] of puts) {
      if (!validPath(path)) throw new Invalid("Unsupported path: " + path);
      if (!validHash(entry?.hash) || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > MAX_BLOB)
        throw new Invalid("Invalid entry for " + path);
    }
    for (const path of removed) if (typeof path !== "string") throw new Invalid("Invalid deletion");
    const { manifest, etag } = await loadManifest(account);
    if (manifest.revision !== revision) throw new Conflict("Stale revision");
    const referenced = new Set(Object.values(manifest.files).map((f) => f.h));
    const fresh = [...new Map(puts.filter(([, e]) => !referenced.has(e.hash)).map(([, e]) => [e.hash, e.size]))];
    await pool(fresh, 16, ([hash, size]) => verifyBlob(account, hash, size));
    const time = now();
    const files = { ...manifest.files };
    for (const path of removed) delete files[path];
    for (const [path, { hash, size }] of puts)
      if (files[path]?.h !== hash) files[path] = { h: hash, s: size, t: time, by };
    if (Object.keys(files).length > MAX_FILES) throw new Invalid("At most 50,000 files");
    const bytes = Object.values(files).reduce((n, f) => n + f.s, 0);
    const before = Object.values(manifest.files).reduce((n, f) => n + f.s, 0);
    // Shrinking is always allowed so a full workspace can be cleaned up.
    if (bytes > maxBytes && bytes > before)
      throw new Invalid("Storage limit of " + (maxBytes / 1024 ** 3).toFixed(1) + " GiB reached. Delete files to free space.");
    checkLayout(files);
    const live = new Set(Object.values(files).map((f) => f.h));
    const orphans: Manifest["orphans"] = {};
    for (const [hash, at] of Object.entries(manifest.orphans)) if (!live.has(hash)) orphans[hash] = at;
    for (const hash of referenced) if (!live.has(hash)) orphans[hash] ??= time;
    // Expired orphans are unreferenced in both versions, so deleting them
    // first is safe even if this commit then loses the race.
    const expired = Object.keys(orphans)
      .filter((h) => time - orphans[h] > ORPHAN_DAYS * 86400000)
      .slice(0, 1000);
    if (expired.length) {
      await s3.send(
        new DeleteObjectsCommand({
          Bucket: bucket,
          Delete: { Objects: expired.map((h) => ({ Key: blobKey(account, h) })), Quiet: true },
        }),
      );
      for (const h of expired) delete orphans[h];
    }
    const next: Manifest = { version: 2, revision: revision + 1, files, orphans };
    await saveManifest(account, next, etag);
    return next;
  }

  async function readBlob(account: string, hash: string) {
    const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: blobKey(account, hash) }));
    return r.Body!.transformToString();
  }
  async function readFile(account: string, path: string) {
    const { manifest } = await loadManifest(account);
    const entry = manifest.files[path];
    if (!entry) return null;
    return { text: await readBlob(account, entry.h), hash: entry.h, size: entry.s, updated: entry.t };
  }
  async function putBlob(account: string, text: string) {
    const hash = hashText(text);
    const body = Buffer.from(text, "utf8");
    if (body.length > MAX_BLOB) throw new Invalid("Each file must be at most 16 MiB");
    try {
      await s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: blobKey(account, hash),
          Body: body,
          IfNoneMatch: "*",
          ChecksumSHA256: toBase64(hash),
        }),
      );
    } catch (e: any) {
      if (![409, 412].includes(status(e))) throw e;
    }
    return { hash, size: body.length };
  }
  // Server-side writes (agents) retry on concurrent sync instead of failing.
  async function writeFile(
    account: string,
    path: string,
    text: string,
    { expected, by, create }: { expected?: string | null; by?: string; create?: boolean } = {},
  ) {
    if (!validPath(path) || attachmentType(path)) throw new Invalid("Write text notes ending in .md, .canvas or .base");
    const blob = await putBlob(account, text);
    for (let attempt = 0; attempt < 4; attempt++) {
      const { manifest } = await loadManifest(account);
      const current = manifest.files[path];
      if (create && current) throw new Invalid("A file already exists at " + path);
      if (expected !== undefined && (current?.h ?? null) !== expected)
        throw new Conflict("The note changed since it was read");
      try {
        return await commit(account, { revision: manifest.revision, put: { [path]: blob } }, by);
      } catch (e: any) {
        if (!(e instanceof Conflict)) throw e;
      }
    }
    throw new Conflict("Notes are busy. Retry shortly.");
  }

  return {
    loadManifest,
    manifestGrant,
    exists,
    readGrants,
    uploadGrants,
    commit,
    readBlob,
    readFile,
    writeFile,
    manifestKey,
  };
}
