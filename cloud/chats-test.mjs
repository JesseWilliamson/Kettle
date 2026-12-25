// Server-side chat history over in-memory S3. No AWS or network.
import { test } from "vitest";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fakeS3 } from "./fakes.mjs";
import { createChats, titleFrom, isChatId, isMessageId } from "./chats.mjs";
import { Invalid } from "./store.mjs";

const account = createHash("sha256").update("kettle:chats").digest("hex");
function setup() {
  const s3 = fakeS3();
  let clock = Date.parse("2026-12-25T10:00:00Z");
  const chats = createChats({ s3, bucket: "kettle-test-only", now: () => new Date((clock += 1000)) });
  const stored = (key) => JSON.parse(s3.objects.get("v2/" + account + "/chats/" + key).body.toString());
  return { s3, chats, stored };
}

test("Titles come from the first message: one line, at most 60 characters", () => {
  assert.equal(titleFrom("  # Why are there\n infinitely many primes?  "), "Why are there infinitely many primes?");
  const long = titleFrom("Explain how the fundamental theorem of arithmetic implies that there are infinitely many primes");
  assert.ok(long.length <= 60, long);
  assert.match(long, /^Explain how the fundamental theorem of arithmetic implies…$/);
  assert.equal(titleFrom("   "), "New chat");
  assert.equal(titleFrom("x".repeat(100)).length, 60);
});

test("Chats are created, listed newest first, renamed and removed", async () => {
  const { chats, stored } = setup();
  const first = await chats.create(account, "First question");
  const second = await chats.create(account, "Second question");
  assert.ok(isChatId(first.id) && isChatId(second.id));
  assert.deepEqual(first.messages, []);
  assert.equal(first.rev, undefined, "internal revision is not exposed");
  assert.deepEqual((await chats.list(account)).map((c) => c.title), ["Second question", "First question"]);
  // A new message moves a chat to the top.
  await chats.append(account, first.id, { role: "user", text: "More about it" });
  const listed = await chats.list(account);
  assert.deepEqual(listed.map((c) => [c.title, c.messages]), [["First question", 1], ["Second question", 0]]);
  assert.deepEqual(Object.keys(listed[0]).sort(), ["createdAt", "id", "messages", "title", "updatedAt"]);
  // Renaming keeps the order: it isn't new activity.
  assert.equal(await chats.rename(account, second.id, "  Renamed\nchat "), true);
  assert.deepEqual((await chats.list(account)).map((c) => c.title), ["First question", "Renamed chat"]);
  assert.equal((await chats.get(account, second.id)).title, "Renamed chat");
  await assert.rejects(chats.rename(account, second.id, " \n "), Invalid);
  assert.equal(await chats.rename(account, "c_000000000000", "Nope"), false);
  assert.equal(await chats.remove(account, first.id), true);
  assert.equal(await chats.get(account, first.id), null);
  assert.deepEqual((await chats.list(account)).map((c) => c.id), [second.id]);
  assert.equal(await chats.remove(account, first.id), false);
  await assert.rejects(chats.append(account, first.id, { role: "user", text: "late" }), /no longer exists/);
  // The removed chat is remembered so a late index update cannot bring it back.
  assert.deepEqual(stored("index.json").removed, [first.id]);
  assert.equal(await chats.get(account, "not-an-id"), null);
  await assert.rejects(chats.list("not-an-account"), /Invalid account/);
});

test("Messages keep extra fields untouched and get server ids and times", async () => {
  const { chats } = setup();
  const chat = await chats.create(account, "Teach me");
  const question = { id: "q_1", kind: "choice", question: "Which is prime?", options: ["4", "7"], confidence: true };
  const asked = await chats.append(account, chat.id, {
    role: "assistant",
    text: "Quick check first.",
    steps: [{ tool: "search_graph", label: "Searched the graph", detail: "primes" }],
    usd: 0.0123,
    question,
    hidden: { correct: 1, explanation: "7 has no divisors but 1 and 7" },
    id: "not-a-message-id",
    at: "1999-01-01T00:00:00Z",
  });
  assert.ok(isMessageId(asked.id));
  assert.notEqual(asked.at, "1999-01-01T00:00:00Z");
  const answered = await chats.append(account, chat.id, {
    role: "user",
    text: "B · 70 % confident",
    answer: { questionId: "q_1", choice: 1, confidence: 70, thinking: "uh, seven only splits as one times seven", dictated: true },
  });
  const saved = await chats.get(account, chat.id);
  assert.deepEqual(saved.messages[0].question, question);
  assert.deepEqual(saved.messages[0].hidden, { correct: 1, explanation: "7 has no divisors but 1 and 7" });
  assert.deepEqual(saved.messages[0].steps, [{ tool: "search_graph", label: "Searched the graph", detail: "primes" }]);
  assert.equal(saved.messages[0].usd, 0.0123);
  assert.equal(saved.messages[1].answer.dictated, true);
  assert.equal(saved.messages[1].id, answered.id);
  assert.deepEqual(Object.keys(saved.messages[1]).slice(0, 4), ["id", "role", "text", "at"]);
  // update() changes a stored message in place, for answering a question.
  await chats.update(account, chat.id, (c) => ({
    ...c,
    messages: c.messages.map((m) => (m.id === asked.id ? { ...m, question: { ...m.question, answeredBy: answered.id } } : m)),
  }));
  assert.equal((await chats.get(account, chat.id)).messages[0].question.answeredBy, answered.id);
  await assert.rejects(chats.append(account, chat.id, { role: "system", text: "x" }), Invalid);
  await assert.rejects(chats.append(account, chat.id, { role: "user", text: "x".repeat(200001) }), Invalid);
  await assert.rejects(chats.append(account, chat.id, null), Invalid);
});

test("Concurrent appends all land, in one consistent index entry", async () => {
  const { chats, stored } = setup();
  const chat = await chats.create(account, "Busy");
  await Promise.all(
    Array.from({ length: 12 }, (_, i) => chats.append(account, chat.id, { role: i % 2 ? "assistant" : "user", text: "m" + i })),
  );
  const saved = await chats.get(account, chat.id);
  assert.equal(saved.messages.length, 12);
  assert.equal(new Set(saved.messages.map((m) => m.id)).size, 12);
  assert.deepEqual(saved.messages.map((m) => m.text).sort(), Array.from({ length: 12 }, (_, i) => "m" + i).sort());
  const [entry] = stored("index.json").chats;
  assert.equal(entry.messages, 12);
  assert.equal(entry.rev, stored(chat.id + ".json").rev);
});
