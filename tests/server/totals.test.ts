// What someone ever sent and answered (lib/server/chats.ts).
import { expect, test } from "vitest";
import { createChats } from "../../lib/server/chats";
import { fakeS3 } from "../../lib/server/fakes";

const account = "ab".repeat(32);
const setup = () => {
  const s3 = fakeS3() as any;
  return { s3, chats: createChats({ s3, bucket: "b" }) };
};
const say = { role: "user", text: "Hello" } as const;
const reply = { role: "assistant", text: "Hi" } as const;
const answer = { role: "user", text: "B", answer: { questionId: "q_1", choice: 1 } } as const;

test("messages and answers are counted, and stay so when their chat is deleted", async () => {
  const { chats } = setup();
  expect(await chats.totals(account)).toEqual({ sent: 0, answered: 0 });
  const a = await chats.create(account, "A");
  const b = await chats.create(account, "B");
  for (const m of [say, reply, answer, reply]) await chats.append(account, a.id, m);
  await chats.append(account, b.id, { role: "user", text: "", opens: true });
  await chats.append(account, b.id, say);
  expect(await chats.totals(account), "opening a review is nothing they sent").toEqual({ sent: 3, answered: 1 });
  await chats.remove(account, a.id);
  await chats.remove(account, a.id);
  expect(await chats.totals(account)).toEqual({ sent: 3, answered: 1 });
  await chats.append(account, b.id, answer);
  expect(await chats.totals(account)).toEqual({ sent: 4, answered: 2 });
  expect((await chats.list(account))[0], "the list is as it was").not.toHaveProperty("sent");
});

test("chats from before are counted once and then remembered", async () => {
  const { s3, chats } = setup();
  const a = await chats.create(account, "A");
  for (const m of [say, answer]) await chats.append(account, a.id, m);
  const key = [...s3.objects.keys()].find((k: string) => k.endsWith("chats/index.json"))!;
  const read = () => JSON.parse(String(s3.objects.get(key).body ?? s3.objects.get(key)));
  const old = read();
  for (const c of old.chats) (delete c.sent, delete c.answered);
  const held = s3.objects.get(key);
  s3.objects.set(key, held?.body !== undefined ? { ...held, body: JSON.stringify(old) } : JSON.stringify(old));
  expect(await chats.totals(account)).toEqual({ sent: 2, answered: 1 });
  expect(read().chats[0]).toMatchObject({ sent: 2, answered: 1 });
});
