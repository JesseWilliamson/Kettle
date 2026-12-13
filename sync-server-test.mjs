// In-process Worker integration, synthetic users and ephemeral objects only.
// The hosting layer, network, and real R2 are outside the scope of this test.
import assert from "node:assert/strict";
import worker, { route } from "./hosted/worker.mjs";
import { generateSecret, deriveKeys, seal, open } from "./sync/crypto.ts";

class MemoryBucket {
  rows = new Map();
  version = 0;
  collisions = 0;
  // Both contenders must see the old metadata before either can publish.
  raceNextTwo() {
    const both = Promise.withResolvers();
    this.gate = { both, count: 0 };
  }
  async head(id) {
    const old = this.rows.get(id);
    const gate = this.gate;
    if (gate) {
      if (++gate.count === 2) {
        delete this.gate;
        gate.both.resolve();
      }
      await gate.both.promise;
    }
    return old ?? null;
  }
  async get(id) {
    return this.rows.get(id) ?? null;
  }
  async put(id, body, { customMetadata, onlyIf }) {
    const prior = this.rows.get(id);
    assert(
      onlyIf instanceof Headers,
      "Publication must use conditional writes",
    );
    if (onlyIf.has("If-Match")) {
      if (!prior || onlyIf.get("If-Match") !== prior.httpEtag) {
        this.collisions++;
        return null;
      }
    } else {
      assert.equal(onlyIf.get("If-None-Match"), "*");
      if (prior) {
        this.collisions++;
        return null;
      }
    }
    const row = {
      body,
      httpEtag: '"rev-' + ++this.version + '"',
      customMetadata,
    };
    this.rows.set(id, row);
    return row;
  }
}

const origin = "https://slate.invalid";
const secret = generateSecret();
const alice = await deriveKeys(secret);
const other = await deriveKeys(generateSecret());
const path = "/v1/vaults/" + alice.vaultId;
const user = "synthetic-a";
const env = { VAULTS: new MemoryBucket() };
function request(options = {}) {
  const {
    method = "GET",
    account = user,
    token = alice.token,
    from = origin,
    body,
    headers = {},
  } = options;
  return new Request(origin + (options.path ?? path), {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(account ? { "oai-authenticated-user-id": account } : {}),
      ...(token ? { "X-Slate-Token": token } : {}),
      ...(from ? { Origin: from } : {}),
      ...headers,
    },
    body:
      body === undefined
        ? undefined
        : typeof body === "string" || body instanceof Uint8Array
          ? body
          : JSON.stringify(body),
  });
}
async function expectStatus(code, options) {
  const r = await route(request(options), env);
  assert.equal(
    r.status,
    code,
    options.method + " " + (options.path ?? "/v1/vaults/…"),
  );
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal(r.headers.get("X-Slate-Sync"), "1");
  return r.json();
}
const packet = (rev, message) =>
  seal(alice, rev, "snapshot", { file: "untitled-private.md", message });
const a = await packet(1, "synthetic-private-alpha");
const b = await packet(1, "synthetic-private-beta");
const write = (revision, payload, overrides = {}) => ({
  method: "PUT",
  body: { revision, payload },
  ...overrides,
});
await expectStatus(401, { account: "" });
await expectStatus(401, write(0, a, { account: "" }));
await expectStatus(401, { path: "/v1/session", account: "" });
assert.equal(
  (await expectStatus(200, { path: "/v1/session", token: "" })).signedIn,
  true,
);
await expectStatus(405, { path: "/v1/session", method: "PUT" });
await expectStatus(403, { path: "/v1/session", from: "https://other.invalid" });
await expectStatus(403, { token: "" });
await expectStatus(403, { token: "invalid" });
await expectStatus(403, write(0, a, { from: "https://other.invalid" }));
await expectStatus(405, { method: "DELETE" });
await expectStatus(400, { path: "/v1/vaults/invalid" });
await expectStatus(400, { path: path + "?q=1" });
await expectStatus(
  415,
  write(0, a, { headers: { "Content-Type": "text/plain" } }),
);
for (const body of [
  "{",
  null,
  new Uint8Array([255]),
  { revision: 0, payload: "small" },
  { revision: 0, payload: "A".repeat(64) },
  { revision: 0, payload: "AQ" + "a".repeat(63) },
  { revision: 0, payload: "AQ" + "a".repeat(54) },
  { revision: 0, payload: "*".repeat(100) },
  { revision: 0, payload: {} },
  ...[-1, 1.1, "0", Number.MAX_SAFE_INTEGER].map((revision) => ({
    revision,
    payload: a,
  })),
]) {
  await expectStatus(400, { method: "PUT", body });
}
for (const req of [
  write(0, a, { headers: { "Content-Length": String(19 * 1024 * 1024) } }),
  { method: "PUT", body: " ".repeat(17 * 1024 * 1024 + 129) },
]) {
  const r = await route(request(req), env);
  assert([400, 413].includes(r.status));
}
await expectStatus(409, write(1, a));
await expectStatus(404, {});
assert.equal(env.VAULTS.version, 0);
console.log(
  "PASS worker identity, method, origin, token, schema and body limits",
);

async function race(revision, x, y) {
  env.VAULTS.raceNextTwo();
  const replies = await Promise.all(
    [x, y].map((payload) => route(request(write(revision, payload)), env)),
  );
  assert.deepEqual(replies.map((r) => r.status).sort(), [
    revision ? 200 : 201,
    409,
  ]);
  const won = replies.findIndex((r) => r.ok);
  assert.equal((await replies[won].json()).revision, revision + 1);
  const stored = await expectStatus(200, {});
  assert.deepEqual(stored, { revision: revision + 1, payload: [x, y][won] });
  return stored;
}
const first = await race(0, a, b);
await expectStatus(409, write(0, a));
await expectStatus(403, { token: other.token });
await expectStatus(403, write(1, a, { token: other.token }));
const second = await race(1, await packet(2, "one"), await packet(2, "two"));
assert.equal(env.VAULTS.collisions, 2);
assert(
  ["one", "two"].includes(
    (await open(alice, 2, "snapshot", second.payload)).message,
  ),
);
await expectStatus(409, write(1, b));
console.log(
  "PASS simultaneous create and update, stale writes and authenticated round trip",
);

const account = "synthetic-b";
await expectStatus(404, { account });
await expectStatus(409, write(2, b, { account }));
await expectStatus(201, write(0, first.payload, { account }));
assert.deepEqual(await expectStatus(200, { account }), first);
assert.deepEqual(await expectStatus(200, {}), second);
assert.equal(env.VAULTS.rows.size, 2);
const stored = JSON.stringify([...env.VAULTS.rows]);
for (const value of [
  user,
  account,
  secret,
  alice.token,
  "synthetic-private",
  "untitled-private.md",
]) {
  assert.equal(
    stored.includes(value),
    false,
    "Sensitive input present in storage",
  );
}
const outage = await worker.fetch(request(), {
  VAULTS: {
    async get() {
      throw Error("private backend detail");
    },
  },
});
assert.equal(outage.status, 503);
assert(!(await outage.text()).includes("private backend detail"));
console.log(
  "PASS account isolation with shared keys, opaque stored data and backend failure",
);

// Exercise the actual engine with Worker responses, including an upload whose
// acknowledgement is lost and two devices writing at the same base revision.
import { build } from "vite";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL, fileURLToPath } from "node:url";
async function loadEngine() {
  const outDir = await mkdtemp(join(tmpdir(), "slate-qa-"));
  try {
    await build({
      configFile: false,
      logLevel: "error",
      build: {
        outDir,
        lib: {
          entry: fileURLToPath(new URL("./sync/engine.ts", import.meta.url)),
          formats: ["es"],
          fileName: () => "engine.mjs",
        },
      },
    });
    return await import(pathToFileURL(join(outDir, "engine.mjs")));
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}
const { runSync } = await loadEngine();
const bucket = { VAULTS: new MemoryBucket() };
let loseAck = false;
const fetcher = async (url, init) => {
  assert.equal(new URL(url).origin, origin);
  assert.equal(init.credentials, "same-origin");
  assert.equal(init.redirect, "error");
  const req = new Request(url, init);
  req.headers.set("oai-authenticated-user-id", user);
  req.headers.set("Origin", origin);
  const r = await worker.fetch(req, bucket);
  if (loseAck && init.method === "PUT" && r.ok) {
    loseAck = false;
    throw Error("connection interrupted");
  }
  return r;
};
const run = (files, state, create = false) =>
  runSync({ endpoint: origin, secret, fetcher, files, state, create });
const base = await run({ "Start.md": "One" }, undefined, true);
const joined = await run({});
assert.deepEqual(joined.files, base.files);
bucket.VAULTS.raceNextTwo();
const devices = await Promise.all([
  run({ "Start.md": "Two" }, base.state),
  run({ "Start.md": "Three" }, joined.state),
]);
assert.equal(bucket.VAULTS.collisions, 1);
const merged = await run({});
assert.deepEqual(Object.values(merged.files).sort(), ["Three", "Two"]);
for (const device of devices) {
  const settled = await run(device.files, device.state);
  assert.deepEqual(settled.files, merged.files);
  assert.equal(settled.uploaded, 0);
}
const after = { ...merged.files, "After.md": "survived interruption" };
loseAck = true;
await assert.rejects(
  run(after, merged.state),
  /sync server could not be reached/i,
);
const committed = bucket.VAULTS.version;
const recovered = await run(after, merged.state);
assert.deepEqual(recovered.files, after);
assert.equal(recovered.uploaded, 0);
assert.equal(
  bucket.VAULTS.version,
  committed,
  "Retry caused an extra publication",
);
console.log(
  "PASS engine + Worker simultaneous edits, convergence and lost acknowledgement",
);
