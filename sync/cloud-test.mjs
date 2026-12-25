// Per-note account sync: the browser engine (sync/cloud.ts) against the real
// Lambda handlers and in-memory S3. Covers merges, conflicts, renames,
// attachments, agent edits, large first syncs and migration from snapshots.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = await fs.mkdtemp(path.join(os.tmpdir(), "fillament-cloud-"));
await build({
  configFile: false,
  logLevel: "error",
  build: {
    outDir: out,
    lib: {
      entry: {
        cloud: path.join(here, "cloud.ts"),
        engine: path.join(here, "engine.ts"),
        crypto: path.join(here, "crypto.ts"),
      },
      formats: ["es"],
      fileName: (_, name) => name + ".mjs",
    },
    rollupOptions: { output: { chunkFileNames: "[hash].mjs" } },
  },
});
const load = (name) => import(pathToFileURL(path.join(out, name + ".mjs")));
const { runCloudSync, remoteRevision } = await load("cloud");
const { runSync, legacyBase } = await load("engine");
const { generateSecret } = await load("crypto");

const account = createHash("sha256").update("kettle:one").digest("hex");
Object.assign(process.env, {
  ALLOWED_ACCOUNTS: "",
  VAULT_BUCKET: "kettle-test-only",
  VECTOR_BUCKET: "kettle-test-vectors",
  AWS_REGION: "ap-southeast-2",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  AWS_EC2_METADATA_DISABLED: "true",
});
const cloudDir = path.join(here, "../cloud");
process.chdir(path.join(cloudDir, "bundle"));
const require_ = (await import("node:module")).createRequire(import.meta.url);
const { useClients, notesRequest } = require_(path.join(cloudDir, "bundle/index.cjs"));
const { fakeS3, fakeVectors, fakeSign, storageRequest } = await import(pathToFileURL(path.join(cloudDir, "fakes.mjs")));

const storage = "https://storage.test";
const s3 = fakeS3();
const { store } = useClients({ s3, vectors: fakeVectors(), sign: fakeSign(storage) });
const transfers = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input));
  if (url.origin !== storage) return realFetch(input, init);
  const method = init.method || "GET";
  transfers.push(method);
  const headers = Object.fromEntries(Object.entries(init.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
  const body = init.body ? Buffer.from(init.body) : Buffer.alloc(0);
  const r = storageRequest(s3, method, url, headers, body);
  return new Response(r.body ?? null, { status: r.status });
};
const api = async (route, body) => {
  const r = await notesRequest(route, account, JSON.parse(JSON.stringify(body)));
  return new Response(r.body, { status: r.statusCode, headers: r.headers });
};
const options = { api, storage };
// A device keeps its files and the base hashes from its last sync.
function device(files = {}, base) {
  return {
    files,
    base,
    async sync() {
      const r = await runCloudSync({ ...options, files: this.files, base: this.base });
      this.files = r.files;
      this.base = r.state.base;
      return r;
    },
  };
}
const remote = async () => {
  const { manifest } = await store.loadManifest(account);
  const files = {};
  for (const [k, e] of Object.entries(manifest.files)) files[k] = await store.readBlob(account, e.h);
  return files;
};

try {
  const a = device({ "a.md": "alpha", "b.md": "beta", "img.png": "base64:AAAA" });
  const first = await a.sync();
  assert.equal(first.uploaded, 3);
  assert.deepEqual(await remote(), a.files);
  const b = device();
  const pulled = await b.sync();
  assert.equal(pulled.downloaded, 3);
  assert.deepEqual(b.files, a.files);
  console.log("PASS first upload and second-device pull");

  a.files = { ...a.files, "a.md": "alpha 2" };
  delete b.files["b.md"];
  await a.sync();
  await b.sync();
  assert.deepEqual(b.files, { "a.md": "alpha 2", "img.png": "base64:AAAA" });
  await a.sync();
  assert.deepEqual(a.files, b.files);
  console.log("PASS independent edit and deletion converge");

  a.files = { ...a.files, "a.md": "left" };
  b.files = { ...b.files, "a.md": "right" };
  await a.sync();
  const clash = await b.sync();
  assert.equal(clash.conflicts.length, 1);
  assert.equal(b.files["a.md"], "left");
  assert.equal(b.files[clash.conflicts[0]], "right");
  assert.match(clash.conflicts[0], /^a \(conflict [0-9a-f]{12}\)\.md$/);
  await a.sync();
  assert.deepEqual(a.files, b.files);
  console.log("PASS edit/edit keeps the remote original and a local conflict copy");

  transfers.length = 0;
  const moved = { ...a.files, "Folder/a.md": a.files["a.md"] };
  delete moved["a.md"];
  a.files = moved;
  await a.sync();
  assert.ok(!transfers.includes("PUT"), "a rename uploads no file bodies");
  await b.sync();
  assert.deepEqual(b.files, a.files);
  console.log("PASS renames reuse stored bodies");

  b.files = { ...b.files, "img.png": "base64:BBBB" };
  await assert.rejects(b.sync(), /attachment was changed/);
  b.files = { ...b.files, "img.png": "base64:AAAA" };
  console.log("PASS attachments stay immutable");

  await store.writeFile(account, "Inbox.md", "from an agent", { by: "agent:test" });
  await b.sync();
  assert.equal(b.files["Inbox.md"], "from an agent");
  console.log("PASS agent edits sync to devices");

  const many = device(Object.fromEntries(Array.from({ length: 2300 }, (_, i) => ["Bulk/" + i + ".md", "note " + i])), b.base);
  Object.assign(many.files, b.files);
  const before = await remoteRevision(options, new AbortController().signal);
  await many.sync();
  assert.equal(await remoteRevision(options, new AbortController().signal), before + 3);
  assert.equal(Object.keys(await remote()).length, Object.keys(many.files).length);
  console.log("PASS large first sync splits into bounded commits");

  // Migration: two devices on the encrypted snapshot protocol. The first
  // moves to per-note storage; the second keeps its snapshot baseline.
  s3.objects.clear();
  const secret = generateSecret();
  let snapshot = null;
  const v1 = async (url, init) => {
    if (init.method === "PUT") {
      const put = JSON.parse(init.body);
      if (put.revision !== (snapshot?.revision || 0)) return new Response("{}", { status: 409, headers: { "X-Slate-Sync": "1" } });
      snapshot = { revision: put.revision + 1, payload: put.payload };
      return new Response(JSON.stringify({ revision: snapshot.revision }), { headers: { "X-Slate-Sync": "1" } });
    }
    if (!snapshot) return new Response("{}", { status: 404, headers: { "X-Slate-Sync": "1" } });
    return new Response(JSON.stringify(snapshot), { headers: { "X-Slate-Sync": "1" } });
  };
  const legacy = { endpoint: "https://legacy.test", secret, fetcher: v1, initialize: true };
  const old = { "keep.md": "same", "gone.md": "delete me", "edit.md": "v1" };
  const one = await runSync({ ...legacy, files: old });
  const two = await runSync({ ...legacy, files: {} });
  assert.deepEqual(two.files, old);
  // Device one migrates, then deletes and edits in per-note storage.
  const mover = device({ ...one.files });
  await mover.sync();
  delete mover.files["gone.md"];
  mover.files["edit.md"] = "v2";
  await mover.sync();
  // Device two edited offline before it ever saw per-note storage.
  const late = device({ ...two.files, "keep.md": "same", "offline.md": "made offline" }, await legacyBase(secret, two.state));
  const migrated = await late.sync();
  assert.deepEqual(late.files, { "keep.md": "same", "edit.md": "v2", "offline.md": "made offline" });
  assert.deepEqual(migrated.conflicts, []);
  assert.deepEqual(await remote(), late.files);
  console.log("PASS migration keeps remote deletions, edits and offline notes");
  // Without a baseline nothing is deleted; differences become conflict copies.
  const stranger = device({ "edit.md": "different" });
  const copy = await stranger.sync();
  assert.equal(copy.conflicts.length, 1);
  assert.equal(stranger.files["edit.md"], "v2");
  console.log("PASS joining without a baseline never deletes");
} finally {
  globalThis.fetch = realFetch;
  await fs.rm(out, { recursive: true, force: true });
}
