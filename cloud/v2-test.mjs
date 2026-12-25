// Per-note storage, hybrid search, agent tokens and MCP against in-memory
// S3 and S3 Vectors fakes. No AWS credentials or network access needed.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fakeS3, fakeVectors, fakeSign, hashOf } from "./fakes.mjs";

const sum = (value) => createHash("sha256").update(value).digest("hex");
const account = sum("kettle:one");
Object.assign(process.env, {
  ALLOWED_ACCOUNTS: sum("a@b.test") + ":" + account,
  VAULT_BUCKET: "kettle-test-only",
  VECTOR_BUCKET: "kettle-test-vectors",
  AWS_REGION: "ap-southeast-2",
  NEON_AUTH_URL: "https://auth.example.invalid/neondb/auth",
  APP_ORIGIN: "https://test.invalid",
  SITE_DOMAIN: "fillament.xyz",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  AWS_EC2_METADATA_DISABLED: "true",
  AI_SECRET: "test-secret",
  AI_MONTHLY_USD: "0.1",
  MCP_DAILY_CALLS: "40",
  CHAT_URL: "https://chat.example.lambda-url.ap-southeast-2.on.aws/",
});
process.chdir("bundle");
const { useClients, agentRequest, notesRequest, handler, chatStream, chatToken, verifyChatToken } = await import("./bundle/index.cjs");

const sign = fakeSign("https://kettle-test-only.s3.ap-southeast-2.amazonaws.com");
// Scripted Bedrock client: each stream() call returns the next message.
function fakeClaude(script) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        stream(params, options) {
          calls.push({ params: structuredClone(params), options });
          const message = script.shift();
          if (!message) throw Error("No scripted reply");
          const listeners = [];
          return {
            on(event, fn) {
              if (event === "text") listeners.push(fn);
              return this;
            },
            async finalMessage() {
              for (const b of message.content) if (b.type === "text") listeners.forEach((fn) => fn(b.text));
              return message;
            },
          };
        },
      },
    },
  };
}
function setup(ai = fakeClaude([])) {
  const s3 = fakeS3(),
    vectors = fakeVectors();
  const services = useClients({ s3, vectors, sign, ai });
  return { s3, vectors, ...services };
}
const body = (r) => JSON.parse(r.body);
const blobKey = (hash) => "v2/" + account + "/blobs/" + hash;
async function put(s3, files, revision) {
  const changes = {};
  for (const [path, text] of Object.entries(files)) {
    const hash = hashOf(text);
    s3.upload(blobKey(hash), text);
    changes[path] = { hash, size: Buffer.byteLength(text) };
  }
  return notesRequest("/v2/commit", account, { revision, put: changes });
}

test("Commits apply exactly one revision and reject stale or forged uploads", async () => {
  const { s3 } = setup();
  assert.deepEqual(body(await notesRequest("/v2/manifest", account, {})), { revision: 0 });
  const first = await put(s3, { "Plans/Trip.md": "# Trip\nPack the tent." }, 0);
  assert.equal(first.statusCode, 200);
  assert.equal(body(first).revision, 1);
  assert.equal((await put(s3, { "Other.md": "late" }, 0)).statusCode, 409);
  // A hash whose upload never happened or whose bytes differ is refused.
  const missing = await notesRequest("/v2/commit", account, {
    revision: 1,
    put: { "Ghost.md": { hash: hashOf("never uploaded"), size: 14 } },
  });
  assert.equal(missing.statusCode, 400);
  s3.upload(blobKey(hashOf("claimed")), "different bytes");
  const forged = await notesRequest("/v2/commit", account, {
    revision: 1,
    put: { "Forged.md": { hash: hashOf("claimed"), size: 15 } },
  });
  assert.equal(forged.statusCode, 400);
  for (const path of ["../escape.md", "notes.exe", ".hidden/a.md", "a/CON.md"]) {
    const bad = await notesRequest("/v2/commit", account, { revision: 1, put: { [path]: { hash: hashOf("x"), size: 1 } } });
    assert.equal(bad.statusCode, 400, path);
  }
  assert.equal((await put(s3, { "plans/trip.md": "case clash" }, 1)).statusCode, 400);
  const grant = body(await notesRequest("/v2/manifest", account, {}));
  assert.equal(grant.revision, 1);
  assert.match(grant.url, /manifest\.json/);
  assert.match(grant.url, /if-match/);
  assert.ok(grant.condition["If-Match"]);
});

test("Upload grants bind size, checksum and create-only writes", async () => {
  setup();
  const text = "hello";
  const r = body(await notesRequest("/v2/upload", account, { blobs: [{ hash: hashOf(text), size: 5 }] }));
  const { url, condition } = r.urls[hashOf(text)];
  assert.match(url, /blobs\//);
  assert.match(url, /content-length/);
  assert.match(url, /if-none-match/);
  assert.deepEqual(condition, { "If-None-Match": "*" });
  assert.equal((await notesRequest("/v2/upload", account, { blobs: [{ hash: "nope", size: 5 }] })).statusCode, 400);
  assert.equal(
    (await notesRequest("/v2/upload", account, { blobs: [{ hash: hashOf(text), size: 17 * 1024 * 1024 }] })).statusCode,
    400,
  );
});

test("Renames reuse stored bytes and removed bodies expire after a week", async () => {
  const { s3, store } = setup();
  await put(s3, { "A.md": "same body", "B.md": "only once" }, 0);
  const rename = await notesRequest("/v2/commit", account, {
    revision: 1,
    put: { "Moved/A.md": { hash: hashOf("same body"), size: 9 } },
    delete: ["A.md", "B.md"],
  });
  assert.equal(rename.statusCode, 200);
  const { manifest } = await store.loadManifest(account);
  assert.deepEqual(Object.keys(manifest.files), ["Moved/A.md"]);
  assert.ok(manifest.orphans[hashOf("only once")]);
  assert.ok(s3.objects.has(blobKey(hashOf("only once"))));
  manifest.orphans[hashOf("only once")] -= 8 * 86400000;
  s3.objects.get(store.manifestKey(account)).body = Buffer.from(JSON.stringify(manifest));
  await put(s3, { "C.md": "new" }, 2);
  assert.ok(!s3.objects.has(blobKey(hashOf("only once"))));
  assert.ok(s3.objects.has(blobKey(hashOf("same body"))));
});

test("Search indexes changed notes, drops deleted ones and finds by meaning, terms and title", async () => {
  const { s3, vectors, search } = setup();
  await put(
    s3,
    {
      "Home/Moving.md": "# Lease\nThe lease ends in March. Book a removalist and pack the kitchen.",
      "Work/Deploy.md": "Run terraform apply for the Sydney stack after the build.",
      "Ideas/Garden.md": "Plant tomatoes and basil along the fence.",
      "photo.png": "base64:AAAA",
    },
    0,
  );
  const index = vectors.indexes.get("n-" + account.slice(0, 60));
  assert.ok(index, "index created on first commit");
  assert.deepEqual(index.config.metadataConfiguration.textSearchConfigurations, [{ metadataKey: "text" }]);
  const paths = new Set([...index.vectors.values()].map((v) => v.metadata.path));
  assert.deepEqual([...paths].sort(), ["Home/Moving.md", "Ideas/Garden.md", "Work/Deploy.md"]);
  const hits = await search.search(account, "terraform sydney", 3);
  assert.equal(hits[0].path, "Work/Deploy.md");
  assert.match(hits[0].snippet, /terraform/);
  assert.equal((await search.search(account, "garden", 3))[0].path, "Ideas/Garden.md");
  await notesRequest("/v2/commit", account, { revision: 1, delete: ["Work/Deploy.md"] });
  assert.ok(![...index.vectors.values()].some((v) => v.metadata.path === "Work/Deploy.md"));
  assert.ok(!(await search.search(account, "terraform", 5)).some((h) => h.path === "Work/Deploy.md"));
  // Shrinking a note removes its surplus chunks.
  const long = Array.from({ length: 6 }, (_, i) => "Paragraph " + i + " " + "word ".repeat(200)).join("\n\n");
  await put(s3, { "Long.md": long }, 2);
  const count = () => [...index.vectors.values()].filter((v) => v.metadata.path === "Long.md").length;
  assert.ok(count() > 2);
  await put(s3, { "Long.md": "short now" }, 3);
  assert.equal(count(), 1);
  assert.equal(body(await notesRequest("/v2/index", account, {})).pending, 0);
});

test("Agent tokens are shown once, stored as digests and revoked immediately", async () => {
  const { s3 } = setup();
  const created = body(await notesRequest("/v2/agents", account, { action: "create", name: "Copilot", scope: "read" }));
  assert.match(created.token, /^fil_[A-Za-z0-9_-]{43}$/);
  const stored = [...s3.objects.entries()].map(([k, v]) => k + v.body.toString()).join("\n");
  assert.ok(!stored.includes(created.token), "token never stored in plain text");
  const listed = body(await notesRequest("/v2/agents", account, { action: "list" })).agents;
  assert.deepEqual(listed.map((a) => [a.name, a.scope]), [["Copilot", "read"]]);
  assert.equal(listed[0].hash, undefined);
  const rpc = (token, message) =>
    agentRequest("POST", { authorization: "Bearer " + token }, JSON.stringify(message));
  assert.equal((await rpc(created.token, { jsonrpc: "2.0", id: 1, method: "ping" })).statusCode, 200);
  assert.equal((await rpc("fil_" + "x".repeat(43), { jsonrpc: "2.0", id: 1, method: "ping" })).statusCode, 401);
  assert.equal((await agentRequest("POST", {}, "{}")).statusCode, 401);
  assert.equal((await agentRequest("GET", {}, "")).statusCode, 405);
  assert.equal((await notesRequest("/v2/agents", account, { action: "create", name: "", scope: "read" })).statusCode, 400);
  assert.equal((await notesRequest("/v2/agents", account, { action: "create", name: "x", scope: "admin" })).statusCode, 400);
  await notesRequest("/v2/agents", account, { action: "revoke", id: created.agent.id });
  assert.equal((await rpc(created.token, { jsonrpc: "2.0", id: 1, method: "ping" })).statusCode, 401);
});

test("MCP agents search, read and, with write access, edit notes that sync back", async () => {
  const { s3, store } = setup();
  await put(s3, { "Projects/Fillament.md": "# Fillament\nShip per-note storage on S3 with KMS." }, 0);
  const reader = body(await notesRequest("/v2/agents", account, { action: "create", name: "Reader", scope: "read" })).token;
  const writer = body(await notesRequest("/v2/agents", account, { action: "create", name: "Claude", scope: "write" })).token;
  let id = 0;
  const rpc = async (token, method, params) => {
    const r = await agentRequest("POST", { authorization: "Bearer " + token }, JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }));
    return r.statusCode === 200 ? body(r) : r;
  };
  const tool = async (token, name, args) => {
    const r = (await rpc(token, "tools/call", { name, arguments: args })).result;
    return { ...r, data: r.isError ? r.content[0].text : JSON.parse(r.content[0].text) };
  };
  const init = await rpc(reader, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
  assert.equal(init.result.protocolVersion, "2025-06-18");
  assert.equal(init.result.serverInfo.name, "fillament");
  const notification = await agentRequest("POST", { authorization: "Bearer " + reader }, JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  assert.equal(notification.statusCode, 202);
  const readTools = (await rpc(reader, "tools/list")).result.tools.map((t) => t.name);
  assert.deepEqual(readTools, ["search_notes", "read_note", "list_notes"]);
  assert.ok((await rpc(writer, "tools/list")).result.tools.some((t) => t.name === "write_note"));

  const found = await tool(reader, "search_notes", { query: "KMS storage" });
  assert.equal(found.data.results[0].path, "Projects/Fillament.md");
  const note = await tool(reader, "read_note", { path: "Projects/Fillament.md" });
  assert.match(note.data.content, /per-note storage/);
  assert.equal(note.data.hash, hashOf("# Fillament\nShip per-note storage on S3 with KMS."));
  const listed = await tool(reader, "list_notes", { prefix: "Projects/" });
  assert.deepEqual(listed.data.notes.map((n) => n.path), ["Projects/Fillament.md"]);
  const denied = await tool(reader, "write_note", { path: "X.md", content: "no" });
  assert.equal(denied.isError, true);

  const stale = await tool(writer, "write_note", { path: "Projects/Fillament.md", content: "overwrite", expected_hash: hashOf("old") });
  assert.equal(stale.isError, true);
  const unguarded = await tool(writer, "write_note", { path: "Projects/Fillament.md", content: "overwrite" });
  assert.equal(unguarded.isError, true, "replacing requires the hash that was read");
  const edited = await tool(writer, "write_note", { path: "Projects/Fillament.md", content: "Updated by agent", expected_hash: note.data.hash });
  assert.equal(edited.isError, undefined);
  await tool(writer, "append_to_note", { path: "Inbox.md", text: "First idea" });
  await tool(writer, "append_to_note", { path: "Inbox.md", text: "Second idea" });
  const { manifest } = await store.loadManifest(account);
  assert.equal(manifest.files["Projects/Fillament.md"].by.startsWith("agent:"), true);
  assert.equal(await store.readBlob(account, manifest.files["Inbox.md"].h), "First idea\n\nSecond idea");
  const escape = await tool(writer, "write_note", { path: "../../etc.md", content: "x" });
  assert.equal(escape.isError, true);
  assert.equal((await rpc(reader, "nope")).error.code, -32601);
});

test("Real presigned uploads sign the length, create-only condition and checksum", async () => {
  const { S3Client } = await import("@aws-sdk/client-s3");
  const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
  const client = new S3Client({ region: "ap-southeast-2", requestChecksumCalculation: "WHEN_REQUIRED" });
  const { store } = useClients({ s3: client, vectors: fakeVectors(), sign: getSignedUrl });
  const hash = hashOf("hello");
  const { urls } = await store.uploadGrants(account, [{ hash, size: 5 }]);
  const url = new URL(urls[hash].url);
  assert.equal(url.pathname, "/v2/" + account + "/blobs/" + hash);
  assert.equal(url.searchParams.get("x-amz-checksum-sha256"), Buffer.from(hash, "base64url").toString("base64"));
  assert.equal(url.searchParams.get("X-Amz-Expires"), "90");
  const signed = url.searchParams.get("X-Amz-SignedHeaders").split(";");
  assert.ok(signed.includes("content-length") && signed.includes("if-none-match"));
});

test("The MCP route takes bearer tokens without cookies and rejects foreign browser origins", async () => {
  setup();
  const { token } = body(await notesRequest("/v2/agents", account, { action: "create", name: "CLI", scope: "read" }));
  const request = (headers, message = { jsonrpc: "2.0", id: 1, method: "ping" }) =>
    handler({
      rawPath: "/mcp",
      requestContext: { http: { method: "POST" } },
      headers,
      body: Buffer.from(JSON.stringify(message)).toString("base64"),
      isBase64Encoded: true,
    });
  const ok = await request({ authorization: "Bearer " + token });
  assert.equal(ok.statusCode, 200);
  assert.deepEqual(body(ok).result, {});
  assert.equal(ok.headers["x-slate-sync"], undefined);
  assert.equal((await request({ authorization: "Bearer " + token, origin: "https://evil.example" })).statusCode, 403);
  assert.equal((await request({ authorization: "Bearer " + token, origin: "https://test.invalid" })).statusCode, 200);
  assert.equal((await request({})).headers["www-authenticate"], 'Bearer realm="fillament"');
});

const usage = { input_tokens: 2000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
function capture() {
  const out = { status: 0, lines: [] };
  const open = (_o, meta) => {
    out.status = meta.statusCode;
    let buffer = "";
    return {
      write: (chunk) => (buffer += chunk),
      end: () => (out.lines = buffer.trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))),
    };
  };
  return { out, open };
}
const chatEvent = (token, input, origin = "https://fillament.xyz") => ({
  requestContext: { http: { method: "POST" } },
  headers: { authorization: "Bearer " + token, origin },
  body: JSON.stringify(input),
});

test("AI chat edits notes directly through tools and records usage", async () => {
  const claude = fakeClaude([
    {
      stop_reason: "tool_use",
      usage,
      content: [
        { type: "text", text: "Updating it." },
        { type: "tool_use", id: "t1", name: "edit_note", input: { path: "Plan.md", old_text: "Tuesday", new_text: "Friday" } },
      ],
    },
    { stop_reason: "end_turn", usage, content: [{ type: "text", text: "Moved the launch to Friday in [[Plan]]." }] },
  ]);
  const { s3, store } = setup(claude);
  await put(s3, { "Plan.md": "# Plan\nLaunch on Tuesday." }, 0);
  const { token } = await chatToken(account);
  const { out, open } = capture();
  await chatStream(chatEvent(token, { messages: [{ role: "user", content: "Move the launch to Friday" }], note: "Plan.md", attachments: ["Plan.md"] }), null, open);
  assert.equal(out.status, 200);
  const types = out.lines.map((l) => l.type);
  assert.deepEqual(types, ["text", "tool", "edit", "text", "done"]);
  assert.deepEqual(out.lines.at(-1).edited, ["Plan.md"]);
  assert.equal((await store.readFile(account, "Plan.md")).text, "# Plan\nLaunch on Friday.");
  // The open note and its contents reach Claude as context, never the system prompt.
  const first = claude.calls[0].params;
  assert.equal(first.model, "claude-opus-5-6");
  assert.equal(first.fallbacks, "default");
  assert.deepEqual(first.thinking, { type: "adaptive" });
  assert.deepEqual(first.cache_control, { type: "ephemeral" });
  assert.match(first.messages[0].content[0].text, /Launch on Tuesday/);
  assert.doesNotMatch(first.system, /Tuesday|Plan\.md|20\d\d-/);
  assert.ok(first.tools.some((t) => t.name === "edit_note" && t.input_schema));
  // The tool loop sends the full assistant content and the tool result back.
  const second = claude.calls[1].params.messages;
  assert.equal(second.at(-2).role, "assistant");
  assert.equal(second.at(-1).content[0].type, "tool_result");
  const summary = body(await notesRequest("/v2/usage", account, {}));
  assert.equal(summary.ai.today, 1);
  assert.ok(summary.ai.usd > 0);
  assert.equal(summary.ai.tokens.output, 1000);
  assert.equal(summary.storage.files, 1);
});

test("AI chat enforces the monthly budget, input limits and signed tokens", async () => {
  const reply = { stop_reason: "end_turn", usage: { ...usage, input_tokens: 30000 }, content: [{ type: "text", text: "ok" }] };
  const { s3 } = setup(fakeClaude([reply, reply]));
  await put(s3, { "A.md": "a" }, 0);
  const { token } = await chatToken(account);
  const ask = async (input, t = token, origin) => {
    const { out, open } = capture();
    await chatStream(chatEvent(t, input, origin), null, open);
    return out;
  };
  const one = { messages: [{ role: "user", content: "hi" }] };
  assert.equal((await ask(one)).lines.at(-1).type, "done");
  // $0.1 budget: 30k input tokens at $4/M plus output is $0.13, so the second turn is refused.
  const blocked = await ask(one);
  assert.match(blocked.lines.find((l) => l.type === "error").message, /monthly AI budget/);
  assert.equal((await ask(one, "bad.token")).status, 401);
  assert.equal((await ask(one, token, "https://evil.example")).status, 403);
  assert.equal((await ask({ messages: [{ role: "assistant", content: "x" }] })).status, 400);
  assert.equal((await ask({ messages: Array.from({ length: 41 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x" })) })).status, 400);
  const expired = await chatToken(account, -1);
  assert.equal(await verifyChatToken(expired.token), null);
  assert.equal(await verifyChatToken(token.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), null);
  const grant = body(await notesRequest("/v2/ai", account, {}));
  assert.equal(grant.url, process.env.CHAT_URL);
  assert.equal(await verifyChatToken(grant.token), account);
});

test("Agents are limited to a daily number of tool calls and storage has a quota", async () => {
  const { s3 } = setup();
  await put(s3, { "A.md": "a" }, 0);
  const { token } = body(await notesRequest("/v2/agents", account, { action: "create", name: "Busy", scope: "read" }));
  const call = () =>
    agentRequest("POST", { authorization: "Bearer " + token }, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_notes", arguments: {} } }));
  for (let i = 0; i < 40; i++) assert.equal(body(await call()).result.isError, undefined);
  const over = body(await call()).result;
  assert.equal(over.isError, true);
  assert.match(over.content[0].text, /limit of 40 agent tool calls/);
  assert.equal(body(await notesRequest("/v2/usage", account, {})).mcp.today, 40);
});
