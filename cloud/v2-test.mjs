// Per-note storage, agent tokens, MCP, AI chat, chats and the knowledge graph
// against in-memory S3 and S3 Vectors fakes and a scripted Claude. No AWS
// credentials or network access needed.
import { test } from "vitest";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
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
  SITE_DOMAIN: "learnbetter.dev",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  AWS_EC2_METADATA_DISABLED: "true",
  AI_SECRET: "test-secret",
  AI_MONTHLY_USD: "0.1",
  MCP_DAILY_CALLS: "40",
  CHAT_URL: "https://chat.example.lambda-url.ap-southeast-2.on.aws/",
});
mkdirSync(import.meta.dirname + "/bundle", { recursive: true });
process.chdir(import.meta.dirname + "/bundle");
const { useClients, agentRequest, notesRequest, handler, chatStream, chatToken, verifyChatToken, worker } = await import("./bundle/index.cjs");

const sign = fakeSign("https://kettle-test-only.s3.ap-southeast-2.amazonaws.com");
// Scripted Claude: each stream() call takes the next step, a message or a
// function of the request returning one.
function fakeClaude(script) {
  const calls = [];
  return {
    calls,
    script,
    beta: {
      messages: {
        stream(params, options) {
          calls.push({ params: structuredClone(params), options });
          const step = script.shift();
          if (!step) throw Error("No scripted reply");
          const pending = typeof step === "function" ? step(params) : step;
          const listeners = [];
          const raw = [];
          return {
            on(event, fn) {
              if (event === "text") listeners.push(fn);
              if (event === "streamEvent") raw.push(fn);
              return this;
            },
            async finalMessage() {
              const message = await pending;
              for (const b of message.content) {
                if (b.type === "text") listeners.forEach((fn) => fn(b.text));
                if (b.type !== "tool_use") continue;
                raw.forEach((fn) => fn({ type: "content_block_start", content_block: { ...b, input: {} } }));
                for (const partial_json of JSON.stringify(b.input).match(/[^]{1,7}/g))
                  raw.forEach((fn) => fn({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json } }));
              }
              return structuredClone(message);
            },
          };
        },
      },
    },
  };
}
// Extraction jobs are queued here instead of invoking the worker Lambda.
function setup(ai = fakeClaude([]), { enqueue } = {}) {
  const s3 = fakeS3(),
    vectors = fakeVectors(),
    queued = [];
  const services = useClients({ s3, vectors, sign, ai, enqueue: enqueue || (async (account, job, extra) => queued.push({ account, job, ...extra })) });
  return { s3, vectors, queued, ...services };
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

/** Without the marks for the cache, which move on with every turn and are not part of what is cached. */
const unmarked = (sent) => JSON.parse(JSON.stringify(sent, (key, value) => (key === "cache_control" ? undefined : value)));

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

const thinking = { type: "thinking", thinking: "", signature: "sig" };
const findings = (propositions, chains = []) => ({
  stop_reason: "tool_use",
  usage: { input_tokens: 2000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  content: [thinking, { type: "tool_use", id: "tu_f", name: "submit_findings", input: { propositions, chains } }],
});
const linksTo = (links) => ({
  stop_reason: "tool_use",
  usage: { input_tokens: 2000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  content: [thinking, { type: "tool_use", id: "tu_l", name: "submit_links", input: { links } }],
});
/** The new server reads imported files by passages, as it does all notes; the old one by parts, with other counts. */
const passages = !!process.env.NEXT_SERVER;
const prop = (id, name, statement, messageId = null) => ({ id, name, statement, aliases: [], messageId });
const PRIMES = "# Primes\n\nA prime number is a natural number greater than 1 whose only positive divisors are 1 and itself.";

test("MCP agents search and read the graph and, with write access, import sources", async () => {
  const claude = fakeClaude([
    findings([prop("p1", "Prime number", "A prime number is a natural number greater than 1 whose only positive divisors are 1 and itself.", passages ? "s1" : null)]),
  ]);
  const { queued, graph } = setup(claude);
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
  assert.equal(init.result.serverInfo.name, "learnbetter");
  assert.match(init.result.instructions, /knowledge graph/);
  const notification = await agentRequest("POST", { authorization: "Bearer " + reader }, JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  assert.equal(notification.statusCode, 202);
  const readTools = (await rpc(reader, "tools/list")).result.tools;
  assert.deepEqual(readTools.map((t) => t.name), ["search_graph", "get_proposition", "list_fading", "list_sources", "read_source"]);
  assert.ok(readTools.every((t) => t.annotations.readOnlyHint && t.inputSchema.type === "object"));
  assert.deepEqual((await rpc(writer, "tools/list")).result.tools.map((t) => t.name).at(-1), "import_source");

  const denied = await tool(reader, "import_source", { path: "Maths/Primes.md", text: PRIMES });
  assert.deepEqual([denied.isError, denied.data], [true, "This agent has read-only access"]);
  const imported = await tool(writer, "import_source", { path: "Maths/Primes.md", text: PRIMES });
  assert.equal(imported.isError, undefined);
  assert.match(imported.data.source.id, /^src_[0-9a-f]{16}$/);
  assert.deepEqual([imported.data.source.name, imported.data.source.status, imported.data.job.state], ["Primes", "queued", "queued"]);
  assert.equal((await tool(writer, "import_source", { path: "../etc/passwd", text: "x" })).isError, true);
  // The worker extracts it in the background.
  assert.equal(queued.length, 1);
  assert.deepEqual(await worker(queued[0]), passages ? { ok: true } : { ok: true, stats: { propositions: 1, chains: 0, linked: 0, parts: 1, processed: 1, failed: 0, next: null } });
  assert.equal(claude.calls[0].params.model, "claude-sonnet-5-6");

  const sources = await tool(reader, "list_sources", {});
  assert.deepEqual(sources.data.sources.map((s) => [s.path, s.status, s.chars]), [["Maths/Primes.md", "done", PRIMES.length]]);
  const read = await tool(reader, "read_source", { id: imported.data.source.id });
  assert.equal(read.data.content, PRIMES);
  assert.equal(read.data.next_offset, undefined);
  const found = await tool(reader, "search_graph", { query: "prime divisors", limit: 5 });
  assert.equal(found.data.results[0].name, "Prime number");
  const node = await tool(reader, "get_proposition", { id: found.data.results[0].id });
  assert.match(node.data.statement, /only positive divisors/);
  assert.deepEqual(node.data.from, [{ source: imported.data.source.id, name: "Primes", path: "Maths/Primes.md" }]);
  assert.deepEqual([node.data.supportedBy, node.data.supports], [[], []]);
  assert.equal((await tool(reader, "get_proposition", { id: "n_000000000000" })).isError, true);
  assert.equal((await tool(reader, "search_graph", { query: "" })).isError, true);
  assert.equal((await rpc(reader, "tools/call", { name: "write_note", arguments: {} })).error.code, -32602);
  assert.equal((await rpc(reader, "nope")).error.code, -32601);
  assert.equal((await graph.snapshot(account)).jobs.find((j) => j.kind === "source").state, "done");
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
  assert.equal((await request({})).headers["www-authenticate"], 'Bearer realm="learnbetter"');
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
const chatEvent = (token, input, origin = "https://learnbetter.dev") => ({
  requestContext: { http: { method: "POST" } },
  headers: { authorization: "Bearer " + token, origin },
  body: JSON.stringify(input),
});

test("AI chat answers from the graph, keeps history on the server and never extracts an ordinary reply", async () => {
  const long = "Multiply any finite list of primes and add 1: the result has a prime factor missing from the list. ".repeat(70);
  let seed;
  const claude = fakeClaude([
    {
      stop_reason: "tool_use",
      usage,
      content: [
        thinking,
        { type: "text", text: "Checking your graph." },
        { type: "tool_use", id: "t1", name: "search_graph", input: { query: "infinitely many primes" } },
      ],
    },
    () => ({ stop_reason: "end_turn", usage, content: [thinking, { type: "text", text: "Yes [[" + seed.id + "]]. " + long }] }),
  ]);
  const { graph, queued, chats } = setup(claude);
  await graph.merge(account, {
    propositions: [{ id: "x", name: "Infinitude of primes", statement: "There are infinitely many prime numbers." }],
    chains: [],
    links: [],
    origin: { source: "chat:c_AAAAAAAAAAAA" },
  });
  [seed] = (await graph.snapshot(account)).nodes;
  const { token } = await chatToken(account);
  const { out, open } = capture();
  await chatStream(chatEvent(token, { text: "Why are there infinitely many primes?", attachments: [seed.id] }), null, open);
  assert.equal(out.status, 200);
  assert.deepEqual(out.lines.map((l) => l.type), ["chat", "text", "tool", "text", "done"]);
  const [started, , step, , done] = out.lines;
  assert.match(started.id, /^c_[0-9A-Za-z]{12}$/);
  assert.equal(started.title, "Why are there infinitely many primes?");
  assert.deepEqual(step, { type: "tool", name: "search_graph", label: "Searched the graph", detail: "infinitely many primes" });
  assert.equal(out.lines[3].text.slice(0, 6), "\n\nYes ");
  // Opus 5.6 at $4 in and $20 out per million tokens, two requests.
  assert.equal(done.usd, 0.036);
  assert.match(done.messageId, /^m_[0-9A-Za-z]{12}$/);

  const first = claude.calls[0].params;
  assert.equal(first.model, "claude-opus-5-6");
  assert.equal(first.fallbacks, "default");
  assert.deepEqual(first.betas, ["server-side-fallback-2026-07-01"]);
  assert.deepEqual(first.thinking, { type: "adaptive" });
  assert.deepEqual(first.output_config, { effort: "medium" });
  assert.equal(first.cache_control, undefined, "only what tools add is kept for five minutes");
  assert.deepEqual(first.system[0].cache_control, { type: "ephemeral", ttl: "1h" });
  assert.deepEqual(first.messages.at(-1).content.at(-1).cache_control, { type: "ephemeral", ttl: "1h" });
  assert.match(first.system[0].text, /\[\[n_8fK2pQ1xZ0aB\]\]/);
  // Per-request context (the date, attached propositions) is in the user turn, never the system prompt.
  assert.doesNotMatch(first.system[0].text, /20\d\d-|infinitely many prime numbers/);
  assert.match(first.messages[0].content[0].text, /^Today is 20\d\d-\d\d-\d\d\.[^]*\[\[n_[^]*There are infinitely many prime numbers\./);
  assert.equal(first.messages[0].content[1].text, "Why are there infinitely many primes?");
  // The teacher's question tools follow the graph tools on every request, strict but for those of a language.
  assert.deepEqual(first.tools.map((t) => t.name), [
    "search_graph",
    "get_proposition",
    "list_fading",
    "list_sources",
    "read_source",
    // Only the new server has pathways, attached files, the teacher's own tools, lookups, diagrams and sketches.
    ...(process.env.NEXT_SERVER ? ["start_pathway", "update_pathway", "open_attachment", "use_whiteboard", "use_calculator", "add_proposition", "look_up", "draw_sketch", "draw_mermaid", "read_sketch", "learn_language"] : []),
    "ask_multiple_choice",
    "ask_open",
    ...(process.env.NEXT_SERVER ? ["ask_to_say", "ask_to_write"] : []),
  ]);
  assert.ok(first.tools.every((t) => t.eager_input_streaming && t.input_schema));
  const asking = first.tools.filter((t) => t.name.startsWith("ask_"));
  assert.ok(asking.every((t) => !!t.strict === !["ask_to_say", "ask_to_write"].includes(t.name) && t.input_schema.additionalProperties === false));
  // One constant system prompt: the chat prompt, a blank line, the teaching section.
  assert.match(first.system[0].text, /never invent one\.[^]*\n\nTeaching\n\nYou are the user's teacher\./);
  assert.equal(first.system.length, 1);
  // The tool loop sends the full assistant content, thinking included, and the tool result back.
  const second = claude.calls[1].params.messages;
  assert.deepEqual(second.slice(0, 1), first.messages);
  assert.equal(second[1].content[0].type, "thinking");
  assert.equal(second[2].content[0].type, "tool_result");
  assert.equal(JSON.parse(second[2].content[0].content).results[0].id, seed.id);

  // Both messages are stored; the next turn sends only its own text.
  const chat = body(await notesRequest("/v2/chats/get", account, { id: started.id }));
  assert.deepEqual(chat.messages.map((m) => m.role), ["user", "assistant"]);
  assert.deepEqual(chat.messages[0].attachments, [seed.id]);
  assert.equal(chat.messages[0].context, undefined, "server-side context isn't sent back");
  assert.equal(chat.messages[1].id, done.messageId);
  assert.equal(chat.messages[1].text, "Checking your graph.\n\nYes [[" + seed.id + "]]. " + long);
  assert.deepEqual(chat.messages[1].steps, [{ tool: "search_graph", label: "Searched the graph", detail: "infinitely many primes" }]);
  assert.equal(chat.messages[1].usd, 0.036);
  assert.ok((await chats.get(account, started.id)).messages[0].context.startsWith("Today is "));
  assert.deepEqual(body(await notesRequest("/v2/chats", account, {})).chats.map((c) => [c.id, c.messages]), [[started.id, 2]]);

  // However long, an ordinary reply is not evidence of what the user understands.
  assert.ok(long.length > 6000);
  assert.equal(queued.length, 0);
  assert.deepEqual(body(await notesRequest("/v2/graph/extract", account, { chatId: started.id })), { job: null });

  // Usage: the chat at Opus rates.
  const summary = body(await notesRequest("/v2/usage", account, {}));
  assert.equal(summary.ai.today, 1);
  assert.ok(Math.abs(summary.ai.usd - 0.036) < 1e-9);

  // A follow-up in the same chat carries the stored history.
  claude.script.push({ stop_reason: "end_turn", usage, content: [thinking, { type: "text", text: "Twin primes are open." }] });
  const next = capture();
  await chatStream(chatEvent(token, { chatId: started.id, text: "And twin primes?" }), null, next.open);
  assert.deepEqual(next.out.lines.map((l) => l.type), ["chat", "text", "done"]);
  assert.deepEqual(next.out.lines[0], { type: "chat", id: started.id, title: "Why are there infinitely many primes?" });
  const replay = claude.calls.at(-1).params.messages;
  assert.deepEqual(replay.map((m) => m.role), ["user", "assistant", "user"]);
  assert.deepEqual(unmarked(replay[0]), unmarked(first.messages[0]), "earlier turns replay byte for byte");
  assert.deepEqual(replay[1].content, [{ type: "text", text: chat.messages[1].text }]);
  assert.equal(replay[2].content.at(-1).text, "And twin primes?");
  assert.equal(queued.length, 0);
  assert.equal(claude.calls.length, 3, "the extractor was never called");
});

test("AI chat enforces the monthly budget, input limits and signed tokens", async () => {
  const reply = { stop_reason: "end_turn", usage: { ...usage, input_tokens: 30000 }, content: [{ type: "text", text: "ok" }] };
  setup(fakeClaude([reply, reply]));
  const { token } = await chatToken(account);
  const ask = async (input, t = token, origin) => {
    const { out, open } = capture();
    await chatStream(chatEvent(t, input, origin), null, open);
    return out;
  };
  const one = { text: "hi" };
  const answered = await ask(one);
  assert.deepEqual(answered.lines.map((l) => l.type), ["chat", "text", "done"]);
  // $0.1 budget: 30k input tokens at $4/M plus output is $0.13, so the second turn is refused.
  const blocked = await ask({ chatId: answered.lines[0].id, text: "again" });
  assert.match(blocked.lines.find((l) => l.type === "error").message, /monthly AI budget/);
  assert.deepEqual(blocked.lines.at(-1), { type: "done", messageId: null, usd: 0 });
  assert.equal(body(await notesRequest("/v2/chats/get", account, { id: answered.lines[0].id })).messages.length, 2, "a refused turn stores nothing");
  assert.equal((await ask(one, "bad.token")).status, 401);
  assert.equal((await ask(one, token, "https://evil.example")).status, 403);
  assert.equal((await ask({})).status, 400);
  assert.equal((await ask({ text: "   " })).status, 400);
  assert.equal((await ask({ text: "x".repeat(32001) })).status, 400);
  assert.equal((await ask({ text: "x", chatId: "../c" })).status, 400);
  assert.equal((await ask({ text: "x", attachments: ["Plan.md"] })).status, 400);
  assert.equal((await ask({ text: "x", attachments: Array.from({ length: 11 }, (_, i) => "n_00000000000" + (i % 10)) })).status, 400);
  const missing = await ask({ chatId: "c_000000000000", text: "x" });
  assert.match(missing.lines[0].message, /no longer exists/);
  const expired = await chatToken(account, -1);
  assert.equal(await verifyChatToken(expired.token), null);
  assert.equal(await verifyChatToken(token.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), null);
  const grant = body(await notesRequest("/v2/ai", account, {}));
  assert.equal(grant.url, process.env.CHAT_URL);
  assert.equal(await verifyChatToken(grant.token), account);
});

test("Chats are listed, read without server-only fields, renamed and deleted", async () => {
  const { chats, queued } = setup();
  const call = async (path, input) => {
    const r = await notesRequest(path, account, input);
    return { status: r.statusCode, ...JSON.parse(r.body) };
  };
  assert.deepEqual(await call("/v2/chats", {}), { status: 200, chats: [], totals: { sent: 0, answered: 0 } });
  const chat = await chats.create(account, "Quiz");
  await chats.append(account, chat.id, { role: "user", text: "Quiz me", context: "Today is 2026-12-25." });
  const question = { id: "q_1", kind: "choice", question: "Which is prime?", options: ["4", "7"] };
  await chats.append(account, chat.id, { role: "assistant", text: "Which is prime?", question, hidden: { correct: 1, explanation: "Only 7." } });
  const got = await call("/v2/chats/get", { id: chat.id });
  assert.equal(got.status, 200);
  assert.deepEqual(got.messages.map((m) => m.text), ["Quiz me", "Which is prime?"]);
  assert.ok(got.messages.every((m) => !("hidden" in m) && !("context" in m)));
  assert.doesNotMatch(JSON.stringify(got), /Only 7|correct/);
  assert.deepEqual(got.messages[1].question.options, ["4", "7"]);
  // Stored as written: the answer key stays on the server.
  assert.deepEqual((await chats.get(account, chat.id)).messages[1].hidden, { correct: 1, explanation: "Only 7." });
  assert.equal((await call("/v2/chats/get", { id: "c_000000000000" })).status, 404);
  assert.equal((await call("/v2/chats/get", { id: "../index" })).status, 400);
  assert.equal((await call("/v2/chats/get", {})).status, 400);

  assert.deepEqual(await call("/v2/chats/rename", { id: chat.id, title: "Primes quiz" }), { status: 200, ok: true });
  assert.deepEqual((await call("/v2/chats", {})).totals, { sent: 1, answered: 0 });
  assert.equal((await call("/v2/chats", {})).chats[0].title, "Primes quiz");
  assert.equal((await call("/v2/chats/rename", { id: chat.id, title: " " })).status, 400);
  assert.equal((await call("/v2/chats/rename", { id: "c_000000000000", title: "x" })).status, 404);

  // Extraction is queued only for an assessed answer, and only once at a time.
  assert.equal((await call("/v2/graph/extract", { chatId: "x" })).status, 400);
  assert.equal((await call("/v2/graph/extract", { chatId: "c_000000000000" })).status, 404);
  assert.deepEqual(await call("/v2/graph/extract", { chatId: chat.id }), { status: 200, job: null });
  await chats.append(account, chat.id, { role: "user", text: "B", answer: { questionId: "q_1", choice: 1, confidence: 90 } });
  await chats.append(account, chat.id, { role: "assistant", text: "Right." });
  const job = (await call("/v2/graph/extract", { chatId: chat.id })).job;
  assert.deepEqual([job.kind, job.target, job.state], ["chat", chat.id, "queued"]);
  assert.equal((await call("/v2/graph/extract", { chatId: chat.id })).job.id, job.id);
  assert.equal(queued.length, 1);
  const quiet = await chats.create(account, "Empty");
  assert.deepEqual(await call("/v2/graph/extract", { chatId: quiet.id }), { status: 200, job: null });

  assert.deepEqual(await call("/v2/chats/delete", { id: chat.id }), { status: 200, ok: true });
  assert.equal((await call("/v2/chats/get", { id: chat.id })).status, 404);
  assert.equal((await call("/v2/chats/delete", { id: chat.id })).status, 404);
  assert.deepEqual((await call("/v2/chats", {})).chats.map((c) => c.id), [quiet.id]);
});

test("Imported sources are validated, queued, extracted by the worker in parts and can be deleted", async () => {
  const words = (word, n) => (word + " ").repeat(n).trim() + ".";
  const text = "# Greek\n\n" + words("alpha", 7000) + "\n\n" + words("beta", 7000) + "\n\n" + words("gamma", 7000);
  const letter = (name, n) => findings([prop("p1", name, name + " is the " + n + " letter of the Greek alphabet.", passages ? "s1" : null)]);
  const claude = fakeClaude([letter("Alpha", "first"), letter("Beta", "second"), linksTo([]), letter("Gamma", "third"), linksTo([])]);
  const { queued, graph } = setup(claude);
  const call = async (path, input) => {
    const r = await notesRequest(path, account, input);
    return { status: r.statusCode, ...JSON.parse(r.body) };
  };
  for (const path of ["", "/etc/passwd", "a/../b.md", "a//b.md", "x".repeat(501), 7])
    assert.equal((await call("/v2/graph/import", { path, text: "x" })).status, 400, String(path));
  assert.equal((await call("/v2/graph/import", { path: "Big.md", text: "é".repeat(1024 * 1024 + 1) })).status, 400);
  assert.equal((await call("/v2/graph/import", { path: "None.md" })).status, 400);
  const imported = await call("/v2/graph/import", { path: "Notes/Greek.md", text });
  assert.equal(imported.status, 200);
  assert.deepEqual([imported.source.name, imported.source.path, imported.source.chars, imported.source.status], ["Greek", "Notes/Greek.md", text.length, "queued"]);
  assert.equal(imported.source.id, "src_" + sum("Notes/Greek.md").slice(0, 16));

  // The first invocation is nearly out of time after one part, so it hands
  // the rest to a fresh invocation.
  const short = { getRemainingTimeInMillis: () => 239000 };
  assert.deepEqual(await worker(queued[0], short), passages ? { ok: true, next: 0 } : { ok: true, next: 1 });
  assert.deepEqual(queued[1], passages ? queued[0] : { ...queued[0], from: 1 });
  let source = (await call("/v2/graph", {})).sources[0];
  assert.deepEqual([source.status, source.stats], ["extracting", { propositions: 1, chains: 0, linked: 0 }]);
  const finished = await worker(queued[1], { getRemainingTimeInMillis: () => 900000 });
  assert.equal(finished.ok, true);
  if (!passages) assert.deepEqual([finished.stats.processed, finished.stats.next], [2, null]);
  const snapshot = await call("/v2/graph", {});
  source = snapshot.sources[0];
  assert.deepEqual([source.status, source.stats, source.error], ["done", { propositions: 3, chains: 0, linked: 0 }, undefined]);
  assert.deepEqual(snapshot.nodes.map((n) => n.name).sort(), ["Alpha", "Beta", "Gamma"]);
  assert.equal(snapshot.jobs.find((j) => j.id === queued[0].job.id).state, "done");
  assert.equal(claude.calls.length, 5);

  // Importing it again reads only parts that changed.
  const changed = text.replace(/gamma/g, "delta");
  claude.script.push(letter("Delta", "fourth"), linksTo([]));
  await call("/v2/graph/import", { path: "Notes/Greek.md", text: changed });
  const again = await worker(queued.findLast((q) => q.job.kind === "source"));
  if (!passages) assert.equal(again.stats.processed, 1);
  assert.equal(claude.calls.length, 7);
  assert.equal((await call("/v2/graph", {})).sources[0].stats.propositions, passages ? 3 : 4, "a note no longer says what is gone from it");

  // Deleting a source removes what only it supports.
  assert.deepEqual(await call("/v2/graph/delete", { sourceId: imported.source.id }), { status: 200, ok: true });
  const after = await call("/v2/graph", {});
  assert.deepEqual([after.sources, after.nodes], [[], []]);
  assert.equal((await graph.sourceText(account, imported.source.id)), null);
});

test("A job that cannot be queued fails visibly instead of waiting forever", async () => {
  setup(fakeClaude([]), {
    enqueue: async () => {
      throw Object.assign(Error("AccessDeniedException"), { name: "AccessDeniedException" });
    },
  });
  const r = body(await notesRequest("/v2/graph/import", account, { path: "A.md", text: "Alpha is a letter." }));
  assert.deepEqual([r.job.state, r.job.error], ["failed", "Extraction could not start. Try again."]);
  assert.deepEqual([r.source.status, r.source.error], ["failed", "Extraction could not start. Try again."]);
  assert.deepEqual(await worker({ account: "nope", job: {} }), { ok: false });
});

test("Agents are limited to a daily number of tool calls", async () => {
  setup();
  const { token } = body(await notesRequest("/v2/agents", account, { action: "create", name: "Busy", scope: "read" }));
  const call = () =>
    agentRequest("POST", { authorization: "Bearer " + token }, JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_sources", arguments: {} } }));
  for (let i = 0; i < 40; i++) assert.equal(body(await call()).result.isError, undefined);
  const over = body(await call()).result;
  assert.equal(over.isError, true);
  assert.match(over.content[0].text, /limit of 40 agent tool calls/);
  assert.equal(body(await notesRequest("/v2/usage", account, {})).mcp.today, 40);
});

// The Messages API's rules for a request's messages: user first and last,
// roles alternate, no empty text, and every tool_use answered by tool_results
// at the start of the very next message, with none answering anything else.
function assertValidRequest(messages) {
  assert.equal(messages[0].role, "user");
  const blocksOf = (m) => (typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content);
  messages.forEach((m, i) => {
    if (i) assert.notEqual(m.role, messages[i - 1].role, `messages ${i - 1} and ${i} share a role`);
    const blocks = blocksOf(m);
    assert.ok(blocks.length, `message ${i} is empty`);
    for (const b of blocks) if (b.type === "text") assert.ok(b.text.trim(), `message ${i} has an empty text block`);
    const results = blocks.filter((b) => b.type === "tool_result");
    if (m.role === "assistant") return assert.equal(results.length, 0);
    const leading = blocks.findIndex((b) => b.type !== "tool_result");
    assert.equal(results.length, leading === -1 ? blocks.length : leading, `message ${i}: tool_result after other content`);
    const uses = i ? blocksOf(messages[i - 1]).filter((b) => b.type === "tool_use") : [];
    assert.deepEqual(results.map((r) => r.tool_use_id).sort(), uses.map((u) => u.id).sort(), `message ${i}: unmatched tool_result`);
  });
  const last = blocksOf(messages.at(-1));
  if (messages.at(-1).role === "assistant") assert.ok(!last.some((b) => b.type === "tool_use"), "ends on an unanswered tool_use");
}
const primeQuestion = {
  question: "Which of these numbers is prime?",
  options: ["A) 4", "B) 7", "C) 9"],
  correct: 1,
  explanation: "7 has no divisors but 1 and itself; 9 = 3·3 catches people who think odd means prime.",
  confidence: true,
};

test("AI chat asks a question, takes the answer as its tool_result, and takes ordinary text as a possible answer", async () => {
  const claude = fakeClaude([
    {
      stop_reason: "tool_use",
      usage,
      content: [
        thinking,
        { type: "tool_use", id: "toolu_q1", name: "ask_multiple_choice", input: { message: "Quick check before we go on.", ...primeQuestion } },
      ],
    },
  ]);
  const { chats, queued, graph } = setup(claude);
  const { token } = await chatToken(account);
  const turn = async (input) => {
    const { out, open } = capture();
    await chatStream(chatEvent(token, input), null, open);
    return out;
  };

  // 1. Claude asks: the stream ends with the question, without its answer key.
  const asked = await turn({ text: "Quiz me on primes" });
  assert.equal(asked.status, 200);
  // What Claude says with the question streams as text while the call arrives.
  const typesOf = (out) => out.lines.map((l) => l.type).filter((t, i, all) => t !== "text" || all[i - 1] !== "text");
  const textOf = (out) => out.lines.filter((l) => l.type === "text").map((l) => l.text).join("");
  assert.deepEqual(typesOf(asked), ["chat", "text", "question", "done"]);
  assert.ok(asked.lines.filter((l) => l.type === "text").length > 2);
  assert.equal(textOf(asked), "Quick check before we go on.");
  const chatId = asked.lines[0].id;
  const { question } = asked.lines.at(-2);
  assert.match(question.id, /^q_[0-9A-Za-z]{12}$/);
  assert.deepEqual(question, {
    id: question.id,
    kind: "choice",
    question: "Which of these numbers is prime?",
    options: ["4", "7", "9"],
    confidence: true,
  });
  assert.doesNotMatch(JSON.stringify(asked.lines), /correct|explanation|odd means prime|toolu_q1/);
  assert.equal(claude.calls.length, 1, "no tool_result round after a question");
  assert.match(asked.lines.at(-1).messageId, /^m_/);

  // 2. The stored chat shows the question without hidden; the server keeps it.
  const shown = body(await notesRequest("/v2/chats/get", account, { id: chatId }));
  assert.deepEqual(shown.messages.map((m) => m.role), ["user", "assistant"]);
  assert.equal(shown.messages[1].text, "Quick check before we go on.");
  assert.deepEqual(shown.messages[1].question, question);
  assert.ok(!("hidden" in shown.messages[1]));
  assert.doesNotMatch(JSON.stringify(shown), /odd means prime|toolu_q1|"correct"/);
  assert.deepEqual((await chats.get(account, chatId)).messages[1].hidden, {
    correct: 1,
    explanation: primeQuestion.explanation,
    toolUseId: "toolu_q1",
  });

  // 3. Bad answers are refused with a 400 before anything is stored or sent.
  for (const [input, message] of [
    [{ chatId, answer: { questionId: "q_000000000000", choice: 1 } }, /no longer open/],
    [{ chatId, answer: { questionId: question.id, choice: 3 } }, /Choose one of the options/],
    [{ chatId, answer: { questionId: question.id, choice: 1, confidence: 150 } }, /0 to 100/],
    [{ chatId, answer: "B" }, /answer/],
    [{ answer: { questionId: question.id, choice: 1 } }, /no longer open/],
  ]) {
    const refused = await turn(input);
    assert.equal(refused.status, 400, JSON.stringify(input));
    assert.match(refused.lines[0].message, message);
  }
  assert.equal(claude.calls.length, 1);
  assert.equal((await chats.get(account, chatId)).messages.length, 2);

  // 4. The answer: {chatId, answer} without text. Claude gets it as the
  // tool_result of the question's tool_use, with confidence and thinking.
  claude.script.push({ stop_reason: "end_turn", usage, content: [thinking, { type: "text", text: "Right: 7 is prime." }] });
  const answered = await turn({
    chatId,
    text: "this text is ignored",
    answer: { questionId: question.id, choice: 1, confidence: 70, thinking: "7 only splits as 1 × 7 <b>sure</b>", dictated: true },
  });
  assert.equal(answered.status, 200);
  assert.deepEqual(answered.lines.map((l) => l.type), ["chat", "text", "done"]);
  const answerRequest = claude.calls[1].params.messages;
  assertValidRequest(answerRequest);
  assert.deepEqual(answerRequest.map((m) => m.role), ["user", "assistant", "user"]);
  assert.deepEqual(unmarked(answerRequest[0]), unmarked(claude.calls[0].params.messages[0]), "the first turn replays byte for byte");
  assert.deepEqual(answerRequest[1].content, [
    {
      type: "tool_use",
      id: "toolu_q1",
      name: "ask_multiple_choice",
      input: { message: "Quick check before we go on.", ...primeQuestion, options: ["4", "7", "9"] },
    },
  ]);
  const [result, dated, ...rest] = answerRequest[2].content;
  assert.equal(rest.length, 0);
  assert.equal(result.type, "tool_result");
  assert.equal(result.tool_use_id, "toolu_q1");
  assert.ok(!result.is_error);
  assert.match(result.content, /They chose B, "7", the correct option\./);
  assert.match(result.content, /Confidence: 70 %\./);
  assert.match(result.content, /<user_thinking>\n7 only splits as 1 × 7 &lt;b&gt;sure&lt;\/b&gt;\n<\/user_thinking>/);
  assert.match(result.content, /dictated by voice/);
  assert.match(dated.text, /^Today is 20\d\d-\d\d-\d\d\.$/);
  assert.doesNotMatch(JSON.stringify(answerRequest), /this text is ignored/);
  const stored = (await chats.get(account, chatId)).messages;
  assert.deepEqual(stored.map((m) => m.role), ["user", "assistant", "user", "assistant"]);
  assert.equal(stored[2].text, "B · 70 % confident");
  assert.deepEqual(stored[2].answer, {
    questionId: question.id,
    choice: 1,
    confidence: 70,
    thinking: "7 only splits as 1 × 7 <b>sure</b>",
    dictated: true,
  });
  assert.equal(stored[3].text, "Right: 7 is prime.");
  assert.deepEqual(body(await notesRequest("/v2/chats/get", account, { id: chatId })).messages[2].answer, stored[2].answer);
  // The assessed answer queues one extraction, linked to the question card.
  assert.deepEqual(queued.map((q) => [q.job.kind, q.job.target]), [["chat", chatId]]);
  const card = stored[1].id;
  claude.script.push((params) => {
    assert.equal(params.model, "claude-sonnet-5-6");
    assert.match(params.messages[0].content[0].text, new RegExp('<exchange id="' + card + '">'));
    return findings([prop("p1", "Prime number", "A prime number has exactly two positive divisors.", card)]);
  });
  assert.deepEqual((await worker(queued[0])).ok, true);
  assert.deepEqual((await graph.snapshot(account)).nodes[0].provenance, [{ source: "chat:" + chatId, messageId: card }]);
  assert.deepEqual(body(await notesRequest("/v2/graph/extract", account, { chatId })), { job: null });
  // Answered, so no longer open.
  const again = await turn({ chatId, answer: { questionId: question.id, choice: 1 } });
  assert.equal(again.status, 400);
  assert.match(again.lines[0].message, /no longer open/);

  // 5. An open question, replied to by typing: the note about that is its tool_result,
  // then the context and the user's text.
  claude.script.push({
    stop_reason: "tool_use",
    usage,
    content: [
      {
        type: "tool_use",
        id: "toolu_q2",
        name: "ask_open",
        input: { message: "Now in your own words.", question: "Why is 1 not prime?", placeholder: "A sentence is enough.", explanation: "Unique factorisation." },
      },
    ],
  });
  const open = await turn({ chatId, text: "Another one" });
  assert.deepEqual(typesOf(open), ["chat", "text", "question", "done"]);
  const second = open.lines.at(-2).question;
  assert.deepEqual(second, {
    id: second.id,
    kind: "open",
    question: "Why is 1 not prime?",
    placeholder: "A sentence is enough.",
    confidence: false,
  });
  // Whatever was typed gets a response: a new question alone is refused.
  claude.script.push({ stop_reason: "tool_use", usage, content: [{ type: "tool_use", id: "toolu_q3", name: "ask_open", input: { message: "", question: "And 0?" } }] });
  claude.script.push({ stop_reason: "end_turn", usage, content: [{ type: "text", text: "Twin primes differ by 2." }] });
  const typed = await turn({ chatId, text: "Tell me about twin primes instead" });
  assert.deepEqual(typed.lines.map((l) => l.type), ["chat", "text", "done"]);
  assert.match(claude.calls.at(-1).params.messages.at(-1).content[0].content, /no response to what they just sent/);
  const typedRequest = claude.calls.at(-2).params.messages;
  assertValidRequest(typedRequest);
  assert.deepEqual(unmarked(typedRequest.slice(0, 3)), unmarked(answerRequest), "earlier turns, the answered question included, replay byte for byte");
  assert.deepEqual(typedRequest.at(-2).content.at(-1), { type: "tool_use", id: "toolu_q2", name: "ask_open", input: {
    message: "Now in your own words.",
    question: "Why is 1 not prime?",
    placeholder: "A sentence is enough.",
    explanation: "Unique factorisation.",
    confidence: false,
  } });
  const [note, context, text] = typedRequest.at(-1).content;
  assert.deepEqual([note.type, note.tool_use_id, note.is_error], ["tool_result", "toolu_q2", undefined]);
  assert.match(note.content, /instead of using the card for question q_[0-9A-Za-z]{12}\./);
  assert.match(context.text, /^Today is /);
  assert.equal(text.text, "Tell me about twin primes instead");
  const last = (await chats.get(account, chatId)).messages;
  assert.equal(last.length, 8);
  assert.equal(last[6].answer, undefined, "a typed reply is an ordinary message");
  // Nothing is open now, so an answer from its card is refused.
  assert.equal((await turn({ chatId, answer: { questionId: second.id, text: "late" } })).status, 400);
  assert.equal(queued.length, 2, "asking queues nothing; the reply to a typed message, which may be an answer, does");
});

test("AI chat refuses questions that break the rules with is_error results and keeps going", async () => {
  const claude = fakeClaude([
    // A question alongside another tool: the question is refused, the search runs.
    {
      stop_reason: "tool_use",
      usage,
      content: [
        { type: "text", text: "Let me look first." },
        { type: "tool_use", id: "t1", name: "search_graph", input: { query: "primes" } },
        { type: "tool_use", id: "toolu_a", name: "ask_multiple_choice", input: primeQuestion },
      ],
    },
    // Two questions at once: both refused.
    {
      stop_reason: "tool_use",
      usage,
      content: [
        { type: "tool_use", id: "toolu_b", name: "ask_open", input: { question: "Why?" } },
        { type: "tool_use", id: "toolu_c", name: "ask_open", input: { question: "How?" } },
      ],
    },
    // An invalid question: refused with what to fix.
    {
      stop_reason: "tool_use",
      usage,
      content: [
        {
          type: "tool_use",
          id: "toolu_d",
          name: "ask_multiple_choice",
          input: { ...primeQuestion, options: ["4", "7", "All of the above"] },
        },
      ],
    },
    // Then a valid one ends the turn.
    {
      stop_reason: "tool_use",
      usage,
      content: [{ type: "tool_use", id: "toolu_e", name: "ask_multiple_choice", input: primeQuestion }],
    },
  ]);
  const { chats } = setup(claude);
  const { token } = await chatToken(account);
  const { out, open } = capture();
  await chatStream(chatEvent(token, { text: "Test me" }), null, open);
  assert.deepEqual(out.lines.map((l) => l.type), ["chat", "text", "tool", "question", "done"]);
  assert.equal(claude.calls.length, 4);
  for (const call of claude.calls) assertValidRequest(call.params.messages);
  const resultsOf = (i) => claude.calls[i].params.messages.at(-1).content;
  const [refusedMixed, searched] = resultsOf(1);
  assert.deepEqual([refusedMixed.tool_use_id, refusedMixed.is_error], ["toolu_a", true]);
  assert.match(refusedMixed.content, /only tool call[^]*not shown to the user/);
  assert.deepEqual([searched.tool_use_id, searched.is_error], ["t1", undefined]);
  assert.deepEqual(resultsOf(2).map((r) => [r.tool_use_id, r.is_error]), [["toolu_b", true], ["toolu_c", true]]);
  assert.match(resultsOf(2)[0].content, /one question at a time/);
  assert.deepEqual(resultsOf(3).map((r) => [r.tool_use_id, r.is_error]), [["toolu_d", true]]);
  assert.match(resultsOf(3)[0].content, /refers to the other options/);
  const [, reply] = (await chats.get(account, out.lines[0].id)).messages;
  assert.equal(reply.text, "Let me look first.");
  assert.deepEqual(reply.steps.map((s) => s.tool), ["search_graph"], "refused questions are not steps");
  assert.equal(reply.hidden.toolUseId, "toolu_e");
  assert.deepEqual(reply.question, out.lines[3].question);
});

test("What Claude says with a question is kept once, and an answer is never met with only a new question", async () => {
  const ask = (id, message, over = {}) => ({
    stop_reason: "tool_use",
    usage,
    content: [thinking, { type: "tool_use", id, name: "ask_multiple_choice", input: { message, ...primeQuestion, ...over } }],
  });
  const claude = fakeClaude([
    // Shown as it streamed, then refused for its options: the retry repeats it.
    ask("toolu_a", "Let's start here.", { options: ["4", "4", "7"] }),
    ask("toolu_b", "Let's start here."),
    // No word about the answer: refused. Then assessed.
    ask("toolu_c", ""),
    ask("toolu_d", "Not quite: 9 is 3 × 3."),
  ]);
  const { chats, queued } = setup(claude);
  const { token } = await chatToken(account);
  const turn = async (input) => {
    const { out, open } = capture();
    await chatStream(chatEvent(token, input), null, open);
    return out.lines;
  };
  const first = await turn({ text: "Teach me primes" });
  const chatId = first[0].id;
  const { question } = first.at(-2);
  assert.match(claude.calls[1].params.messages.at(-1).content[0].content, /say the same thing.*Your message was shown/s);
  const second = await turn({ chatId, answer: { questionId: question.id, choice: 2, confidence: 95, thinking: "9 is odd" } });
  assert.match(claude.calls[3].params.messages.at(-1).content[0].content, /no response to what they just sent/);
  assert.equal(second.at(-2).type, "question");
  const { messages } = await chats.get(account, chatId);
  assert.deepEqual(messages.filter((m) => m.role === "assistant").map((m) => m.text), ["Let's start here.", "Not quite: 9 is 3 × 3."]);
  for (const call of claude.calls) assertValidRequest(call.params.messages);
  assert.equal(queued.length, 1, "the thinking behind a wrong answer may show what is missing");
});

test("An answer assessed while the chat's job is running gets a job of its own", async () => {
  const claude = fakeClaude([]);
  const { chats, queued, startJob } = setup(claude);
  const chat = await chats.create(account, "Quiz");
  const answered = async (n) => {
    const question = { id: "q_" + n, kind: "open", question: "QUESTION " + n, confidence: false };
    await chats.append(account, chat.id, { role: "assistant", text: "", question, hidden: { toolUseId: "toolu_" + n } });
    await chats.append(account, chat.id, { role: "user", text: "a", answer: { questionId: question.id, text: "ANSWER " + n } });
    await chats.append(account, chat.id, { role: "assistant", text: "Right." });
    return startJob(account, "chat", chat.id, { reuse: true });
  };
  const job = await answered(1);
  let reused;
  claude.script.push(async () => {
    reused = await answered(2);
    return findings([]);
  });
  await worker(queued[0]);
  assert.equal(reused.id, job.id, "handed to the running job");
  assert.equal(queued.length, 2);
  assert.notEqual(queued[1].job.id, job.id);
  claude.script.push(findings([]));
  await worker(queued[1]);
  const prompt = claude.calls[1].params.messages[0].content[0].text;
  assert.ok(prompt.includes("ANSWER 2") && !prompt.includes("ANSWER 1"));
  assert.equal(queued.length, 2, "nothing left to read");
});

test("The chat has no name or persona, but never hides what it is", async () => {
  const claude = fakeClaude([{ stop_reason: "refusal", usage, content: [] }]);
  setup(claude);
  const { token } = await chatToken(account);
  const { out, open } = capture();
  await chatStream(chatEvent(token, { text: "hi" }), null, open);
  assert.equal(out.lines.find((l) => l.type === "error").message, "The reply was declined.");
  const prompt = claude.calls[0].params.system[0].text;
  assert.doesNotMatch(prompt, /You are Claude/);
  assert.match(prompt, /You have no name, character or persona here/);
  assert.match(prompt, /sincerely ask[^]*an AI model, Claude, made by Anthropic\. Never deny it/);
  // The graph is described truthfully.
  assert.match(prompt, /what the person has shown they understand by answering your questions/);
  if (process.env.NEXT_SERVER) {
    assert.match(prompt, /Nothing counts as understood because you explained it/);
    assert.match(prompt, /only came up in a chat is an idea they have yet to show/);
    assert.match(prompt, /by answering a question about one, asking you to add it, writing a note about it or importing one/);
  } else assert.match(prompt, /Nothing you explain is added because you explained it/);
});
