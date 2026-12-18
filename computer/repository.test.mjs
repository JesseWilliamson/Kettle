import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { snapshot, validateSource } from "./repository.mjs";
const token = "private-test-only",
  revision = "a".repeat(40),
  root = "b".repeat(40),
  folder = "c".repeat(40);
const src = {
  repo: "user/repo",
  ref: "feature/one",
  paths: "src/main.ts",
  suite: "node",
  token,
};
function fixture(input = "hello\n") {
  const bytes = Buffer.from(input),
    size = bytes.length;
  const hash = createHash("sha1")
    .update("blob " + size + "\0")
    .update(bytes)
    .digest("hex");
  const link = { path: "src", type: "tree", mode: "040000", sha: folder };
  const entry = {
    path: "main.ts",
    type: "blob",
    mode: "100644",
    size,
    sha: hash,
  };
  const blob = {
    size,
    sha: hash,
    encoding: "base64",
    content: bytes.toString("base64") + "\n",
  };
  const routes = {
    "ref/heads/feature/one": {
      ref: "refs/heads/feature/one",
      object: { type: "commit", sha: revision },
    },
    ["commits/" + revision]: { sha: revision, tree: { sha: root } },
    ["trees/" + root]: { sha: root, tree: [link] },
    ["trees/" + folder]: {
      sha: folder,
      tree: [entry, { ...entry, path: "test.ts" }],
    },
    ["blobs/" + hash]: blob,
  };
  const calls = [];
  async function request(url, options) {
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.method, "GET");
    assert.equal(options.redirect, "error");
    const prefix = "https://api.github.com/repos/user/repo/git/";
    assert(url.startsWith(prefix));
    const route = url.slice(prefix.length);
    calls.push(route);
    return Response.json(routes[route]);
  }
  return { request, calls, entry, link, blob };
}
test("pin branch, read only selected verified files, cache directory metadata", async () => {
  const f = fixture();
  const result = await snapshot(
    { ...src, paths: "src/main.ts\r\nsrc/test.ts\r\n" },
    f.request,
  );
  assert.deepEqual(result, {
    sha: revision,
    files: { "src/main.ts": "hello\n", "src/test.ts": "hello\n" },
  });
  assert.equal(f.calls.length, 6);
  const g = fixture();
  await snapshot({ ...src, ref: revision }, g.request);
  assert.equal(g.calls[0], "commits/" + revision);
});
test("reject unsafe paths, secret names, excessive file count, malformed refs and repositories", () => {
  for (const paths of [
    ".github/x",
    "src/.env",
    "../a",
    "a/../x",
    "a b",
    "a//b",
    "/a",
    "a%2Fb",
    "a\\b",
    "__proto__",
    "id_rsa",
    "credentials.json",
    "foo.key",
    "foo.ts\nFoo.ts",
    Array.from({ length: 25 }, (_, i) => i + ".js").join("\n"),
  ])
    assert.throws(() => validateSource({ ...src, paths }));
  for (const patch of [
    { repo: "evil?a/b" },
    { repo: "a/.." },
    { ref: "../branch" },
    { ref: "main?x" },
    { suite: "shell" },
  ])
    assert.throws(() => validateSource({ ...src, ...patch }));
});
test("symlinks at any level, submodules or excessive size never trigger a blob read", async () => {
  for (const [field, patch] of [
    ["link", { mode: "120000" }],
    ["entry", { mode: "120000" }],
    ["entry", { mode: "160000", type: "commit" }],
    ["entry", { size: 98305 }],
  ]) {
    const f = fixture();
    Object.assign(f[field], patch);
    await assert.rejects(snapshot(src, f.request));
    assert(!f.calls.some((v) => v.startsWith("blobs/")));
  }
  const f = fixture("x".repeat(50000));
  await assert.rejects(
    snapshot({ ...src, paths: "src/main.ts\nsrc/test.ts" }, f.request),
  );
  assert.equal(f.calls.filter((v) => v.startsWith("blobs/")).length, 1);
});
test("reject invalid UTF-8, binary, credentials and forged blob content", async () => {
  for (const input of [
    Buffer.from([0xff]),
    "\0",
    token,
    "-----BEGIN PRIVATE KEY-----",
    "api_key = 'private-value'",
    "ghp_abcdefghiklmnopqrstuvwxyz",
  ]) {
    await assert.rejects(snapshot(src, fixture(input).request));
  }
  const f = fixture();
  f.blob.content = Buffer.from("bogus\n").toString("base64");
  await assert.rejects(snapshot(src, f.request));
});
test("fail closed on cancellation, redirects and private upstream errors", async () => {
  const f = fixture();
  await assert.rejects(
    snapshot({ ...src, signal: AbortSignal.abort() }, f.request),
  );
  assert.equal(f.calls.length, 0);
  await assert.rejects(
    snapshot(src, async () => ({ ok: true, redirected: true })),
  );
  await assert.rejects(
    snapshot(src, async () => {
      throw Error(token);
    }),
    { message: "Unable to read selected GitHub source files." },
  );
});
