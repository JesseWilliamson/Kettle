import { expect, test } from "vitest";
import { createChats, type StoredMessage } from "./chats";
import { fakeS3 } from "./fakes";
import { withoutPhrases } from "./old-phrases";

const at = "2026-12-20T10:00:00.000Z";
const taught = { id: "m_Taught000001", role: "assistant", text: 'Say [xin chào](say:vi "hello") and [bạn](say:vi).', at } as StoredMessage;
const asked = {
  id: "m_Asked0000001",
  role: "assistant",
  text: "Now you.",
  at,
  question: { id: "q_1", kind: "say", question: "Let your voice fall.", phrase: { lang: "vi", text: "xin chào", meaning: "hello" } },
  hidden: { toolUseId: "toolu_1" },
} as unknown as StoredMessage;
const said = { id: "m_Said00000001", role: "user", text: "Said “xin chào” · 2 of 2 words clear", at, answer: { questionId: "q_1", reading: { prob: 0.9 }, tries: 2 } } as unknown as StoredMessage;

test("a lesson from before reads as ordinary text", () => {
  expect(withoutPhrases([taught, asked, said])).toEqual([
    { ...taught, text: "Say xin chào and bạn." },
    { id: asked.id, role: "assistant", at, text: "Now you.\n\nLet your voice fall.\n\n**xin chào** (hello)" },
    { id: said.id, role: "user", at, text: said.text },
  ]);
});

test("other messages, links and questions are left as they are", () => {
  const other = { ...taught, text: "See [this](https://example.com) and f[x](y).", question: { id: "q_2", kind: "open", question: "Why?", confidence: false } } as StoredMessage;
  expect(withoutPhrases([other])[0]).toBe(other);
});

test("going on with such a chat keeps what was stored", async () => {
  const s3 = fakeS3();
  const account = "ab".repeat(32);
  const chats = createChats({ s3: s3 as any, bucket: "test" });
  const { id } = await chats.create(account, "teach me vietnamese");
  for (const message of [taught, asked, said]) await chats.append(account, id, message);
  await chats.append(account, id, { role: "assistant", text: "Clear!" });
  const key = [...s3.objects.keys()].find((k) => k.endsWith(id + ".json"))!;
  const { body } = s3.objects.get(key) as any;
  const stored = JSON.parse(Buffer.from(body).toString());
  expect(stored.messages[0].text).toBe(taught.text);
  expect(stored.messages[1].question).toEqual(asked.question);
  expect(stored.messages[2].answer).toEqual(said.answer);
  expect((await chats.get(account, id))!.messages.map((m) => m.question)).toEqual([undefined, undefined, undefined, undefined]);
});
