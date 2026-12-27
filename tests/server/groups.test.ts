// Groups of the graph through their route and the worker, with a scripted Claude.
import { beforeAll, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { services, useClients } from "../../lib/server/services";
import { worker } from "../../lib/server/worker";
import type { Job } from "../../lib/schema/graph";
import { notesRequest } from "./lambda";

const account = "ef".repeat(32);
const post = async (path: string, input: unknown) => {
  const { statusCode, body } = await notesRequest("/v2/graph" + path, account, input);
  return { status: statusCode, body: JSON.parse(body) };
};
const queue: Job[] = [];
let asked = 0;
/** Everything belongs to every topic, and there is one to find. */
const ai = {
  beta: {
    messages: {
      stream: ({ messages, tools }: any) => ({
        on() {
          return this;
        },
        async finalMessage() {
          asked++;
          const text = messages[0].content.map((b: any) => b.text).join("\n");
          const ids = (prefix: string) => [...text.matchAll(new RegExp(`^(${prefix}\\d+) \\| `, "gm"))].map((m: string[]) => m[1]);
          const name = tools[0].name;
          const input = { topics: name === "submit_topics" ? [{ name: "Numbers", examples: ids("p").slice(0, 3) }] : ids("t").map((topic) => ({ topic, members: ids("p") })) };
          return { stop_reason: "tool_use", usage: { input_tokens: 10, output_tokens: 10 }, content: [{ type: "tool_use", id: "tu", name, input }] };
        },
      }),
    },
  },
} as any;
const work = async () => {
  for (let job; (job = queue.shift()); ) await worker({ account, job });
};
const facts = (from: number, count: number) => ({
  origin: { source: "chat:c_1" },
  propositions: Array.from({ length: count }, (_, i) => ({ id: "p" + i, name: "Fact " + (from + i), statement: `${from + i} is a number.` })),
});

beforeAll(() => {
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai, enqueue: async (_, job) => void queue.push(job) });
});

test("a group is saved, sorted by a job, and gets what is added later", async () => {
  const { graph, startSorting } = services();
  await graph.merge(account, facts(0, 3));
  const group = { id: "g_abcdefghijkl", name: "  Numbers ", color: "#62bbad" };
  for (const input of [{}, { save: {} }, { save: { ...group, id: "x" } }, { save: { ...group, name: " " } }, { save: { ...group, color: "red" } }, { find: true }])
    expect((await post("/groups", input)).status, JSON.stringify(input)).toBe(400);
  const { body } = await post("/groups", { save: group });
  expect(body.groups).toMatchObject([{ id: group.id, name: "Numbers", sorted: false }]);
  expect(body.job).toMatchObject({ kind: "groups", target: "sort", state: "queued" });
  // Opening the graph meanwhile starts nothing more.
  await post("", {});
  expect(queue).toHaveLength(1);
  await work();
  expect(asked).toBe(1);
  expect((await post("", {})).body.groups).toMatchObject([{ sorted: true, members: { length: 3 } }]);
  expect(queue).toHaveLength(0);
  // Whoever adds propositions without a job of its own, opening the graph sorts them.
  await graph.merge(account, facts(3, 4));
  await post("", {});
  await work();
  expect((await post("", {})).body.groups[0].members).toHaveLength(7);
  expect(asked).toBe(2);
  expect(await startSorting(account)).toBeUndefined();
  expect((await post("/groups", { remove: group.id })).body).toEqual({ groups: [], job: null });
});

test("finding is one job at a time, and what went wrong isn't tried again by itself", async () => {
  const { graph } = services();
  const { body } = await post("/groups", { find: true });
  expect((await post("/groups", { find: true })).body.job.id).toBe(body.job.id);
  expect(queue).toHaveLength(1);
  await work();
  // "Numbers" was removed before, so it isn't found again.
  expect((await post("", {})).body.groups).toEqual([]);
  await post("/groups", { save: { id: "g_abcdefghijkm", name: "Counting", color: "#62bbad" } });
  const job = queue.shift()!;
  await graph.jobs.update(account, job.id, { state: "failed", error: "The monthly AI budget is used up." });
  await post("", {});
  expect(queue).toHaveLength(0);
  // Someone asks for it.
  expect((await post("/groups", { sort: true })).body.job.state).toBe("queued");
  await work();
  expect((await post("", {})).body.groups).toMatchObject([{ name: "Counting", sorted: true, members: { length: 7 } }]);
});
