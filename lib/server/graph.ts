// Knowledge graph core: propositions, the reasoning chains between them and
// the sources they came from (see GRAPH.md). Deterministic: the extractor and
// auditor agents propose, this module applies. Each account's graph is one
// JSON document replaced with compare-and-swap, so concurrent extractions
// never lose each other's work.
import { randomInt } from "node:crypto";
import { GetObjectCommand, PutObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import {
  CreateIndexCommand,
  GetIndexCommand,
  PutVectorsCommand,
  DeleteVectorsCommand,
  QueryVectorsCommand,
} from "@aws-sdk/client-s3vectors";
import { embed } from "../dense.mjs";
import { Invalid } from "./store.mjs";

const LIMITS = {
  name: 80,
  statement: 1000,
  alias: 300,
  aliases: 20,
  premises: 20,
  propositions: 500,
  chains: 1000,
  links: 1000,
  jobs: 100,
  query: 1000,
};
const DIMENSION = 96;
const BATCH = 100;
const ATTEMPTS = 8;
const SOURCE_STATES = ["queued", "extracting", "done", "partial", "failed"];
const JOB_STATES = ["queued", "running", "done", "failed"];
const NODE_ID = /^n_[0-9A-Za-z]{12}$/;
const SOURCE_ID = /^src_[0-9a-f]{16}$/;
const ORIGIN = /^(chat|src):[A-Za-z0-9_-]{1,100}$/;
const TARGET = /^[A-Za-z0-9_-]{1,100}$/;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export const newId = (prefix) => prefix + Array.from({ length: 12 }, () => BASE62[randomInt(62)]).join("");
export const isNodeId = (id) => typeof id === "string" && NODE_ID.test(id);
export const isSourceId = (id) => typeof id === "string" && SOURCE_ID.test(id);

const missing = (e) =>
  e?.name === "NotFoundException" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const items = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);

// One line of text without control characters, cut to max UTF-16 units
// without splitting a surrogate pair.
function clean(value, max) {
  if (typeof value !== "string") return "";
  let text = value.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (text.length > max) text = text.slice(0, max).replace(/[\ud800-\udbff]$/, "").trim();
  return text;
}
// Statements are the identity anchor: equal up to case, spacing and a final full stop.
const identity = (text) => text.normalize("NFKC").toLowerCase().replace(/[\s.。]+$/u, "");
function localId(value) {
  if (typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string") return null;
  value = value.trim();
  return value && value.length <= 100 ? value : null;
}
const messageId = (value) =>
  typeof value === "string" && value.trim() && value.length <= 100 ? value.trim() : undefined;

const place = (source, message) => (message ? { source, messageId: message } : { source });
const placeKey = (p) => p.source + "\n" + (p.messageId ?? "");
function union(provenance, more) {
  const seen = new Set(provenance.map(placeKey));
  const out = [...provenance];
  for (const p of more)
    if (!seen.has(placeKey(p))) {
      seen.add(placeKey(p));
      out.push(p);
    }
  return out;
}
// Appends phrasings to aliases, skipping repeats (ignoring case) and the
// statement itself, keeping at most 20.
function absorb(aliases, statement, phrasings) {
  const seen = new Set([statement, ...aliases].map(identity));
  const out = [...aliases];
  for (const text of phrasings) {
    if (out.length >= LIMITS.aliases) break;
    const key = identity(text);
    if (text && !seen.has(key)) {
      seen.add(key);
      out.push(text);
    }
  }
  return out;
}

function proposition(raw) {
  if (!raw || typeof raw !== "object") return null;
  const local = localId(raw.id);
  const name = clean(raw.name, LIMITS.name);
  const statement = clean(raw.statement, LIMITS.statement);
  if (!local || !name || !statement) return null;
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.map((a) => clean(a, LIMITS.alias)) : [];
  return { local, name, statement, aliases: absorb([], statement, aliases), messageId: messageId(raw.messageId) };
}
// Maps a proposed chain onto node ids, or null when it cannot stand.
function resolve(raw, ids) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.premises)) return null;
  const conclusion = ids.get(localId(raw.conclusion));
  const premises = raw.premises.map((p) => ids.get(localId(p)));
  if (!conclusion || premises.some((p) => !p)) return null;
  const unique = [...new Set(premises)].sort();
  if (!unique.length || unique.length > LIMITS.premises || unique.includes(conclusion)) return null;
  return { premises: unique, conclusion, messageId: messageId(raw.messageId) };
}
const chainKey = (c) => c.premises.join(" ") + " > " + c.conclusion;

// Within one conclusion's chains, a chain whose premises strictly contain
// another's adds nothing. Its provenance moves to the smaller chains, so
// deleting one source never removes an argument another source still made.
function simplify(chains, group) {
  const sets = new Map(group.map((c) => [c.id, new Set(c.premises)]));
  const within = (a, b) => a.premises.length < b.premises.length && a.premises.every((p) => sets.get(b.id).has(p));
  const kept = group.filter((c) => !group.some((d) => within(d, c)));
  for (const c of group) {
    if (kept.includes(c)) continue;
    delete chains[c.id];
    for (const k of kept)
      if (within(k, c)) chains[k.id] = { ...chains[k.id], provenance: union(chains[k.id].provenance, c.provenance) };
  }
}

// Applies one batch of findings and returns a new graph, leaving the given one
// untouched. Pure given now and id, so a merge that lost a compare-and-swap
// race can be re-applied to the newer graph.
//   input: { propositions: [{ id, name, statement, aliases?, messageId? }],
//            chains: [{ premises: [id], conclusion: id }],
//            links: [{ id, linkTo: "n_…" }], origin: { source } }
//   returns { graph, stats: { propositions, chains, linked }, ids: { localId: nodeId } }
export function mergeInto(graph, input, { now = new Date().toISOString(), id = newId } = {}) {
  if (!input || typeof input !== "object") throw new Invalid("Findings must be an object");
  const source = input.origin?.source;
  if (typeof source !== "string" || !ORIGIN.test(source))
    throw new Invalid("Findings need an origin such as chat:c_… or src:src_…");
  const nodes = { ...graph.nodes };
  const chains = { ...graph.chains };
  const stats = { propositions: 0, chains: 0, linked: 0 };

  const proposed = new Map();
  for (const raw of items(input.propositions, LIMITS.propositions)) {
    const p = proposition(raw);
    if (p && !proposed.has(p.local)) proposed.set(p.local, p);
  }
  const ids = new Map();
  for (const link of items(input.links, LIMITS.links)) {
    const local = localId(link?.id);
    if (proposed.has(local) && !ids.has(local) && isNodeId(link.linkTo) && Object.hasOwn(nodes, link.linkTo))
      ids.set(local, link.linkTo);
  }
  // A proposal worded exactly like an existing node, or like a proposal the
  // auditor linked, joins that node without a verdict of its own.
  const anchors = new Map();
  const anchor = (statement, id) => {
    const key = identity(statement);
    if (!anchors.has(key)) anchors.set(key, id);
  };
  for (const node of Object.values(nodes)) anchor(node.statement, node.id);
  for (const [local, p] of proposed) if (ids.has(local)) anchor(p.statement, ids.get(local));
  for (const [local, p] of proposed) {
    const target = ids.get(local) ?? anchors.get(identity(p.statement));
    const at = place(source, p.messageId);
    if (target) {
      const node = nodes[target];
      nodes[target] = {
        ...node,
        aliases: absorb(node.aliases, node.statement, [p.statement, ...p.aliases]),
        provenance: union(node.provenance, [at]),
      };
      ids.set(local, target);
      stats.linked++;
    } else {
      const node = {
        id: id("n_"),
        name: p.name,
        statement: p.statement,
        aliases: p.aliases,
        createdAt: now,
        provenance: [at],
      };
      nodes[node.id] = node;
      ids.set(local, node.id);
      anchor(p.statement, node.id);
      stats.propositions++;
    }
  }

  const known = new Map(Object.values(chains).map((c) => [chainKey(c), c.id]));
  const created = [];
  for (const raw of items(input.chains, LIMITS.chains)) {
    const c = resolve(raw, ids);
    if (!c) continue;
    const at = place(source, c.messageId);
    const same = known.get(chainKey(c));
    if (same) {
      chains[same] = { ...chains[same], provenance: union(chains[same].provenance, [at]) };
      continue;
    }
    const chain = { id: id("arg_"), premises: c.premises, conclusion: c.conclusion, createdAt: now, provenance: [at] };
    chains[chain.id] = chain;
    known.set(chainKey(chain), chain.id);
    created.push(chain);
  }
  const touched = new Set(created.map((c) => c.conclusion));
  const groups = new Map([...touched].map((conclusion) => [conclusion, []]));
  for (const c of Object.values(chains)) groups.get(c.conclusion)?.push(c);
  for (const group of groups.values()) simplify(chains, group);
  stats.chains = created.filter((c) => Object.hasOwn(chains, c.id)).length;

  return { graph: { ...graph, nodes, chains }, stats, ids: Object.fromEntries(ids) };
}

function removeNode(graph, id) {
  if (!Object.hasOwn(graph.nodes, id)) return { graph, removed: null };
  const nodes = { ...graph.nodes };
  delete nodes[id];
  const chains = {};
  let count = 0;
  for (const [key, chain] of Object.entries(graph.chains))
    if (chain.conclusion === id || chain.premises.includes(id)) count++;
    else chains[key] = chain;
  return { graph: { ...graph, nodes, chains }, removed: { nodes: 1, chains: count } };
}
// Strips one source's provenance. Nodes and chains it alone supported go, and
// so do chains that lose an endpoint.
function removeSource(graph, sourceId) {
  const tag = "src:" + sourceId;
  let found = Object.hasOwn(graph.sources, sourceId);
  const sources = { ...graph.sources };
  delete sources[sourceId];
  const nodes = {};
  const dropped = [];
  for (const [id, node] of Object.entries(graph.nodes)) {
    const provenance = node.provenance.filter((p) => p.source !== tag);
    if (provenance.length === node.provenance.length) {
      nodes[id] = node;
      continue;
    }
    found = true;
    if (provenance.length) nodes[id] = { ...node, provenance };
    else dropped.push(id);
  }
  const gone = new Set(dropped);
  const chains = {};
  let removed = 0;
  for (const [id, chain] of Object.entries(graph.chains)) {
    const provenance = chain.provenance.filter((p) => p.source !== tag);
    const lost = provenance.length !== chain.provenance.length;
    if (lost) found = true;
    const broken = gone.has(chain.conclusion) || chain.premises.some((p) => gone.has(p));
    if (broken || (lost && !provenance.length)) removed++;
    else chains[id] = lost ? { ...chain, provenance } : chain;
  }
  return { graph: { ...graph, nodes, chains, sources }, found, dropped, chains: removed };
}

const STOP = new Set(
  (
    "a an and are as at be been but by can for from has have if in into is it its of on or so than that the " +
    "their then there these this those to was were what when which who will with"
  ).split(" "),
);
// Words for lexical matching: lowercased, stop words dropped, plurals folded.
function words(text) {
  const out = [];
  for (let w of text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu) || []) {
    if (STOP.has(w)) continue;
    if (w.length > 4 && w.endsWith("ies")) w = w.slice(0, -3) + "y";
    else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
    out.push(w);
  }
  return out;
}
// Lexical relevance over names, statements and aliases. Rarer shared words
// weigh more, a name match more than a body match, a shared prefix half.
// Nodes with the query's words in sequence in one field are flagged as phrase matches.
function rank(nodes, query) {
  const sequence = words(query);
  const terms = [...new Set(sequence)];
  if (!terms.length) return [];
  const spaced = (list) => " " + list.join(" ") + " ";
  const docs = nodes.map((node) => {
    const fields = [node.name, node.statement, ...node.aliases].map(words);
    const name = new Set(fields[0]);
    const body = new Set(fields.slice(1).flat());
    return { node, fields, name, body, all: [...new Set([...name, ...body])] };
  });
  const weight = new Map(
    terms.map((t) => [t, Math.log(1 + docs.length / (1 + docs.filter((d) => d.name.has(t) || d.body.has(t)).length))]),
  );
  const total = [...weight.values()].reduce((a, b) => a + b, 0);
  const phrase = spaced(sequence);
  const scored = [];
  for (const d of docs) {
    let score = 0;
    for (const t of terms) {
      if (d.name.has(t)) score += 1.5 * weight.get(t);
      else if (d.body.has(t)) score += weight.get(t);
      else if (t.length >= 4 && d.all.some((w) => w.length >= 4 && (w.startsWith(t) || t.startsWith(w))))
        score += 0.5 * weight.get(t);
    }
    if (score)
      scored.push({ node: d.node, score: score / total, phrase: d.fields.some((f) => spaced(f).includes(phrase)) });
  }
  return scored.sort((a, b) => b.score - a.score);
}
function vector(text) {
  const v = embed(text);
  return v.some((x) => x !== 0) ? Array.from(v) : null;
}

const emptyGraph = () => ({ version: 1, nodes: {}, chains: {}, sources: {} });
function graphShape(doc) {
  if (doc === undefined) return emptyGraph();
  if (doc?.version !== 1) throw Error("Unsupported graph document");
  return { version: 1, nodes: doc.nodes ?? {}, chains: doc.chains ?? {}, sources: doc.sources ?? {} };
}
const jobsShape = (doc) => ({ jobs: Array.isArray(doc?.jobs) ? doc.jobs : [] });

function checkSource(source) {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw new Invalid("A source must be an object");
  const { id, name, path, chars, importedAt, status, error, stats } = source;
  if (!isSourceId(id)) throw new Invalid("Invalid source id");
  if (typeof name !== "string" || typeof path !== "string" || !path)
    throw new Invalid("A source needs a name and a path");
  if (!Number.isSafeInteger(chars) || chars < 0) throw new Invalid("A source needs its length in chars");
  if (typeof importedAt !== "string" || !importedAt) throw new Invalid("A source needs importedAt");
  if (!SOURCE_STATES.includes(status)) throw new Invalid("A source's status is one of " + SOURCE_STATES.join(", "));
  if (error !== undefined && typeof error !== "string") throw new Invalid("A source's error must be text");
  if (
    stats !== undefined &&
    !(stats && ["propositions", "chains", "linked"].every((k) => Number.isSafeInteger(stats[k]) && stats[k] >= 0))
  )
    throw new Invalid("A source's stats count propositions, chains and linked");
  return JSON.parse(JSON.stringify(source));
}
function checkJobState(state) {
  if (!JOB_STATES.includes(state)) throw new Invalid("A job's state is one of " + JOB_STATES.join(", "));
  return state;
}

export function createGraph({ s3, bucket, vectors, vectorBucket, now = () => new Date() }) {
  const iso = () => new Date(now()).toISOString();
  const root = (account) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/";
  };
  const graphKey = (account) => root(account) + "graph/graph.json";
  const jobsKey = (account) => root(account) + "graph/jobs.json";
  const sourceKey = (account, id) => {
    if (!isSourceId(id)) throw new Invalid("Invalid source id");
    return root(account) + "sources/" + id + ".md";
  };

  async function load(key, shape) {
    let r;
    try {
      r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    } catch (e) {
      if (!missing(e)) throw e;
      const doc = shape(undefined);
      return { doc, raw: JSON.stringify(doc), etag: undefined };
    }
    const raw = await r.Body.transformToString();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw Error("Damaged graph document");
    }
    return { doc: shape(parsed), raw, etag: r.ETag };
  }
  // Read, change, write only if the document is still the version read; on a
  // lost race, start over from the newer version. apply returns
  // [next document, result]. Unchanged documents are not written.
  async function cas(key, shape, apply) {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) await sleep(Math.random() * 25 * attempt);
      const { doc, raw, etag } = await load(key, shape);
      const [next, result] = apply(doc);
      const body = JSON.stringify(next);
      if (body === raw) return result;
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: "application/json",
            ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
          }),
        );
        return result;
      } catch (e) {
        if (![409, 412].includes(e?.$metadata?.httpStatusCode)) throw e;
      }
    }
    throw Error("The graph is busy. Retry shortly.");
  }

  // The vector index only improves search. The graph document stays the truth,
  // so vector failures are logged and otherwise ignored.
  const indexing = Boolean(vectors && vectorBucket);
  const ensured = new Set();
  const indexName = (account) => "p-" + account.slice(0, 60);
  const warn = (e) => console.warn("graph vectors", e?.name, e?.message);
  async function ensureIndex(account) {
    const name = indexName(account);
    if (ensured.has(name)) return name;
    try {
      await vectors.send(new GetIndexCommand({ vectorBucketName: vectorBucket, indexName: name }));
    } catch (e) {
      if (!missing(e)) throw e;
      try {
        await vectors.send(
          new CreateIndexCommand({
            vectorBucketName: vectorBucket,
            indexName: name,
            dataType: "float32",
            dimension: DIMENSION,
            distanceMetric: "cosine",
            metadataConfiguration: {
              nonFilterableMetadataKeys: ["text"],
              textSearchConfigurations: [{ metadataKey: "text" }],
            },
          }),
        );
      } catch (e) {
        if (e?.name !== "ConflictException") throw e;
      }
    }
    ensured.add(name);
    return name;
  }
  async function indexNodes(account, nodes) {
    if (!indexing || !nodes.length) return;
    try {
      const name = await ensureIndex(account);
      const entries = [];
      for (const node of nodes) {
        const text = node.name + "\n" + node.statement;
        const data = vector(text);
        if (data) entries.push({ key: node.id, data: { float32: data }, metadata: { text } });
      }
      for (let i = 0; i < entries.length; i += BATCH)
        await vectors.send(
          new PutVectorsCommand({
            vectorBucketName: vectorBucket,
            indexName: name,
            vectors: entries.slice(i, i + BATCH),
          }),
        );
    } catch (e) {
      warn(e);
    }
  }
  async function unindex(account, keys) {
    if (!indexing || !keys.length) return;
    try {
      for (let i = 0; i < keys.length; i += 500)
        await vectors.send(
          new DeleteVectorsCommand({
            vectorBucketName: vectorBucket,
            indexName: indexName(account),
            keys: keys.slice(i, i + 500),
          }),
        );
    } catch (e) {
      if (!missing(e)) warn(e);
    }
  }
  async function nearest(account, query, topK) {
    if (!indexing) return [];
    try {
      const name = await ensureIndex(account);
      const queryVector = vector(query);
      const r = await vectors.send(
        new QueryVectorsCommand({
          vectorBucketName: vectorBucket,
          indexName: name,
          topK,
          ...(queryVector ? { queryVector: { float32: queryVector } } : {}),
          queryTexts: [{ metadataKey: "text", text: query }],
          returnMetadata: true,
          returnDistance: true,
          returnScores: true,
        }),
      );
      return (r.vectors || []).map((v) => v.key);
    } catch (e) {
      warn(e);
      return [];
    }
  }

  async function read(account) {
    const { doc, etag } = await load(graphKey(account), graphShape);
    return { nodes: doc.nodes, chains: doc.chains, sources: doc.sources, etag };
  }
  async function snapshot(account) {
    const [{ nodes, chains, sources }, jobs] = await Promise.all([read(account), listJobs(account)]);
    return { nodes: Object.values(nodes), chains: Object.values(chains), sources: Object.values(sources), jobs };
  }
  async function getNode(account, id) {
    if (!isNodeId(id)) return null;
    const { nodes, chains } = await read(account);
    if (!Object.hasOwn(nodes, id)) return null;
    const all = Object.values(chains);
    return {
      node: nodes[id],
      supports: all.filter((c) => c.premises.includes(id)),
      supportedBy: all.filter((c) => c.conclusion === id),
    };
  }
  async function find(account, query, limit = 20) {
    if (typeof query !== "string" || !query.trim()) return [];
    query = query.trim().slice(0, LIMITS.query);
    limit = Math.max(1, Math.min(100, Math.floor(limit) || 20));
    const { nodes } = await read(account);
    const all = Object.values(nodes);
    if (!all.length) return [];
    const lexical = rank(all, query).slice(0, 100);
    const near = (await nearest(account, query, Math.min(100, limit * 3))).filter((id) => Object.hasOwn(nodes, id));
    // Reciprocal rank fusion, with whole-phrase matches first.
    const score = new Map(lexical.map((m, i) => [m.node.id, (m.phrase ? 1 : 0) + 1 / (60 + i)]));
    near.forEach((id, i) => score.set(id, (score.get(id) ?? 0) + 1 / (60 + i)));
    return [...score]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([id]) => nodes[id]);
  }
  async function merge(account, input) {
    const out = await cas(graphKey(account), graphShape, (doc) => {
      const result = mergeInto(doc, input, { now: iso(), id: newId });
      return [result.graph, result];
    });
    await indexNodes(account, [...new Set(Object.values(out.ids))].map((id) => out.graph.nodes[id]));
    return out.stats;
  }
  // Inserts or replaces the whole record, so pass a complete Source.
  async function upsertSource(account, source) {
    const record = checkSource(source);
    return cas(graphKey(account), graphShape, (doc) => [
      { ...doc, sources: { ...doc.sources, [record.id]: record } },
      record,
    ]);
  }
  async function sourceText(account, id) {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: sourceKey(account, id) }));
      return await r.Body.transformToString();
    } catch (e) {
      if (missing(e)) return null;
      throw e;
    }
  }
  async function putSourceText(account, id, text) {
    if (typeof text !== "string") throw new Invalid("Source text must be a string");
    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: sourceKey(account, id),
        Body: text,
        ContentType: "text/markdown; charset=utf-8",
      }),
    );
  }
  // Both deletions resolve to the counts removed, or null when nothing matched.
  async function deleteNode(account, id) {
    if (!isNodeId(id)) return null;
    const removed = await cas(graphKey(account), graphShape, (doc) => {
      const out = removeNode(doc, id);
      return [out.graph, out.removed];
    });
    if (removed) await unindex(account, [id]);
    return removed;
  }
  async function deleteSource(account, id) {
    const key = sourceKey(account, id);
    const out = await cas(graphKey(account), graphShape, (doc) => {
      const result = removeSource(doc, id);
      return [result.graph, result];
    });
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    await unindex(account, out.dropped);
    return out.found ? { nodes: out.dropped.length, chains: out.chains } : null;
  }

  async function listJobs(account) {
    return (await load(jobsKey(account), jobsShape)).doc.jobs;
  }
  const jobs = {
    async add(account, job) {
      if (!job || typeof job !== "object") throw new Invalid("A job must be an object");
      if (!["source", "chat"].includes(job.kind)) throw new Invalid("A job's kind is source or chat");
      if (typeof job.target !== "string" || !TARGET.test(job.target))
        throw new Invalid("A job targets a source or chat id");
      const state = checkJobState(job.state ?? "queued");
      const id = newId("job_");
      return cas(jobsKey(account), jobsShape, (doc) => {
        const at = iso();
        const entry = { id, kind: job.kind, target: job.target, state, createdAt: at, updatedAt: at };
        if (typeof job.error === "string" && job.error) entry.error = job.error.slice(0, 2000);
        return [{ jobs: [entry, ...doc.jobs].slice(0, LIMITS.jobs) }, entry];
      });
    },
    // Sets state and error (error: null clears it). Resolves to the updated
    // job, or null when it is unknown or no longer kept.
    async update(account, id, patch) {
      if (!patch || typeof patch !== "object") throw new Invalid("A job update must be an object");
      if (patch.state !== undefined) checkJobState(patch.state);
      return cas(jobsKey(account), jobsShape, (doc) => {
        const i = doc.jobs.findIndex((j) => j.id === id);
        if (i < 0) return [doc, null];
        const job = { ...doc.jobs[i], updatedAt: iso() };
        if (patch.state !== undefined) job.state = patch.state;
        if ("error" in patch) {
          if (typeof patch.error === "string" && patch.error) job.error = patch.error.slice(0, 2000);
          else delete job.error;
        }
        return [{ jobs: doc.jobs.map((j, k) => (k === i ? job : j)) }, job];
      });
    },
    list: listJobs,
  };

  return {
    read,
    snapshot,
    node: getNode,
    find,
    merge,
    upsertSource,
    sourceText,
    putSourceText,
    deleteNode,
    deleteSource,
    jobs,
    indexName,
  };
}

// HTTP routes for reading and pruning the graph. Resolves to
// { statusCode, json } for the paths below and null for any other path.
export function graphRoutes({ graph }) {
  const reply = (statusCode, json) => ({ statusCode, json });
  const bad = (error) => reply(400, { error });
  const deleted = (found, what) => (found ? reply(200, { ok: true }) : reply(404, { error: "No such " + what + "." }));
  const routes = {
    "/v2/graph": async (account) => reply(200, await graph.snapshot(account)),
    "/v2/graph/node": async (account, { id }) => {
      if (!isNodeId(id)) return bad("id must be a proposition id (n_ and 12 letters or digits).");
      const found = await graph.node(account, id);
      return found ? reply(200, found) : reply(404, { error: "No such proposition." });
    },
    "/v2/graph/search": async (account, { query, limit }) => {
      if (typeof query !== "string" || !query.trim()) return bad("query must be a non-empty string.");
      if (query.length > LIMITS.query) return bad("query must be at most " + LIMITS.query + " characters.");
      if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1 && limit <= 100))
        return bad("limit must be a whole number from 1 to 100.");
      return reply(200, { nodes: await graph.find(account, query, limit ?? 20) });
    },
    "/v2/graph/delete": async (account, { nodeId, sourceId }) => {
      if ((nodeId === undefined) === (sourceId === undefined)) return bad("Send either nodeId or sourceId.");
      if (nodeId !== undefined) {
        if (!isNodeId(nodeId)) return bad("nodeId must be a proposition id (n_ and 12 letters or digits).");
        return deleted(await graph.deleteNode(account, nodeId), "proposition");
      }
      if (!isSourceId(sourceId)) return bad("sourceId must be a source id (src_ and 16 hex digits).");
      return deleted(await graph.deleteSource(account, sourceId), "source");
    },
  };
  return async (path, account, body) => {
    if (!Object.hasOwn(routes, path)) return null;
    if (!body || typeof body !== "object" || Array.isArray(body)) return bad("The request body must be a JSON object.");
    try {
      return await routes[path](account, body);
    } catch (e) {
      if (e instanceof Invalid) return bad(e.message);
      throw e;
    }
  };
}
