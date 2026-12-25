// Knowledge graph core against in-memory S3 and S3 Vectors fakes.
// No AWS credentials or network access needed.
import { test, vi } from "vitest";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fakeS3, fakeVectors } from "./fakes.mjs";
import { createGraph, graphRoutes, mergeInto, newId } from "./graph.mjs";
import { Invalid } from "./store.mjs";

const sha = (value) => createHash("sha256").update(value).digest("hex");
const account = sha("graph:one");
const bucket = "kettle-test-only";
const vectorBucket = "kettle-test-vectors";
const at = "2026-12-25T00:00:00.000Z";
const graphKey = "v2/" + account + "/graph/graph.json";
const empty = () => ({ version: 1, nodes: {}, chains: {}, sources: {} });
// Deterministic ids for the pure merge: n_000000000001, arg_000000000002, …
function counter() {
  let n = 0;
  return (prefix) => prefix + String(++n).padStart(12, "0");
}
const sourceFor = (path, status = "done") => ({
  id: "src_" + sha(path).slice(0, 16),
  name: path.split("/").pop().replace(/\.[^.]+$/, ""),
  path,
  chars: 100,
  importedAt: at,
  status,
});
function setup(clients = {}) {
  const s3 = clients.s3 ?? fakeS3();
  const vectors = clients.vectors ?? fakeVectors();
  const graph = createGraph({ s3, bucket, vectors, vectorBucket, now: () => new Date(at) });
  return { s3, vectors, graph };
}
const offline = { send: async () => Promise.reject(Object.assign(Error("offline"), { name: "ServiceUnavailable" })) };
const byStatement = (graph, statement) => Object.values(graph.nodes).find((n) => n.statement === statement);

test("Merging creates propositions and chains with fresh ids, provenance and clean aliases", () => {
  const graph = empty();
  const out = mergeInto(
    graph,
    {
      origin: { source: "chat:c_one" },
      propositions: [
        {
          id: "p1",
          name: "Infinite primes",
          statement: "There are infinitely many prime numbers.",
          aliases: ["Primes never run out", "primes NEVER run out", "there are infinitely many prime numbers", ""],
          messageId: "m_1",
        },
        {
          id: "p2",
          name: "Euclid's step",
          statement: "The product of finitely many primes, plus one, has a prime factor not among them.",
        },
      ],
      chains: [{ premises: ["p2"], conclusion: "p1" }],
    },
    { now: at, id: counter() },
  );
  assert.deepEqual(graph, empty(), "the input graph is never changed");
  assert.deepEqual(out.stats, { propositions: 2, chains: 1, linked: 0 });
  assert.deepEqual(out.ids, { p1: "n_000000000001", p2: "n_000000000002" });
  assert.deepEqual(out.graph.nodes.n_000000000001, {
    id: "n_000000000001",
    name: "Infinite primes",
    statement: "There are infinitely many prime numbers.",
    aliases: ["Primes never run out"],
    createdAt: at,
    provenance: [{ source: "chat:c_one", messageId: "m_1" }],
  });
  assert.deepEqual(out.graph.nodes.n_000000000002.provenance, [{ source: "chat:c_one" }]);
  assert.deepEqual(Object.values(out.graph.chains), [
    {
      id: "arg_000000000003",
      premises: ["n_000000000002"],
      conclusion: "n_000000000001",
      createdAt: at,
      provenance: [{ source: "chat:c_one" }],
    },
  ]);
  const ids = new Set(Array.from({ length: 2000 }, () => newId("n_")));
  assert.equal(ids.size, 2000);
  for (const id of ids) assert.match(id, /^n_[0-9A-Za-z]{12}$/);
  assert.match(newId("arg_"), /^arg_[0-9A-Za-z]{12}$/);
});

test("Linked propositions add their wording and provenance but keep the node's name and statement", () => {
  const id = counter();
  const first = mergeInto(
    empty(),
    {
      origin: { source: "src:src_00000000000000aa" },
      propositions: [
        {
          id: "p1",
          name: "Water boils",
          statement: "Water boils at 100 °C at sea level.",
          aliases: ["Water boils at 100 degrees"],
        },
      ],
    },
    { now: at, id },
  );
  const target = first.ids.p1;
  const input = {
    origin: { source: "chat:c_two" },
    propositions: [
      {
        id: "p1",
        name: "Boiling point",
        statement: "At sea level, water boils at 100 degrees Celsius.",
        aliases: ["WATER BOILS AT 100 DEGREES", "water boils at 100 °c at sea level", "Boiling happens at 100 °C"],
        messageId: "m_9",
      },
      { id: "p2", name: "Again", statement: "Pure water boils at 100 °C under one atmosphere.", messageId: "m_9" },
    ],
    links: [
      { id: "p1", linkTo: target },
      { id: "p2", linkTo: target },
    ],
  };
  const second = mergeInto(first.graph, input, { now: "2026-12-26T00:00:00.000Z", id });
  assert.deepEqual(second.stats, { propositions: 0, chains: 0, linked: 2 });
  assert.deepEqual(second.ids, { p1: target, p2: target });
  assert.deepEqual(second.graph.nodes[target], {
    id: target,
    name: "Water boils",
    statement: "Water boils at 100 °C at sea level.",
    aliases: [
      "Water boils at 100 degrees",
      "At sea level, water boils at 100 degrees Celsius.",
      "Boiling happens at 100 °C",
      "Pure water boils at 100 °C under one atmosphere.",
    ],
    createdAt: at,
    provenance: [{ source: "src:src_00000000000000aa" }, { source: "chat:c_two", messageId: "m_9" }],
  });
  // Re-applying the same verdicts changes nothing: provenance and aliases are sets.
  assert.deepEqual(mergeInto(second.graph, input, { now: at, id }).graph, second.graph);
  // The first verdict naming an existing node wins.
  const other = mergeInto(
    second.graph,
    { origin: { source: "chat:c_two" }, propositions: [{ id: "q", name: "Other", statement: "A different claim." }] },
    { now: at, id },
  );
  const verdict = mergeInto(
    other.graph,
    {
      origin: { source: "chat:c_two" },
      propositions: [{ id: "p", name: "Ambiguous", statement: "Could be either." }],
      links: [
        { id: "p", linkTo: "n_000000000000" },
        { id: "p", linkTo: other.ids.q },
        { id: "p", linkTo: target },
      ],
    },
    { now: at, id },
  );
  assert.equal(verdict.ids.p, other.ids.q);
  // Aliases stop at 20, keeping the oldest.
  const many = mergeInto(
    second.graph,
    {
      origin: { source: "chat:c_three" },
      propositions: [
        { id: "p1", name: "x", statement: "Another wording.", aliases: Array.from({ length: 30 }, (_, i) => "Wording " + i) },
      ],
      links: [{ id: "p1", linkTo: target }],
    },
    { now: at, id },
  );
  const aliases = many.graph.nodes[target].aliases;
  assert.equal(aliases.length, 20);
  assert.deepEqual(aliases.slice(0, 5), [...second.graph.nodes[target].aliases, "Another wording."]);
});

test("Identical statements join one node even without the auditor's verdict", () => {
  const id = counter();
  const first = mergeInto(
    empty(),
    {
      origin: { source: "chat:c_one" },
      propositions: [
        { id: "p1", name: "Speed of light", statement: "Light travels at about 300,000 km/s in a vacuum." },
        {
          id: "p2",
          name: "Light speed",
          statement: "light travels at about 300,000 km/s  in a vacuum",
          aliases: ["c is roughly 3e8 m/s"],
        },
      ],
    },
    { now: at, id },
  );
  assert.deepEqual(first.stats, { propositions: 1, chains: 0, linked: 1 });
  const node = Object.values(first.graph.nodes)[0];
  assert.deepEqual(node.aliases, ["c is roughly 3e8 m/s"]);

  const second = mergeInto(
    first.graph,
    {
      origin: { source: "chat:c_two" },
      propositions: [
        { id: "p1", name: "Again", statement: "LIGHT TRAVELS AT ABOUT 300,000 KM/S IN A VACUUM." },
        { id: "p2", name: "Linked", statement: "Nothing outruns light in a vacuum." },
        { id: "p3", name: "Twin of p2", statement: "Nothing outruns light in a vacuum" },
      ],
      links: [{ id: "p2", linkTo: node.id }],
    },
    { now: at, id },
  );
  assert.deepEqual(second.stats, { propositions: 0, chains: 0, linked: 3 });
  assert.deepEqual(second.ids, { p1: node.id, p2: node.id, p3: node.id });
  assert.deepEqual(second.graph.nodes[node.id].aliases, ["c is roughly 3e8 m/s", "Nothing outruns light in a vacuum."]);
});

test("Malformed findings from the model are dropped or trimmed, never trusted", () => {
  const id = counter();
  const base = mergeInto(
    empty(),
    { origin: { source: "chat:c_base" }, propositions: [{ id: "p1", name: "Base", statement: "An existing node." }] },
    { now: at, id },
  );
  const existing = base.ids.p1;
  const out = mergeInto(
    base.graph,
    {
      origin: { source: "chat:c_messy" },
      propositions: [
        null,
        "a string",
        { id: "p0", name: "", statement: "No name." },
        { id: "p00", name: "No statement", statement: "   " },
        { id: "p000", name: "Wrong type", statement: ["not", "text"] },
        { name: "No id", statement: "Missing its id." },
        {
          id: "p1",
          name: "N".repeat(200),
          statement: "S".repeat(5000),
          aliases: Array.from({ length: 30 }, (_, i) => i + "x".repeat(400)),
          messageId: 42,
        },
        { id: "p1", name: "Duplicate id", statement: "Shadowed by the first p1." },
        { id: 7, name: " Numeric\tid ", statement: "Numbers\twork as\u0007 ids.\n\nTwo lines.", aliases: [5, null, { a: 1 }] },
        { id: "__proto__", name: "Odd id", statement: "Odd local ids are only strings." },
        { id: "p2", name: "Emoji", statement: "x" + "😀".repeat(600) },
      ],
      links: [
        null,
        { id: "p1", linkTo: "n_doesnotexist" },
        { id: "p9", linkTo: existing },
        { id: "7", linkTo: "__proto__" },
        { id: "__proto__" },
      ],
      chains: [
        null,
        { premises: ["p1"], conclusion: "p9" },
        { premises: ["p1", "nope"], conclusion: "7" },
        { premises: [], conclusion: "7" },
        { premises: ["7", "p1"], conclusion: "7" },
        { premises: "p1", conclusion: "7" },
        { premises: ["p0"], conclusion: "7" },
        { premises: ["p1", "p1", "__proto__"], conclusion: 7 },
      ],
    },
    { now: at, id },
  );
  assert.deepEqual(out.stats, { propositions: 4, chains: 1, linked: 0 });
  const nodes = Object.values(out.graph.nodes).filter((n) => n.id !== existing);
  const long = nodes.find((n) => n.statement.startsWith("SSS"));
  assert.equal(long.name.length, 80);
  assert.equal(long.statement.length, 1000);
  assert.equal(long.aliases.length, 20);
  assert.ok(long.aliases.every((a) => a.length === 300));
  assert.deepEqual(long.provenance, [{ source: "chat:c_messy" }], "a non-string messageId is ignored");
  const numeric = nodes.find((n) => n.name === "Numeric id");
  assert.equal(numeric.statement, "Numbers work as ids. Two lines.");
  assert.deepEqual(numeric.aliases, []);
  const emoji = nodes.find((n) => n.name === "Emoji");
  assert.ok(emoji.statement.length <= 1000);
  assert.ok(!/[\ud800-\udbff]$/.test(emoji.statement), "no half surrogate pair at the cut");
  assert.ok(!nodes.some((n) => /Shadowed|Missing its id|No name/.test(n.statement)));
  const [chain] = Object.values(out.graph.chains);
  const odd = nodes.find((n) => n.name === "Odd id").id;
  assert.deepEqual(chain.premises, [long.id, odd].sort());
  assert.equal(chain.conclusion, numeric.id);

  for (const input of [null, "x", {}, { origin: {} }, { origin: { source: "web:x" } }, { origin: { source: "chat:" } }])
    assert.throws(() => mergeInto(empty(), input, { now: at }), Invalid);
  const nothing = mergeInto(
    base.graph,
    { origin: { source: "chat:c_x" }, propositions: "nope", chains: {}, links: 5 },
    { now: at },
  );
  assert.deepEqual(nothing.stats, { propositions: 0, chains: 0, linked: 0 });
  assert.deepEqual(nothing.graph, base.graph);
});

test("Chains are deduplicated and only the smallest arguments for a conclusion are kept", () => {
  const id = counter();
  const s1 = { source: "src:src_0000000000000001" };
  const s2 = { source: "chat:c_two" };
  const propositions = ["a", "b", "c", "d"].map((x) => ({ id: "p" + x, name: x, statement: "Statement " + x + "." }));
  const first = mergeInto(
    empty(),
    {
      origin: s1,
      propositions,
      chains: [
        { premises: ["pa", "pb"], conclusion: "pc" },
        { premises: ["pb", "pa"], conclusion: "pc" },
        { premises: ["pd"], conclusion: "pc" },
        { premises: ["pa", "pb", "pd"], conclusion: "pc" },
        { premises: ["pc"], conclusion: "pa" },
      ],
    },
    { now: at, id },
  );
  const { pa: a, pb: b, pc: c, pd: d } = first.ids;
  const shape = (graph) =>
    Object.values(graph.chains)
      .map((x) => x.premises.join("+") + ">" + x.conclusion + " " + x.provenance.map((p) => p.source).join(","))
      .sort();
  assert.equal(first.stats.chains, 3);
  assert.deepEqual(shape(first.graph), [
    [a, b].sort().join("+") + ">" + c + " " + s1.source,
    c + ">" + a + " " + s1.source,
    d + ">" + c + " " + s1.source,
  ].sort());

  // A smaller argument replaces the larger one and inherits its provenance.
  const second = mergeInto(
    first.graph,
    {
      origin: s2,
      propositions,
      links: ["a", "b", "c", "d"].map((x) => ({ id: "p" + x, linkTo: first.ids["p" + x] })),
      chains: [
        { premises: ["pa"], conclusion: "pc" },
        { premises: ["pd", "pa"], conclusion: "pc" },
        { premises: ["pd"], conclusion: "pc" },
      ],
    },
    { now: at, id },
  );
  assert.deepEqual(second.stats, { propositions: 0, chains: 1, linked: 4 });
  assert.deepEqual(shape(second.graph), [
    a + ">" + c + " " + s2.source + "," + s1.source,
    c + ">" + a + " " + s1.source,
    d + ">" + c + " " + s1.source + "," + s2.source,
  ].sort());

  // A chain has at most 20 premises.
  const wide = Array.from({ length: 22 }, (_, i) => ({ id: "w" + i, name: "w" + i, statement: "Wide premise " + i + "." }));
  const capped = mergeInto(
    empty(),
    {
      origin: s1,
      propositions: wide,
      chains: [
        { premises: wide.slice(1, 22).map((p) => p.id), conclusion: "w0" },
        { premises: wide.slice(1, 21).map((p) => p.id), conclusion: "w21" },
      ],
    },
    { now: at, id },
  );
  assert.equal(capped.stats.chains, 1);
  const [kept] = Object.values(capped.graph.chains);
  assert.equal(kept.conclusion, capped.ids.w21);
  assert.equal(kept.premises.length, 20);
});

test("The graph is one versioned document, read back as records, snapshots and neighbourhoods", async () => {
  const { s3, vectors, graph } = setup();
  assert.deepEqual(await graph.snapshot(account), { nodes: [], chains: [], sources: [], jobs: [] });
  const stats = await graph.merge(account, {
    origin: { source: "chat:c_one" },
    propositions: [
      { id: "p1", name: "Premise one", statement: "All squares are rectangles." },
      { id: "p2", name: "Premise two", statement: "This shape is a square." },
      { id: "p3", name: "Conclusion", statement: "This shape is a rectangle." },
    ],
    chains: [{ premises: ["p1", "p2"], conclusion: "p3" }],
  });
  assert.deepEqual(stats, { propositions: 3, chains: 1, linked: 0 });
  const stored = JSON.parse(s3.objects.get(graphKey).body.toString());
  assert.equal(stored.version, 1);
  assert.equal(Object.keys(stored.nodes).length, 3);

  const { nodes, chains, sources, etag } = await graph.read(account);
  assert.equal(etag, s3.objects.get(graphKey).etag);
  assert.deepEqual(sources, {});
  const conclusion = Object.values(nodes).find((n) => n.name === "Conclusion");
  const premise = Object.values(nodes).find((n) => n.name === "Premise one");
  const [chain] = Object.values(chains);
  assert.deepEqual(await graph.node(account, conclusion.id), { node: conclusion, supports: [], supportedBy: [chain] });
  assert.deepEqual(await graph.node(account, premise.id), { node: premise, supports: [chain], supportedBy: [] });
  assert.equal(await graph.node(account, "n_000000000000"), null);
  assert.equal(await graph.node(account, "not an id"), null);

  const snapshot = await graph.snapshot(account);
  assert.deepEqual(snapshot.nodes, Object.values(nodes));
  assert.deepEqual(snapshot.chains, [chain]);

  // Every proposition is indexed for search under name and statement.
  const index = vectors.indexes.get(graph.indexName(account));
  assert.equal(graph.indexName(account), "p-" + account.slice(0, 60));
  assert.deepEqual([...index.vectors.keys()].sort(), Object.keys(nodes).sort());
  assert.equal(index.vectors.get(premise.id).metadata.text, "Premise one\nAll squares are rectangles.");

  // Nothing new to record means nothing is written.
  await graph.merge(account, {
    origin: { source: "chat:c_one" },
    propositions: [{ id: "p1", name: "Again", statement: "All squares are rectangles." }],
  });
  assert.equal(s3.objects.get(graphKey).etag, etag);
  await assert.rejects(graph.read("not-an-account"), /Invalid account/);
});

test("A merge that loses a write race re-applies itself to the newer graph", async () => {
  const s3 = fakeS3();
  const other = setup({ s3 }).graph;
  await other.merge(account, {
    origin: { source: "chat:c_base" },
    propositions: [{ id: "p1", name: "Target", statement: "The auditor links to this." }],
  });
  const target = Object.values((await other.read(account)).nodes)[0].id;

  let race = null;
  const racing = {
    async send(cmd) {
      if (race && cmd.constructor.name === "PutObjectCommand" && cmd.input.Key === graphKey) {
        const run = race;
        race = null;
        await run();
      }
      return s3.send(cmd);
    },
  };
  const { graph } = setup({ s3: racing });
  race = () =>
    other.merge(account, {
      origin: { source: "chat:c_other" },
      propositions: [{ id: "q1", name: "Concurrent", statement: "Written while the first merge was in flight." }],
    });
  const stats = await graph.merge(account, {
    origin: { source: "chat:c_one" },
    propositions: [
      { id: "p1", name: "Mine", statement: "Written by the losing merge." },
      { id: "p2", name: "Linked", statement: "Same as the target." },
    ],
    links: [{ id: "p2", linkTo: target }],
  });
  assert.deepEqual(stats, { propositions: 1, chains: 0, linked: 1 });
  const after = await graph.read(account);
  assert.ok(byStatement(after, "Written while the first merge was in flight."));
  assert.ok(byStatement(after, "Written by the losing merge."));
  assert.deepEqual(after.nodes[target].provenance, [{ source: "chat:c_base" }, { source: "chat:c_one" }]);

  // When the race deletes the link target, the re-applied merge creates the proposition instead.
  race = () => other.deleteNode(account, target);
  const again = await graph.merge(account, {
    origin: { source: "chat:c_two" },
    propositions: [{ id: "p1", name: "Orphan", statement: "Its verdict pointed at a deleted node." }],
    links: [{ id: "p1", linkTo: target }],
  });
  assert.deepEqual(again, { propositions: 1, chains: 0, linked: 0 });
  const final = await graph.read(account);
  assert.ok(!final.nodes[target]);
  assert.ok(byStatement(final, "Its verdict pointed at a deleted node."));
});

test("Writes give up with a clear error when the graph never stops changing", async () => {
  const s3 = fakeS3();
  const contended = {
    async send(cmd) {
      if (cmd.constructor.name === "PutObjectCommand")
        throw Object.assign(Error("PreconditionFailed"), { $metadata: { httpStatusCode: 412 } });
      return s3.send(cmd);
    },
  };
  const { graph } = setup({ s3: contended });
  await assert.rejects(
    graph.merge(account, { origin: { source: "chat:c_one" }, propositions: [{ id: "p1", name: "x", statement: "y" }] }),
    /The graph is busy/,
  );
});

test("Deleting a source removes what only it supports and keeps what other places support", async () => {
  const { s3, vectors, graph } = setup();
  const one = sourceFor("Maths/Primes.md");
  const two = sourceFor("Maths/Proofs.md");
  for (const source of [one, two]) {
    await graph.upsertSource(account, source);
    await graph.putSourceText(account, source.id, "# " + source.name);
  }
  await graph.merge(account, {
    origin: { source: "src:" + one.id },
    propositions: [
      { id: "a", name: "Shared", statement: "Both sources state this." },
      { id: "b", name: "Only one", statement: "Only the first source states this." },
      { id: "c", name: "Conclusion", statement: "Both sources conclude this." },
    ],
    chains: [
      { premises: ["b"], conclusion: "c" },
      { premises: ["a"], conclusion: "c" },
      { premises: ["c"], conclusion: "a" },
    ],
  });
  const first = await graph.read(account);
  const a = byStatement(first, "Both sources state this.").id;
  const b = byStatement(first, "Only the first source states this.").id;
  const c = byStatement(first, "Both sources conclude this.").id;
  await graph.merge(account, {
    origin: { source: "src:" + two.id },
    propositions: [
      { id: "x", name: "Shared", statement: "Both sources say this." },
      { id: "y", name: "Conclusion", statement: "Both conclude it." },
      { id: "z", name: "Second only", statement: "Only the second source states this." },
    ],
    links: [
      { id: "x", linkTo: a },
      { id: "y", linkTo: c },
    ],
    chains: [
      { premises: ["x"], conclusion: "y" },
      { premises: ["z"], conclusion: "x" },
    ],
  });

  assert.deepEqual(await graph.deleteSource(account, one.id), { nodes: 1, chains: 2 });
  const after = await graph.read(account);
  assert.deepEqual(Object.keys(after.sources), [two.id]);
  assert.ok(!after.nodes[b]);
  assert.deepEqual(after.nodes[a].provenance, [{ source: "src:" + two.id }]);
  assert.deepEqual(after.nodes[c].provenance, [{ source: "src:" + two.id }]);
  const d = byStatement(after, "Only the second source states this.").id;
  assert.deepEqual(
    Object.values(after.chains).map((x) => [x.premises, x.conclusion, x.provenance]),
    [
      [[a], c, [{ source: "src:" + two.id }]],
      [[d], a, [{ source: "src:" + two.id }]],
    ],
  );
  assert.equal(await graph.sourceText(account, one.id), null);
  assert.equal(await graph.sourceText(account, two.id), "# Proofs");
  assert.ok(!vectors.indexes.get(graph.indexName(account)).vectors.has(b));
  assert.ok(vectors.indexes.get(graph.indexName(account)).vectors.has(a));

  assert.equal(await graph.deleteSource(account, one.id), null);
  await assert.rejects(graph.deleteSource(account, "../../etc"), Invalid);
  assert.ok(!s3.objects.has("v2/" + account + "/sources/" + one.id + ".md"));
});

test("Deleting a proposition removes every chain that uses it", async () => {
  const { vectors, graph } = setup();
  await graph.merge(account, {
    origin: { source: "chat:c_one" },
    propositions: ["a", "b", "c", "d"].map((x) => ({ id: x, name: x, statement: "Node " + x + "." })),
    chains: [
      { premises: ["a", "b"], conclusion: "c" },
      { premises: ["c"], conclusion: "d" },
      { premises: ["b"], conclusion: "d" },
    ],
  });
  const before = await graph.read(account);
  const id = (x) => byStatement(before, "Node " + x + ".").id;
  assert.deepEqual(await graph.deleteNode(account, id("c")), { nodes: 1, chains: 2 });
  const after = await graph.read(account);
  assert.deepEqual(Object.keys(after.nodes).sort(), [id("a"), id("b"), id("d")].sort());
  assert.deepEqual(
    Object.values(after.chains).map((x) => [x.premises, x.conclusion]),
    [[[id("b")], id("d")]],
  );
  assert.ok(!vectors.indexes.get(graph.indexName(account)).vectors.has(id("c")));
  assert.equal(await graph.deleteNode(account, id("c")), null);
  assert.equal(await graph.deleteNode(account, "junk"), null);
});

test("Inconsistent documents heal on deletion; damaged or newer ones are never overwritten", async () => {
  const { s3, graph } = setup();
  const one = "src_0000000000000001";
  const node = (id, source) => ({
    id,
    name: id,
    statement: "Statement " + id + ".",
    aliases: [],
    createdAt: at,
    provenance: [{ source }],
  });
  s3.upload(
    graphKey,
    JSON.stringify({
      version: 1,
      nodes: { n_00000000000a: node("n_00000000000a", "src:" + one), n_00000000000b: node("n_00000000000b", "chat:c_x") },
      chains: {
        arg_000000000001: {
          id: "arg_000000000001",
          premises: ["n_00000000000a"],
          conclusion: "n_00000000000b",
          createdAt: at,
          provenance: [{ source: "chat:c_x" }],
        },
      },
      sources: {},
    }),
  );
  // The chain still lists another place, but it cannot stand without its premise.
  assert.deepEqual(await graph.deleteSource(account, one), { nodes: 1, chains: 1 });
  const after = await graph.read(account);
  assert.deepEqual(Object.keys(after.nodes), ["n_00000000000b"]);
  assert.deepEqual(after.chains, {});

  const findings = { origin: { source: "chat:c_one" }, propositions: [{ id: "p1", name: "x", statement: "y" }] };
  s3.upload(graphKey, "{not json");
  await assert.rejects(graph.read(account), /Damaged graph document/);
  await assert.rejects(graph.merge(account, findings), /Damaged graph document/);
  s3.upload(graphKey, JSON.stringify({ version: 2, nodes: {} }));
  await assert.rejects(graph.merge(account, findings), /Unsupported graph document/);
  assert.equal(s3.objects.get(graphKey).body.toString(), JSON.stringify({ version: 2, nodes: {} }));
});

const library = [
  { id: "p1", name: "Infinite primes", statement: "There are infinitely many prime numbers." },
  {
    id: "p2",
    name: "Prime definition",
    statement: "A prime has exactly two divisors: one and itself, and numbers like it are rare.",
  },
  {
    id: "p3",
    name: "Boiling water",
    statement: "Water boils at 100 °C at sea level.",
    aliases: ["Water's boiling point is 100 degrees"],
  },
  { id: "p4", name: "Even numbers", statement: "Every even number greater than two is the sum of two primes, conjecturally." },
  { id: "p5", name: "Numbers and primes", statement: "Arithmetic studies how numbers factor into primes." },
];

test("Search fuses vector and text matches without duplicates", async () => {
  const real = fakeVectors();
  let scripted = null;
  const vectors = {
    indexes: real.indexes,
    async send(cmd) {
      if (scripted && cmd.constructor.name === "QueryVectorsCommand") return { vectors: scripted.map((key) => ({ key })) };
      return real.send(cmd);
    },
  };
  const { graph } = setup({ vectors });
  assert.deepEqual(await graph.find(account, "anything"), []);
  assert.equal(real.indexes.size, 0, "searching an empty graph creates no index");
  await graph.merge(account, { origin: { source: "chat:c_one" }, propositions: library });
  const all = await graph.read(account);
  const water = byStatement(all, "Water boils at 100 °C at sea level.");
  const primes = byStatement(all, "There are infinitely many prime numbers.");
  const definition = byStatement(all, library[1].statement);

  // Vector-only matches count, and keys of deleted nodes are ignored.
  scripted = ["n_deleted00000", water.id];
  assert.deepEqual(await graph.find(account, "kettle steam"), [water]);
  // Whole-phrase text matches lead even when vectors favour another node;
  // a node found both ways appears once.
  scripted = [definition.id, water.id];
  const found = await graph.find(account, "prime numbers");
  assert.deepEqual(found[0], primes);
  assert.equal(found[1].id, definition.id);
  assert.equal(new Set(found.map((n) => n.id)).size, found.length);
  assert.ok(found.some((n) => n.id === water.id));
  assert.equal((await graph.find(account, "prime numbers", 1)).length, 1);
  assert.deepEqual(await graph.find(account, "   "), []);
  assert.deepEqual(await graph.find(account, 42), []);

  // The real fake index answers too.
  scripted = null;
  const near = await graph.find(account, "boiling point of water");
  assert.equal(near[0].id, water.id);
});

test("Without vectors the graph keeps working on text search alone", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const { graph } = setup({ vectors: offline });
  assert.deepEqual(await graph.merge(account, { origin: { source: "chat:c_one" }, propositions: library }), {
    propositions: 5,
    chains: 0,
    linked: 0,
  });
  assert.ok(warn.mock.calls.length > 0);
  warn.mockRestore();
  const all = await graph.read(account);
  const name = (n) => n.name;
  assert.equal((await graph.find(account, "infinitely many primes"))[0].name, "Infinite primes");
  assert.deepEqual((await graph.find(account, "boil")).map(name), ["Boiling water"]);
  assert.deepEqual((await graph.find(account, "boiling point")).map(name), ["Boiling water"], "aliases match");
  assert.deepEqual((await graph.find(account, "divis")).map(name), ["Prime definition"], "prefixes match");
  // The words in order beat a higher score for the same words in the name.
  const primes = (await graph.find(account, "prime numbers")).map(name);
  assert.deepEqual(primes.slice(0, 2), ["Infinite primes", "Numbers and primes"]);
  assert.deepEqual(await graph.find(account, "zebra quantum"), []);
  assert.deepEqual(await graph.find(account, "the of and"), []);
  const id = byStatement(all, "Water boils at 100 °C at sea level.").id;
  assert.deepEqual(await graph.deleteNode(account, id), { nodes: 1, chains: 0 });
  // A graph built without a vector client searches text only.
  const bare = createGraph({ s3: fakeS3(), bucket, now: () => new Date(at) });
  await bare.merge(account, { origin: { source: "chat:c_one" }, propositions: library });
  assert.equal((await bare.find(account, "water"))[0].name, "Boiling water");
});

test("Jobs keep the newest hundred, newest first", async () => {
  const { s3, graph } = setup();
  const first = await graph.jobs.add(account, { kind: "source", target: "src_0000000000000001" });
  assert.match(first.id, /^job_[0-9A-Za-z]{12}$/);
  assert.deepEqual(first, {
    id: first.id,
    kind: "source",
    target: "src_0000000000000001",
    state: "queued",
    createdAt: at,
    updatedAt: at,
  });
  const running = await graph.jobs.update(account, first.id, { state: "running" });
  assert.equal(running.state, "running");
  const failed = await graph.jobs.update(account, first.id, { state: "failed", error: "Model unavailable" });
  assert.equal(failed.error, "Model unavailable");
  assert.ok(!("error" in (await graph.jobs.update(account, first.id, { state: "done", error: null }))));
  assert.equal(await graph.jobs.update(account, "job_unknown00000", { state: "done" }), null);
  await assert.rejects(graph.jobs.update(account, first.id, { state: "paused" }), Invalid);
  await assert.rejects(graph.jobs.add(account, { kind: "email", target: "x" }), Invalid);
  await assert.rejects(graph.jobs.add(account, { kind: "chat", target: "../x" }), Invalid);
  await assert.rejects(graph.jobs.add(account, null), Invalid);

  for (let i = 0; i < 104; i++) await graph.jobs.add(account, { kind: "chat", target: "c_" + i });
  const list = await graph.jobs.list(account);
  assert.equal(list.length, 100);
  assert.equal(list[0].target, "c_103");
  assert.equal(list[99].target, "c_4");
  assert.ok(!list.some((j) => j.id === first.id));
  assert.deepEqual(JSON.parse(s3.objects.get("v2/" + account + "/graph/jobs.json").body.toString()).jobs, list);
  assert.equal(await graph.jobs.update(account, first.id, { state: "done" }), null);
  assert.deepEqual((await graph.snapshot(account)).jobs, list);
});

test("Sources are validated records with their text stored beside the graph", async () => {
  const { s3, graph } = setup();
  const source = sourceFor("Maths/Primes.md", "queued");
  assert.deepEqual(await graph.upsertSource(account, source), source);
  const done = { ...source, status: "done", stats: { propositions: 3, chains: 1, linked: 0 } };
  await graph.upsertSource(account, done);
  assert.deepEqual((await graph.read(account)).sources, { [source.id]: done });
  assert.deepEqual((await graph.snapshot(account)).sources, [done]);
  for (const bad of [
    null,
    { ...source, id: "src_nothex" },
    { ...source, path: "" },
    { ...source, chars: -1 },
    { ...source, status: "lost" },
    { ...source, stats: { propositions: 1 } },
    { ...source, error: 5 },
    { id: source.id, status: "done" },
  ])
    await assert.rejects(graph.upsertSource(account, bad), Invalid);

  assert.equal(await graph.sourceText(account, source.id), null);
  await graph.putSourceText(account, source.id, "# Primes\nThere are infinitely many.");
  assert.equal(await graph.sourceText(account, source.id), "# Primes\nThere are infinitely many.");
  assert.ok(s3.objects.has("v2/" + account + "/sources/" + source.id + ".md"));
  await assert.rejects(graph.putSourceText(account, "src_../../x", "x"), Invalid);
  await assert.rejects(graph.putSourceText(account, source.id, 5), Invalid);
  await assert.rejects(graph.sourceText(account, "nope"), Invalid);
});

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
