// What the graph's API routes accept, on in-memory storage.
import { beforeAll, expect, test, vi } from "vitest";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { services, useClients } from "../../lib/server/services";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const sourceId = "src_0123456789abcdef";
const post = async (path: string, input: unknown) => {
  const { statusCode, body } = await notesRequest("/v2/graph" + path, account, input);
  return { status: statusCode, body: JSON.parse(body) };
};

beforeAll(() => {
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  useClients({ s3: fakeS3() as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: {} as any });
});

test("a page can follow the jobs without loading the graph", async () => {
  const { graph } = services();
  const s3 = services().s3 as unknown as ReturnType<typeof fakeS3>;
  for (const [target, state, error] of [
    ["c_queued", "queued"],
    ["c_running", "running"],
    ["c_done", "done"],
    ["c_partly", "done", "This part couldn't be processed."],
    ["c_failed", "failed"],
  ] as const) {
    const { id } = await graph.jobs.add(account, { kind: "chat", target });
    await graph.jobs.update(account, id, { state, error });
  }
  const seen = async (minutes = 0) => {
    if (minutes) vi.useFakeTimers({ now: Date.now() + minutes * 60_000, toFake: ["Date"] });
    return (await post("/jobs", {})).body.jobs.map((j: { target: string; state: string }) => j.target + " " + j.state);
  };
  const send = vi.spyOn(s3, "send");
  expect(await seen()).toEqual(["c_failed failed", "c_partly done", "c_done done", "c_running running", "c_queued queued"]);
  expect(send, "one small read").toHaveBeenCalledTimes(1);
  send.mockRestore();
  // What was done is news for a while, and what went wrong for a day.
  expect(await seen(11)).toEqual(["c_failed failed", "c_partly done", "c_running running", "c_queued queued"]);
  expect(await seen(25 * 60)).toEqual([]);
  vi.useRealTimers();
  s3.objects.clear();
});

test("graph routes validate what they are sent", async () => {
  const { graph } = services();
  await graph.upsertSource(account, {
    id: sourceId,
    name: "Light",
    path: "Notes/Light.md",
    chars: 100,
    importedAt: "2026-12-25T00:00:00.000Z",
    status: "done",
  });
  await graph.merge(account, {
    origin: { source: "src:" + sourceId },
    propositions: [
      { id: "p1", name: "Light", statement: "Light travels at about 300,000 km/s in a vacuum." },
      { id: "p2", name: "Sunlight", statement: "Sunlight takes about eight minutes to reach Earth." },
    ],
    chains: [{ premises: ["p1"], conclusion: "p2" }],
  });
  const light = Object.values((await graph.read(account)).nodes).find((n) => n.name === "Light")!;

  const all = await post("", {});
  expect(Object.keys(all.body)).toEqual(["nodes", "chains", "sources", "jobs", "notes", "groups", "recall", "checks", "disputes"]);
  expect(all.body.nodes).toHaveLength(2);

  expect((await post("/node", {})).status).toBe(400);
  expect((await post("/node", { id: "n_short" })).status).toBe(400);
  expect(await post("/node", { id: "n_000000000000" })).toEqual({ status: 404, body: { error: "No such proposition." } });
  const one = await post("/node", { id: light.id });
  expect(one.body.node).toEqual(light);
  expect(one.body.supports).toHaveLength(1);
  expect(one.body.supportedBy).toEqual([]);

  for (const query of [undefined, "", "  ", 5, "x".repeat(1001)]) expect((await post("/search", { query })).status).toBe(400);
  for (const limit of [0, 1.5, "3", 101, null]) expect((await post("/search", { query: "x", limit })).status).toBe(400);
  const found = await post("/search", { query: "light vacuum", limit: 1 });
  expect(found.body.nodes.map((n: { id: string }) => n.id)).toEqual([light.id]);

  for (const input of [{}, { nodeId: light.id, sourceId }, { nodeId: "x" }, { sourceId: "src_x" }, { nodeId: null }])
    expect((await post("/delete", input)).status, JSON.stringify(input)).toBe(400);
  expect((await post("/delete", { nodeId: "n_000000000000" })).status).toBe(404);
  expect((await post("/delete", { sourceId: "src_0000000000000000" })).status).toBe(404);
  expect(await post("/delete", { nodeId: light.id })).toEqual({ status: 200, body: { ok: true } });
  expect((await graph.read(account)).chains).toEqual({});
  expect((await post("/delete", { sourceId })).status).toBe(200);
  expect(await graph.snapshot(account)).toEqual({ nodes: [], chains: [], sources: [], jobs: [] });
});
