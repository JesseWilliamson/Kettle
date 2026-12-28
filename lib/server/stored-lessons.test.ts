// A lesson as it was stored before language learning was away for a day (27 to 28
// December 2026): it is read, shown and learnt from as it was then. The document is
// written out here, so that a change to what writes one can't hide that the old ones
// no longer work.
import { expect, test } from "vitest";
import { createChats } from "./chats";
import { createExtraction } from "./extract";
import { fakeS3, fakeVectors } from "./fakes";
import { createGraph } from "./graph";
import { publicChat } from "./public";
import { replay } from "./teacher";
import { createUsage } from "./usage";

const account = "ab".repeat(32);
const id = "c_Lesson000001";
const at = "2026-12-20T10:00:00.000Z";
const say = { id: "q_say000000001", kind: "say", question: "Let your voice fall gently on chào.", phrase: { lang: "vi", text: "xin chào", meaning: "hello" } };
const open = { id: "q_open00000001", kind: "open", question: "What does xin chào mean?", confidence: false };
const reading = {
  prob: 0.561,
  seconds: 1.4,
  words: [
    { text: "xin", prob: 0.912, start: 0.1, end: 0.4, sounds: [{ ipa: "s", prob: 0.93, start: 0.1, end: 0.2 }] },
    { text: "chào", prob: 0.31, start: 0.4, end: 0.9, sounds: [{ ipa: "tɕ", prob: 0.22, start: 0.4, end: 0.5 }] },
  ],
  judge: "pronunciada 1.6.0 · vi",
};
const messages = [
  { id: "m_Lesson000001", role: "user", text: "Teach me to say hello in Vietnamese", at },
  { id: "m_Lesson000002", role: "assistant", text: "“Hello” is [xin chào](say:vi \"hello\").", at, question: say, hidden: { toolUseId: "toolu_1" } },
  { id: "m_Lesson000003", role: "user", text: "Said “xin chào” · 1 of 2 words clear", at, answer: { questionId: say.id, reading, tries: 3 } },
  { id: "m_Lesson000004", role: "assistant", text: "Good, [xin](say:vi) was clear.", at, question: open, hidden: { toolUseId: "toolu_2", answer: "A greeting" } },
  { id: "m_Lesson000005", role: "user", text: "A greeting", at, answer: { questionId: open.id, text: "A greeting" } },
  { id: "m_Lesson000006", role: "assistant", text: "Yes, [xin chào](say:vi \"hello\") greets anyone.", at },
];
const stored = { id, title: "Hello in Vietnamese", createdAt: at, updatedAt: at, messages, rev: 6 };

function setup() {
  const s3 = fakeS3() as any;
  const key = `v2/${account}/chats/${id}.json`;
  s3.upload(key, JSON.stringify(stored));
  return { s3, chats: createChats({ s3, bucket: "test" }), raw: () => JSON.parse(Buffer.from(s3.objects.get(key).body).toString()) };
}

test("it is read whole, and shown with its phrases, card and scores", async () => {
  const { chats } = setup();
  const chat = (await chats.get(account, id))!;
  expect(chat.messages).toEqual(messages);
  const shown = publicChat(chat).messages;
  expect(shown.map((m) => m.text)).toEqual(messages.map((m) => m.text));
  expect(shown[1].question).toEqual(say);
  expect(shown[2].answer).toEqual({ questionId: say.id, reading, tries: 3 });
  expect(JSON.stringify(shown), "only the answer key stays behind").not.toMatch(/hidden|toolu_/);
});

test("the teacher reads it as before, and going on changes nothing that was stored", async () => {
  const { chats, raw } = setup();
  const [, asked, said] = replay((await chats.get(account, id))!.messages) as any[];
  expect(asked.content.at(-1)).toEqual({
    type: "tool_use",
    id: "toolu_1",
    name: "ask_to_say",
    input: { message: messages[1].text, instruction: say.question, phrase: "xin chào", language: "vi", meaning: "hello" },
  });
  expect(said.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "toolu_1", content: expect.stringMatching(/after 3 tries\.\n.*xin 91 %, chào 31 %\.\nWeakest sounds: \[tɕ\] in chào 22 %\./) });
  await chats.append(account, id, { role: "user", text: "Again" });
  expect(raw().messages.slice(0, 6)).toEqual(messages);
});

test("the graph learns from its answers in words, never from how something sounded", async () => {
  const { s3, chats } = setup();
  const sent: any[] = [];
  const none = { stop_reason: "tool_use", usage: {}, content: [{ type: "tool_use", id: "toolu_f", name: "submit_findings", input: { propositions: [], chains: [], lacking: [] } }] };
  const client = { beta: { messages: { stream: (params: any) => (sent.push(params), { on() {}, finalMessage: async () => none }) } } } as any;
  const graph = createGraph({ s3, bucket: "test", vectors: fakeVectors() as any, vectorBucket: "vectors" });
  const extraction = createExtraction({ client, graph, chats, drawings: {} as any, usage: createUsage({ s3, bucket: "test" }), s3, bucket: "test" });
  await extraction.extractChat(account, id);
  const prompt = JSON.stringify(sent[0].messages);
  expect(prompt.match(/<exchange id=/g)).toHaveLength(1);
  expect(prompt).toContain("Good, xin was clear.");
  expect(prompt).toContain("Yes, xin chào greets anyone.");
  expect(prompt).not.toMatch(/say:|voice fall|words clear|0\.31|tries/);
});
