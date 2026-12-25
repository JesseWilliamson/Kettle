// The old server's graph routes. tests/server/graph-routes.test.ts checks the new ones.
import { test } from "vitest";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fakeS3, fakeVectors } from "./fakes.mjs";
import { createGraph, graphRoutes } from "./graph.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const account = sha("graph:one");
const bucket = "kettle-test-only";
const vectorBucket = "kettle-test-vectors";
const at = "2026-12-25T00:00:00.000Z";
const sourceFor = (path, status = "done") => ({
  id: "src_" + sha(path).slice(0, 16),
  name: path.split("/").pop().replace(/\.[^.]+$/, ""),
  path,
  chars: 100,
  importedAt: at,
  status,
});
function setup() {
  return { graph: createGraph({ s3: fakeS3(), bucket, vectors: fakeVectors(), vectorBucket, now: () => new Date(at) }) };
}
const byStatement = (graph, statement) => Object.values(graph.nodes).find((n) => n.statement === statement);

test("Graph routes validate requests and answer only their own paths", async () => {
  const { graph } = setup();
  const route = graphRoutes({ graph });
  const source = sourceFor("Notes/Light.md");
  await graph.upsertSource(account, source);
  await graph.merge(account, {
    origin: { source: "src:" + source.id },
    propositions: [
      { id: "p1", name: "Light", statement: "Light travels at about 300,000 km/s in a vacuum." },
      { id: "p2", name: "Sunlight", statement: "Sunlight takes about eight minutes to reach Earth." },
    ],
    chains: [{ premises: ["p1"], conclusion: "p2" }],
  });
  const { nodes } = await graph.read(account);
  const light = byStatement({ nodes }, "Light travels at about 300,000 km/s in a vacuum.");

  for (const path of ["/v2/graph/import", "/v2/graph/extract", "/v2/chats", "/v2/graph/constructor", "toString", "__proto__"])
    assert.equal(await route(path, account, {}), null, path);
  for (const body of [null, [], "x", 5])
    assert.deepEqual(await route("/v2/graph", account, body), {
      statusCode: 400,
      json: { error: "The request body must be a JSON object." },
    });

  const all = await route("/v2/graph", account, {});
  assert.equal(all.statusCode, 200);
  assert.deepEqual(Object.keys(all.json), ["nodes", "chains", "sources", "jobs"]);
  assert.equal(all.json.nodes.length, 2);

  assert.equal((await route("/v2/graph/node", account, {})).statusCode, 400);
  assert.equal((await route("/v2/graph/node", account, { id: "n_short" })).statusCode, 400);
  assert.deepEqual(await route("/v2/graph/node", account, { id: "n_000000000000" }), {
    statusCode: 404,
    json: { error: "No such proposition." },
  });
  const one = await route("/v2/graph/node", account, { id: light.id });
  assert.equal(one.statusCode, 200);
  assert.deepEqual(one.json.node, light);
  assert.equal(one.json.supports.length, 1);
  assert.deepEqual(one.json.supportedBy, []);

  const searches = [
    {},
    { query: "" },
    { query: "  " },
    { query: 5 },
    { query: "x".repeat(1001) },
    ...[0, 1.5, "3", 101, null].map((limit) => ({ query: "x", limit })),
  ];
  for (const body of searches)
    assert.equal((await route("/v2/graph/search", account, body)).statusCode, 400, JSON.stringify(body).slice(0, 40));
  const search = await route("/v2/graph/search", account, { query: "light vacuum", limit: 1 });
  assert.equal(search.statusCode, 200);
  assert.deepEqual(search.json.nodes.map((n) => n.id), [light.id]);

  for (const body of [{}, { nodeId: light.id, sourceId: source.id }, { nodeId: "x" }, { sourceId: "src_x" }, { nodeId: null }])
    assert.equal((await route("/v2/graph/delete", account, body)).statusCode, 400, JSON.stringify(body));
  assert.equal((await route("/v2/graph/delete", account, { nodeId: "n_000000000000" })).statusCode, 404);
  assert.equal((await route("/v2/graph/delete", account, { sourceId: "src_0000000000000000" })).statusCode, 404);
  assert.deepEqual(await route("/v2/graph/delete", account, { nodeId: light.id }), { statusCode: 200, json: { ok: true } });
  assert.deepEqual((await graph.read(account)).chains, {});
  assert.deepEqual(await route("/v2/graph/delete", account, { sourceId: source.id }), { statusCode: 200, json: { ok: true } });
  assert.deepEqual(await graph.snapshot(account), { nodes: [], chains: [], sources: [], jobs: [] });
});
