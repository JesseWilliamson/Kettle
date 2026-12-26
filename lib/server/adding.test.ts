// The chat's own way to add a proposition, over the real graph and memory.
import { beforeEach, expect, test } from "vitest";
import { addingFeature } from "./adding";
import { fakeS3, fakeVectors } from "./fakes";
import { createGraph } from "./graph";
import { createMemory } from "./memory";

const account = "ab".repeat(32);
const FLIP = "If two nonzero numbers are equal, their reciprocals are equal.";
const now = () => new Date("2026-12-26T12:00:00.000Z");
const make = () => {
  const s3 = fakeS3() as any;
  const graph = createGraph({ s3, bucket: "kettle-test-only", vectors: fakeVectors() as any, vectorBucket: "kettle-test-vectors" });
  const memory = createMemory({ s3, bucket: "kettle-test-only", now });
  return { graph, memory, tool: addingFeature({ graph, memory, now }).tools![0] };
};
let all: ReturnType<typeof make>;
beforeEach(() => void (all = make()));
const turn = () => {
  const events: any[] = [];
  return { events, ctx: { account, chatId: "c_1", reply: {}, emit: (e: any) => events.push(e) } as any };
};
const add = async (input: Record<string, unknown> = {}, t = turn()) => ({ ...t, out: (await all.tool.run({ why: "asked", name: "Reciprocals", statement: FLIP, ...input }, t.ctx)) as any });
const nodes = async () => Object.values((await all.graph.read(account)).nodes);
const recall = async (id: string) => (await all.memory.recall(account, (await all.graph.read(account)).nodes)).recall[id];

test("an idea they ask to keep goes in at once, low, and the reply says so", async () => {
  const { out, events, ctx } = await add();
  const [node] = await nodes();
  expect(out).toMatchObject({ added: true, id: node.id });
  expect(node.provenance).toEqual([{ source: "chat:c_1", messageId: ctx.reply.id, how: "told", at: now().toISOString() }]);
  const added = { id: node.id, name: "Reciprocals", how: "told" };
  expect(events).toEqual([{ type: "added", added }]);
  expect(ctx.reply.added).toEqual([added]);
  expect(await recall(node.id)).toEqual({ now: 0.3, unshown: "told", answers: 0 });
  // The first right answer hands over to the forgetting curve.
  await all.memory.record(account, [{ node: node.id, review: { chat: "c_2", message: "m_2", at: now().toISOString(), grade: 3 } }]);
  expect(await recall(node.id)).toMatchObject({ now: 0.99, answers: 1 });
  expect((await recall(node.id)).unshown).toBeUndefined();
});

test("a wrong answer after an explanation leaves it a gap, and an explanation after that lifts it", async () => {
  const { out } = await add();
  await all.memory.record(account, [{ node: out.id, review: { chat: "c_2", message: "m_2", at: "2026-12-26T13:00:00.000Z", grade: 1 } }]);
  expect(await recall(out.id)).toMatchObject({ now: 0, unshown: "gap", last: 1 });
  await all.graph.merge(account, { origin: { source: "chat:c_3" }, propositions: [{ id: "p1", name: "R", statement: FLIP, how: "told", at: "2026-12-26T14:00:00.000Z" }] });
  expect(await recall(out.id)).toMatchObject({ now: 0.3, unshown: "told" });
});

test("something similar is compared first, then reused or kept apart", async () => {
  const first = await add();
  const other = "When two nonzero numbers are equal, so are their reciprocals.";
  const asked = await add({ statement: other });
  expect(asked.out).toMatchObject({ added: false, similar: [{ id: first.out.id }] });
  expect(asked.events).toEqual([]);
  const reused = await add({ statement: other, same_as: first.out.id });
  expect(reused.out).toMatchObject({ added: true, id: first.out.id });
  expect(reused.events[0].added).toMatchObject({ had: true, name: "Reciprocals" });
  expect(await nodes()).toHaveLength(1);
  await add({ statement: other, different_from: [first.out.id] });
  expect(await nodes()).toHaveLength(2);
});

test("a gap in something they had shown counts as a wrong answer and keeps its history", async () => {
  await all.graph.merge(account, { origin: { source: "chat:c_0" }, propositions: [{ id: "p1", name: "Reciprocals", statement: FLIP, messageId: "m_0" }] });
  const [{ id }] = await nodes();
  await all.memory.record(account, [{ node: id, review: { chat: "c_0", message: "m_0", at: "2026-12-01T00:00:00.000Z", grade: 3 } }]);
  await add({ why: "missing", same_as: id });
  expect((await all.memory.read(account)).nodes[id].reviews.map((r) => r.grade)).toEqual([3, 1]);
  expect((await recall(id)).unshown).toBeUndefined();
});

test("what they removed stays out unless they ask for it, and gaps read 0 %", async () => {
  const gap = await add({ why: "missing" });
  expect(await recall(gap.out.id)).toMatchObject({ now: 0, unshown: "gap" });
  await all.graph.deleteNode(account, gap.out.id);
  for (const why of ["missing", "followed"]) await expect(add({ why })).rejects.toThrow(/removed this/);
  expect(await nodes()).toEqual([]);
  expect((await add()).out.added).toBe(true);
  expect((await all.graph.read(account)).removed).toEqual([]);
});

test("statements about the chat, unknown ids and more than three in a reply are refused", async () => {
  await expect(add({ statement: "The user understood that reciprocals are equal." })).rejects.toThrow(/State the idea itself/);
  await expect(add({ same_as: "n_000000000000" })).rejects.toThrow(/No proposition/);
  const t = turn();
  for (const statement of ["Water boils at 100 °C at sea level.", "Paris is the capital of France.", "Every prime above 2 is odd."]) expect((await add({ statement }, t)).out.added).toBe(true);
  await expect(add({}, t)).rejects.toThrow(/At most 3/);
});

test("the same idea added twice at once becomes one proposition", async () => {
  const results = await Promise.all([add(), add(), add({ why: "missing" })]);
  expect(new Set(results.map((r) => r.out.id)).size).toBe(1);
  expect(await nodes()).toHaveLength(1);
});
