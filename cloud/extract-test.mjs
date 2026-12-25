// Extractor and auditor agents with a scripted Claude, over the real graph
// core, chat history and usage on in-memory S3. No AWS or network.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { APIUserAbortError, AnthropicError } from "@anthropic-ai/sdk";
import { fakeS3, fakeVectors } from "./fakes.mjs";
import { createGraph } from "./graph.mjs";
import { createChats } from "./chats.mjs";
import { createUsage, cost, LimitReached } from "./usage.mjs";
import { createExtraction, documentParts, PART_TOKENS, EXTRACTOR, AUDITOR } from "./extract.mjs";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const account = sha("kettle:extract");
const bucket = "kettle-test-only";
const used = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-12, a + " ≈ " + b);

// Each stream() call takes the next scripted reply: a message, an Error to
// throw, or a function returning either.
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
          return {
            on() {
              return this;
            },
            async finalMessage() {
              if (!step) throw Error("No scripted reply");
              const out = typeof step === "function" ? await step(params, options) : step;
              if (out instanceof Error) throw out;
              return structuredClone(out);
            },
          };
        },
      },
    },
  };
}
const thinking = { type: "thinking", thinking: "", signature: "sig" };
const reply = (...blocks) => ({ stop_reason: "tool_use", usage: used, content: [thinking, ...blocks] });
const findings = (propositions, chains = [], id = "tu_find") =>
  reply({ type: "tool_use", id, name: "submit_findings", input: { propositions, chains } });
const links = (list, id = "tu_links") => reply({ type: "tool_use", id, name: "submit_links", input: { links: list } });
const prop = (id, name, statement, extra = {}) => ({ id, name, statement, aliases: [], messageId: null, ...extra });

function setup(script = [], { budget = 20, wrap = (g) => g } = {}) {
  const s3 = fakeS3();
  const graph = createGraph({ s3, bucket, vectors: fakeVectors(), vectorBucket: "kettle-test-vectors" });
  const chats = createChats({ s3, bucket });
  const usage = createUsage({
    s3,
    bucket,
    limits: { aiMonthlyUsd: budget, aiDailyTurns: 200, mcpDailyCalls: 5000, storageBytes: 1e9, files: 50000, agents: 20 },
  });
  const claude = fakeClaude(script);
  const extraction = createExtraction({ client: claude, graph: wrap(graph), chats, usage, s3, bucket });
  return { graph, chats, usage, claude, extraction };
}
// As /v2/graph/import stores a source.
async function addSource(graph, path, text) {
  const id = "src_" + sha(path).slice(0, 16);
  await graph.putSourceText(account, id, text);
  await graph.upsertSource(account, {
    id,
    name: path.split("/").pop().replace(/\.[^.]+$/, ""),
    path,
    chars: text.length,
    importedAt: new Date().toISOString(),
    status: "queued",
  });
  return id;
}
const sourceOf = async (graph, id) => (await graph.read(account)).sources[id];
const PRIMES =
  "# Primes\n\nA prime number is a natural number greater than 1 with no positive divisors other than 1 and itself.\n\n" +
  "Euclid proved that there are infinitely many primes: multiplying any finite list of primes and adding 1 gives a number with a prime factor missing from the list.";

test("Costs are per model, and a refused attempt is billed at its own model's rates", () => {
  // Claude API list prices per million tokens.
  assert.equal(cost({ input_tokens: 1e6 }, "claude-sonnet-5-6"), 2);
  assert.equal(cost({ output_tokens: 1e6 }, "claude-sonnet-5-6"), 10);
  assert.equal(cost({ cache_read_input_tokens: 1e6 }, "claude-sonnet-5-6"), 0.1);
  assert.equal(cost({ cache_creation_input_tokens: 1e6 }, "claude-sonnet-5-6"), 2.5);
  assert.equal(cost({ input_tokens: 1e6, output_tokens: 1e6 }, "claude-opus-5-6"), 24);
  const refusedThenServed = {
    input_tokens: 1000,
    output_tokens: 100,
    iterations: [
      { type: "message", model: null, input_tokens: 1000, output_tokens: 20, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      { type: "fallback_message", model: "claude-sonnet-5", input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    ],
  };
  near(cost(refusedThenServed, "claude-sonnet-5-6"), (1000 * 2 + 20 * 10 + 1000 * 2 + 100 * 10) / 1e6);
  // A model missing from the table is charged the highest listed rates.
  assert.equal(cost({ input_tokens: 1e6 }, "claude-unknown-9"), 5);
});

test("Documents split into parts of about 12,000 tokens on paragraph boundaries, with headings as context", () => {
  const words = (word, n) => (word + " ").repeat(n).trim() + ".";
  const text =
    "# Book\n\n## Chapter one\n\n" + words("alpha", 5000) + "\n\n" + words("beta", 5000) + "\n\n### Detail\n\n" + words("gamma", 3000) + "\n\n" + "x".repeat(100000);
  const parts = documentParts(text);
  assert.equal(PART_TOKENS, 12000);
  assert.equal(parts.length, 5);
  assert.ok(parts.every((p) => p.body.length <= PART_TOKENS * 4));
  assert.match(parts[0].body, /^# Book\n\n## Chapter one\n\nalpha alpha/);
  assert.equal(parts[0].section, "");
  assert.equal(parts[1].section, "Book › Chapter one");
  assert.match(parts[1].body, /^beta[^]*### Detail\n\ngamma/);
  // Text without breaks is cut at the limit.
  assert.deepEqual(parts.slice(2).map((p) => p.body.length), [48000, 48000, 4000]);
  assert.deepEqual(documentParts(text).map((p) => p.fp), parts.map((p) => p.fp), "parts are deterministic");
  assert.deepEqual(documentParts("\n\n  \n"), []);
});

test("Findings from a document are merged, covered and paid for at Sonnet 5.6 rates", async () => {
  const { graph, claude, extraction, usage } = setup([
    findings(
      [
        prop("p1", "Prime number", "A prime number is a natural number greater than 1 whose only positive divisors are 1 and itself.", {
          aliases: ["prime", " "],
        }),
        prop("p2", "Euclid's construction", "For any finite list of primes, their product plus 1 has a prime factor missing from the list."),
        prop("p3", "Infinitude of primes", "There are infinitely many prime numbers."),
      ],
      [{ premises: ["p2"], conclusion: "p3", messageId: null }],
    ),
  ]);
  const id = await addSource(graph, "Maths/Primes.md", PRIMES);
  const stats = await extraction.extractSource(account, id);
  assert.deepEqual(stats, { propositions: 3, chains: 1, linked: 0, parts: 1, processed: 1, failed: 0, next: null });
  const { nodes, chains, sources } = await graph.snapshot(account);
  assert.equal(nodes.length, 3);
  assert.deepEqual(nodes.find((n) => n.name === "Prime number").aliases, ["prime"]);
  assert.equal(chains.length, 1);
  assert.equal(sources[0].status, "done");
  assert.deepEqual(sources[0].stats, { propositions: 3, chains: 1, linked: 0 });
  assert.ok(nodes.every((n) => n.provenance[0].source === "src:" + id && !n.provenance[0].messageId));
  // The graph was empty, so the auditor was skipped.
  assert.equal(claude.calls.length, 1);
  const params = claude.calls[0].params;
  assert.equal(params.model, "claude-sonnet-5-6");
  assert.deepEqual(params.thinking, { type: "adaptive" });
  assert.deepEqual(params.output_config, { effort: "medium" });
  assert.equal(params.fallbacks, "default");
  assert.deepEqual(params.betas, ["server-side-fallback-2026-07-01"]);
  assert.deepEqual(params.system, [{ type: "text", text: EXTRACTOR, cache_control: { type: "ephemeral" } }]);
  assert.equal(params.cache_control, undefined, "a part is read once, so its text isn't cached");
  assert.equal(params.tool_choice, undefined);
  assert.deepEqual(params.tools.map((t) => [t.name, t.strict, t.eager_input_streaming]), [["submit_findings", true, true]]);
  assert.equal(params.tools[0].input_schema.additionalProperties, false);
  const prompt = params.messages[0].content[0].text;
  assert.match(prompt, /^Part 1 of 1 of the document "Maths\/Primes\.md"\./);
  assert.match(prompt, /<document>\n# Primes\n\nA prime number/);
  // $2 per million input tokens and $10 per million output tokens.
  const { doc } = await usage.load(account);
  near(doc.ai.usd, (1000 * 2 + 500 * 10) / 1e6);
  assert.equal(doc.ai.turns, 0, "extraction spends the budget, not chat turns");
  // The part is covered, so another run reads nothing.
  assert.equal(Object.keys((await extraction.coverage(account)).sources[id]).length, 1);
  assert.equal((await extraction.extractSource(account, id)).processed, 0);
  assert.equal(claude.calls.length, 1);
  assert.equal((await sourceOf(graph, id)).status, "done");
});

test("The auditor links restatements to existing propositions without seeing the source", async () => {
  const { graph, claude, extraction } = setup();
  await graph.merge(account, {
    propositions: [{ id: "x", name: "Infinitude of primes", statement: "There are infinitely many prime numbers." }],
    chains: [],
    links: [],
    origin: { source: "chat:c_AAAAAAAAAAAA" },
  });
  const [existing] = (await graph.snapshot(account)).nodes;
  const unseen = "This sentence is only in the source.";
  const id = await addSource(graph, "Maths/Euclid.md", "Primes never run out. " + unseen);
  claude.script.push(
    findings([
      prop("p1", "Primes never run out", "For every prime number there is a larger prime number."),
      prop("p2", "Euclid IX.20", "Euclid's proof that the primes are unlimited is Proposition 20 of Book IX of the Elements."),
    ]),
    reply(
      { type: "tool_use", id: "tu_a", name: "find_propositions", input: { query: "infinitely many primes" } },
      { type: "tool_use", id: "tu_b", name: "get_proposition", input: { id: existing.id } },
    ),
    links([{ id: "p1", linkTo: existing.id }]),
  );
  const stats = await extraction.extractSource(account, id);
  assert.deepEqual([stats.propositions, stats.linked], [1, 1]);
  const [, audit, followUp] = claude.calls.map((c) => c.params);
  assert.deepEqual(audit.system, [{ type: "text", text: AUDITOR, cache_control: { type: "ephemeral" } }]);
  assert.deepEqual(audit.cache_control, { type: "ephemeral" }, "the audit loop caches its growing conversation");
  assert.deepEqual(audit.tools.map((t) => t.name), ["find_propositions", "get_proposition", "submit_links"]);
  assert.ok(audit.tools.every((t) => t.strict && t.eager_input_streaming));
  const asked = audit.messages[0].content[0].text;
  assert.match(asked, /p1\. Primes never run out\nStatement: For every prime number there is a larger prime number\./);
  assert.ok(asked.includes("- " + existing.id + " (Infinitude of primes): There are infinitely many prime numbers."));
  for (const call of claude.calls.slice(1)) assert.ok(!JSON.stringify(call.params).includes(unseen), "the auditor never sees the source");
  // Both tool calls are answered in one message, after the unchanged reply.
  assert.deepEqual(followUp.messages.slice(0, 1), audit.messages);
  const [found, read] = followUp.messages[2].content;
  assert.equal(JSON.parse(found.content).results[0].id, existing.id);
  assert.equal(JSON.parse(read.content).statement, "There are infinitely many prime numbers.");
  const { nodes } = await graph.snapshot(account);
  assert.equal(nodes.length, 2);
  const merged = nodes.find((n) => n.id === existing.id);
  assert.ok(merged.aliases.includes("For every prime number there is a larger prime number."));
  assert.deepEqual(merged.provenance.map((p) => p.source), ["chat:c_AAAAAAAAAAAA", "src:" + id]);
});

test("Malformed findings get one correction; malformed twice, the part stays uncovered for the next run", async () => {
  const bad = findings([prop("p1", "Prime number", "A prime has exactly two positive divisors.")], [
    { premises: ["p9"], conclusion: "p1", messageId: null },
  ]);
  const good = findings([prop("p1", "Prime number", "A prime number has exactly two positive divisors.")], [], "tu_fixed");
  const { graph, claude, extraction } = setup([bad, good]);
  const id = await addSource(graph, "Maths/Primes.md", PRIMES);
  assert.equal((await extraction.extractSource(account, id)).propositions, 1);
  const [first, second] = claude.calls.map((c) => c.params.messages);
  // The conversation only grows: the first reply goes back unchanged.
  assert.deepEqual(second.slice(0, 1), first);
  assert.deepEqual(second[1], { role: "assistant", content: bad.content });
  const [correction] = second[2].content;
  assert.deepEqual([correction.type, correction.tool_use_id, correction.is_error], ["tool_result", "tu_find", true]);
  assert.match(correction.content, /chains\[0\] refers to "p9", not among the propositions/);

  const other = await addSource(graph, "Maths/Composites.md", "A composite number has a divisor other than 1 and itself.");
  claude.script.push(bad, bad);
  const failed = await extraction.extractSource(account, other);
  assert.deepEqual([failed.processed, failed.failed], [0, 1]);
  const source = await sourceOf(graph, other);
  assert.equal(source.status, "failed");
  assert.match(source.error, /1 of 1 parts could not be read\. Claude's submit_findings input was invalid twice/);
  assert.equal((await extraction.coverage(account)).sources[other], undefined);
  // The next run reads the part again.
  claude.script.push(findings([prop("p1", "Composite number", "A composite number is a natural number with a divisor other than 1 and itself.")]), links([]));
  assert.equal((await extraction.extractSource(account, other)).processed, 1);
  const done = await sourceOf(graph, other);
  assert.equal(done.status, "done");
  assert.equal(done.error, undefined);
});

test("Statements about the source or the people in it are sent back once", async () => {
  const { graph, claude, extraction } = setup([
    findings([prop("p1", "Primes", "The user asked why there are infinitely many primes.")]),
    findings([prop("p1", "Infinitude of primes", "There are infinitely many prime numbers.")], [], "tu_2"),
  ]);
  const id = await addSource(graph, "Maths/Primes.md", PRIMES);
  await extraction.extractSource(account, id);
  const [flag] = claude.calls[1].params.messages[2].content;
  assert.equal(flag.is_error, true);
  assert.match(flag.content, /describe the source or the people in it.*p1/);
  assert.deepEqual((await graph.snapshot(account)).nodes.map((n) => n.statement), ["There are infinitely many prime numbers."]);
});

test("Refusals fail a part; a reply without the tool gets one nudge; unusable replies are asked again", async () => {
  const { graph, claude, extraction } = setup([
    { stop_reason: "schema_enforcement_failed", usage: used, content: [] },
    new AnthropicError("Unable to parse tool parameter JSON from model."),
    { stop_reason: "end_turn", usage: used, content: [thinking, { type: "text", text: "Here are my findings." }] },
    findings([prop("p1", "Prime number", "A prime number has exactly two positive divisors.")]),
  ]);
  const id = await addSource(graph, "Maths/Primes.md", PRIMES);
  assert.equal((await extraction.extractSource(account, id)).processed, 1);
  const sent = claude.calls.map((c) => c.params.messages);
  assert.equal(sent.length, 4);
  // A discarded reply and an unreadable stream are the same request again.
  assert.deepEqual(sent[1], sent[0]);
  assert.deepEqual(sent[2], sent[0]);
  assert.equal(sent[3].length, 3);
  assert.equal(sent[3][1].content[1].text, "Here are my findings.");
  assert.match(sent[3][2].content[0].text, /^Call submit_findings now/);

  const refused = await addSource(graph, "Maths/Refused.md", "Some text.");
  claude.script.push({ stop_reason: "refusal", usage: used, content: [] });
  assert.equal((await extraction.extractSource(account, refused)).failed, 1);
  assert.match((await sourceOf(graph, refused)).error, /declined/);
});

test("The monthly budget stops a run; parts merged before it stay covered", async () => {
  const two = "alpha ".repeat(5000).trim() + "\n\n" + "beta ".repeat(6000).trim();
  const { graph, chats, claude, extraction, usage } = setup(
    [findings([prop("p1", "Alpha", "Alpha is the first letter of the Greek alphabet.")]), findings([prop("p1", "Beta", "Beta is the second letter of the Greek alphabet.")])],
    { budget: 0.005 },
  );
  const id = await addSource(graph, "Greek.md", two);
  // The first request costs $0.007, more than the whole $0.005 budget.
  await assert.rejects(extraction.extractSource(account, id), LimitReached);
  assert.equal(claude.calls.length, 1);
  const source = await sourceOf(graph, id);
  assert.equal(source.status, "partial");
  assert.match(source.error, /monthly AI budget/);
  assert.deepEqual(source.stats, { propositions: 1, chains: 0, linked: 0 });
  assert.equal(Object.keys((await extraction.coverage(account)).sources[id]).length, 1);
  // Over budget, a run doesn't start at all.
  const chat = await chats.create(account, "Greek");
  await chats.append(account, chat.id, { role: "assistant", text: "Gamma is the third letter of the Greek alphabet." });
  await assert.rejects(extraction.extractChat(account, chat.id), LimitReached);
  assert.equal(claude.calls.length, 1);
  assert.equal((await usage.load(account)).doc.ai.turns, 0);
});

test("A part counts as covered only after its merge succeeds", async () => {
  let failing = true;
  const { graph, extraction } = setup(
    [
      findings([prop("p1", "Prime number", "A prime number has exactly two positive divisors.")]),
      findings([prop("p1", "Prime number", "A prime number has exactly two positive divisors.")]),
    ],
    {
      wrap: (g) => ({
        ...g,
        async merge(...args) {
          if (!failing) return g.merge(...args);
          failing = false;
          throw Error("storage unavailable");
        },
      }),
    },
  );
  const id = await addSource(graph, "Maths/Primes.md", PRIMES);
  assert.equal((await extraction.extractSource(account, id)).failed, 1);
  assert.equal((await extraction.coverage(account)).sources[id], undefined);
  assert.equal((await sourceOf(graph, id)).status, "failed");
  assert.equal((await extraction.extractSource(account, id)).processed, 1);
  assert.equal((await sourceOf(graph, id)).status, "done");
  assert.equal((await graph.snapshot(account)).nodes.length, 1);
});

test("Chat extraction reads only uncovered assistant replies, with the question as context", async () => {
  const { graph, chats, claude, extraction } = setup();
  const chat = await chats.create(account, "Primes");
  await chats.append(account, chat.id, { role: "user", text: "Why are there infinitely many primes?" });
  const answer = await chats.append(account, chat.id, {
    role: "assistant",
    text: "Multiply any finite list of primes and add 1 [[n_AAAAAAAAAAAA]]. The result has a prime factor missing from the list, so no finite list holds every prime.",
  });
  await chats.append(account, chat.id, { role: "assistant", text: "" });
  assert.deepEqual(await extraction.uncovered(account, chat.id), { tokens: Math.ceil(answer.text.length / 4), messages: 1 });
  claude.script.push(
    findings(
      [
        prop("p1", "Infinitude of primes", "There are infinitely many prime numbers.", { messageId: answer.id }),
        prop("p2", "Euclid's construction", "For any finite list of primes, their product plus 1 has a prime factor missing from the list.", {
          messageId: answer.id,
        }),
      ],
      [{ premises: ["p2"], conclusion: "p1", messageId: null }],
    ),
  );
  assert.equal((await extraction.extractChat(account, chat.id)).propositions, 2);
  const prompt = claude.calls[0].params.messages[0].content[0].text;
  assert.match(prompt, /^Replies Claude wrote in a chat titled "Primes"\./);
  assert.ok(prompt.includes('<reply id="' + answer.id + '">\n<asked>Why are there infinitely many primes?</asked>\nMultiply any finite list'));
  assert.doesNotMatch(prompt, /\[\[n_/, "citations are links, not content");
  const { nodes, chains } = await graph.snapshot(account);
  assert.ok(nodes.every((n) => n.provenance[0].source === "chat:" + chat.id && n.provenance[0].messageId === answer.id));
  assert.equal(chains[0].provenance[0].messageId, answer.id, "a chain takes its conclusion's reply");
  assert.deepEqual(await extraction.uncovered(account, chat.id), { tokens: 0, messages: 0 });
  assert.deepEqual((await extraction.coverage(account)).chats[chat.id], {
    [answer.id]: createHash("sha256").update(answer.text).digest("hex"),
  });

  // A later reply is read on its own, and findings must name its id.
  await chats.append(account, chat.id, { role: "user", text: "And twin primes?" });
  const later = await chats.append(account, chat.id, { role: "assistant", text: "Whether infinitely many twin primes exist is an open problem." });
  const twin = (messageId, id) =>
    findings([prop("p1", "Twin prime conjecture", "Whether there are infinitely many twin primes is an open problem.", { messageId })], [], id);
  claude.script.push(twin(answer.id, "tu_wrong"), twin(later.id, "tu_right"), links([]));
  assert.equal((await extraction.extractChat(account, chat.id)).propositions, 1);
  const [, readLater, corrected] = claude.calls.map((c) => c.params.messages);
  assert.ok(readLater[0].content[0].text.includes('<reply id="' + later.id + '">\n<asked>And twin primes?</asked>'));
  assert.ok(!readLater[0].content[0].text.includes(answer.id));
  assert.match(corrected[2].content[0].content, new RegExp("messageId must be the id of the reply it comes from: " + later.id));
  assert.deepEqual(await extraction.uncovered(account, chat.id), { tokens: 0, messages: 0 });
});

test("An abort stops the run and covers nothing", async () => {
  const control = new AbortController();
  const { graph, extraction } = setup([
    () => {
      control.abort();
      return new APIUserAbortError();
    },
  ]);
  const id = await addSource(graph, "Maths/Primes.md", PRIMES);
  await assert.rejects(extraction.extractSource(account, id, control.signal), APIUserAbortError);
  const source = await sourceOf(graph, id);
  assert.equal(source.status, "failed");
  assert.match(source.error, /ran out of time/);
  assert.equal((await extraction.coverage(account)).sources[id], undefined);
  await assert.rejects(extraction.extractSource(account, id, control.signal), /abort/i);
});

test("A source deleted during extraction stays deleted", async () => {
  const state = {};
  const { graph, claude, extraction } = setup([
    async () => {
      await state.graph.deleteSource(account, state.id);
      return findings([prop("p1", "Prime number", "A prime number has exactly two positive divisors.")]);
    },
  ]);
  state.graph = graph;
  state.id = await addSource(graph, "Maths/Primes.md", PRIMES);
  const stats = await extraction.extractSource(account, state.id);
  assert.equal(stats.gone, true);
  assert.equal(claude.calls.length, 1);
  const { nodes, sources } = await graph.snapshot(account);
  assert.deepEqual([nodes, sources], [[], []], "nothing merged and the source not recreated");
});
