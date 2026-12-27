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
  type PutInputVector,
} from "@aws-sdk/client-s3vectors";
import { cosine, embed } from "../../dense.mjs";
import { JobKind, type Chain, type Job, type Proposition, type Provenance, type Source } from "../schema/graph";
import { noteOrigin } from "../schema/notes";
import type { Clients, Storage } from "./clients";
import { Invalid } from "./errors";
import { jobNow, sourceNow } from "./jobs";

export type GraphDoc = {
  version: 1;
  nodes: Record<string, Proposition>;
  chains: Record<string, Chain>;
  sources: Record<string, Source>;
  /** What the person deleted, newest first, so that a gap they took out doesn't come back. */
  removed?: Removed[];
};
export type Removed = Pick<Proposition, "id" | "name" | "statement"> & { at: string };
type JobsDoc = { jobs: Job[] };
/** What an extraction found. Everything in the lists is checked before it is used. */
export type Findings = {
  propositions?: unknown;
  chains?: unknown;
  /** Local ids of proposals that restate an existing proposition. */
  links?: unknown;
  origin: { source: string };
};
export type Stats = NonNullable<Source["stats"]>;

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
  removed: 300,
  query: 1000,
};
const DIMENSION = 96;
const BATCH = 100;
const ATTEMPTS = 8;
const SOURCE_STATES = ["queued", "extracting", "done", "partial", "failed"];
const JOB_STATES = ["queued", "running", "done", "failed"];
const NODE_ID = /^n_[0-9A-Za-z]{12}$/;
const SOURCE_ID = /^src_[0-9a-f]{16}$/;
const ORIGIN = /^(chat|src|note):[A-Za-z0-9_-]{1,100}$/;
const TARGET = /^[A-Za-z0-9_-]{1,100}$/;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

export const newId = (prefix: string) => prefix + Array.from({ length: 12 }, () => BASE62[randomInt(62)]).join("");
export const isNodeId = (id: unknown): id is string => typeof id === "string" && NODE_ID.test(id);
export const isSourceId = (id: unknown): id is string => typeof id === "string" && SOURCE_ID.test(id);

const missing = (e: any) =>
  e?.name === "NotFoundException" || e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const items = (value: unknown, max: number): any[] => (Array.isArray(value) ? value.slice(0, max) : []);

// One line of text without control characters, cut to max UTF-16 units
// without splitting a surrogate pair.
function clean(value: unknown, max: number) {
  if (typeof value !== "string") return "";
  let text = value.replace(/[\p{Cc}\s]+/gu, " ").trim();
  if (text.length > max) text = text.slice(0, max).replace(/[\ud800-\udbff]$/, "").trim();
  return text;
}
// Statements are the identity anchor: equal up to case, spacing and a final full stop.
export const identity = (text: string) => text.normalize("NFKC").toLowerCase().replace(/[\s.。]+$/u, "");
function localId(value: any): string | null {
  if (typeof value === "number" && Number.isFinite(value)) value = String(value);
  if (typeof value !== "string") return null;
  value = value.trim();
  return value && value.length <= 100 ? value : null;
}
const messageId = (value: unknown) =>
  typeof value === "string" && value.trim() && value.length <= 100 ? value.trim() : undefined;

const isPage = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0 && (n as number) < 1e6;

type Place = Omit<Provenance, "source">;
const place = (source: string, at: Place): Provenance => ({
  source,
  ...(at.messageId ? { messageId: at.messageId } : {}),
  ...(at.part ? { part: at.part } : {}),
  ...(at.how ? { how: at.how, at: at.at } : {}),
  ...(at.page ? { page: at.page } : {}),
});
const placeKey = (p: Provenance) => [p.source, p.messageId, p.part, p.how, ...(p.page ? [p.page] : [])].join("\n");
/** Where in its source a finding is, checked. */
const placeOf = (raw: any, now: string): Place => ({
  messageId: messageId(raw.messageId),
  part: messageId(raw.part),
  ...(raw.how === "gap" || raw.how === "told" ? { how: raw.how, at: messageId(raw.at) ?? now } : {}),
  ...(isPage(raw.page) ? { page: raw.page } : {}),
});
function union(provenance: Provenance[], more: Provenance[]) {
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
function absorb(aliases: string[], statement: string, phrasings: string[]) {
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

function proposition(raw: any, now: string) {
  if (!raw || typeof raw !== "object") return null;
  const local = localId(raw.id);
  const name = clean(raw.name, LIMITS.name);
  const statement = clean(raw.statement, LIMITS.statement);
  if (!local || !name || !statement) return null;
  const aliases = Array.isArray(raw.aliases) ? raw.aliases.map((a: unknown) => clean(a, LIMITS.alias)) : [];
  return { local, name, statement, aliases: absorb([], statement, aliases), ...placeOf(raw, now) };
}
// Maps a proposed chain onto node ids, or null when it cannot stand. Its ends
// are proposals of the same batch or propositions already in the graph.
function resolve(raw: any, ids: Map<string | null, string>, nodes: GraphDoc["nodes"], now: string) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.premises)) return null;
  const end = (id: unknown) => ids.get(localId(id)) ?? (isNodeId(id) && Object.hasOwn(nodes, id) ? id : undefined);
  const conclusion = end(raw.conclusion);
  const premises = raw.premises.map(end) as (string | undefined)[];
  if (!conclusion || premises.some((p) => !p)) return null;
  const unique = [...new Set(premises as string[])].sort();
  if (!unique.length || unique.length > LIMITS.premises || unique.includes(conclusion)) return null;
  return { premises: unique, conclusion, ...placeOf(raw, now) };
}
const chainKey = (c: Pick<Chain, "premises" | "conclusion">) => c.premises.join(" ") + " > " + c.conclusion;

// Within one conclusion's chains, a chain whose premises strictly contain
// another's adds nothing. Its provenance moves to the smaller chains, so
// deleting one source never removes an argument another source still made.
function simplify(chains: GraphDoc["chains"], group: Chain[]) {
  const sets = new Map(group.map((c) => [c.id, new Set(c.premises)]));
  const within = (a: Chain, b: Chain) => a.premises.length < b.premises.length && a.premises.every((p) => sets.get(b.id)!.has(p));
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
//   Something marked how: "gap" that the person has deleted is left out.
//   returns { graph, stats: { propositions, chains, linked }, ids: { localId: nodeId } }
export function mergeInto(
  graph: GraphDoc,
  input: Findings,
  { now = new Date().toISOString(), id = newId }: { now?: string; id?: (prefix: string) => string } = {},
) {
  if (!input || typeof input !== "object") throw new Invalid("Findings must be an object");
  const source = input.origin?.source;
  if (typeof source !== "string" || !ORIGIN.test(source))
    throw new Invalid("Findings need an origin such as chat:c_…, src:src_… or note:note_…");
  const nodes = { ...graph.nodes };
  const chains = { ...graph.chains };
  const stats = { propositions: 0, chains: 0, linked: 0 };

  const proposed = new Map<string | null, NonNullable<ReturnType<typeof proposition>>>();
  for (const raw of items(input.propositions, LIMITS.propositions)) {
    const p = proposition(raw, now);
    if (p && !proposed.has(p.local)) proposed.set(p.local, p);
  }
  const ids = new Map<string | null, string>();
  let removed = graph.removed ?? [];
  const gone = new Map(removed.flatMap((r) => [[r.id, r], [identity(r.statement), r]] as const));
  const returns = new Map<string | null, Removed>();
  for (const link of items(input.links, LIMITS.links)) {
    const local = localId(link?.id);
    const was = gone.get(link?.linkTo);
    if (was && !returns.has(local)) returns.set(local, was);
    if (proposed.has(local) && !ids.has(local) && isNodeId(link.linkTo) && Object.hasOwn(nodes, link.linkTo))
      ids.set(local, link.linkTo);
  }
  // A proposal worded exactly like an existing node, or like a proposal the
  // auditor linked, joins that node without a verdict of its own.
  const anchors = new Map<string, string>();
  const anchor = (statement: string, id: string) => {
    const key = identity(statement);
    if (!anchors.has(key)) anchors.set(key, id);
  };
  for (const node of Object.values(nodes)) anchor(node.statement, node.id);
  for (const [local, p] of proposed) if (ids.has(local)) anchor(p.statement, ids.get(local)!);
  for (const [local, p] of proposed) {
    const target = ids.get(local) ?? anchors.get(identity(p.statement));
    const at = place(source, p);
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
      const was = returns.get(local) ?? gone.get(identity(p.statement));
      if (was && p.how === "gap") continue;
      if (was) removed = removed.filter((r) => r !== was);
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
  const created: Chain[] = [];
  for (const raw of items(input.chains, LIMITS.chains)) {
    const c = resolve(raw, ids, nodes, now);
    if (!c) continue;
    const at = place(source, c);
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
  const groups = new Map([...touched].map((conclusion) => [conclusion, [] as Chain[]]));
  for (const c of Object.values(chains)) groups.get(c.conclusion)?.push(c);
  for (const group of groups.values()) simplify(chains, group);
  stats.chains = created.filter((c) => Object.hasOwn(chains, c.id)).length;

  return { graph: { ...graph, nodes, chains, ...(removed.length || graph.removed ? { removed } : {}) }, stats, ids: Object.fromEntries(ids) as Record<string, string> };
}

function removeNode(graph: GraphDoc, id: string, at: string) {
  if (!Object.hasOwn(graph.nodes, id)) return { graph, removed: null };
  const { [id]: { name, statement }, ...nodes } = graph.nodes;
  const chains: GraphDoc["chains"] = {};
  let count = 0;
  for (const [key, chain] of Object.entries(graph.chains))
    if (chain.conclusion === id || chain.premises.includes(id)) count++;
    else chains[key] = chain;
  const gone = [{ id, name, statement, at }, ...(graph.removed ?? [])].slice(0, LIMITS.removed);
  return { graph: { ...graph, nodes, chains, removed: gone }, removed: { nodes: 1, chains: count } };
}
// Strips the provenance that `lost` picks. Nodes and chains nothing else
// supports go, and so do chains that lose an endpoint.
function withdraw(graph: GraphDoc, lost: (p: Provenance) => boolean) {
  let found = false;
  const nodes: GraphDoc["nodes"] = {};
  const dropped: string[] = [];
  for (const [id, node] of Object.entries(graph.nodes)) {
    const provenance = node.provenance.filter((p) => !lost(p));
    if (provenance.length === node.provenance.length) {
      nodes[id] = node;
      continue;
    }
    found = true;
    if (provenance.length) nodes[id] = { ...node, provenance };
    else dropped.push(id);
  }
  const gone = new Set(dropped);
  const chains: GraphDoc["chains"] = {};
  let removed = 0;
  for (const [id, chain] of Object.entries(graph.chains)) {
    const provenance = chain.provenance.filter((p) => !lost(p));
    const less = provenance.length !== chain.provenance.length;
    if (less) found = true;
    const broken = gone.has(chain.conclusion) || chain.premises.some((p) => gone.has(p));
    if (broken || (less && !provenance.length)) removed++;
    else chains[id] = less ? { ...chain, provenance } : chain;
  }
  return { graph: { ...graph, nodes, chains }, found, dropped, chains: removed };
}
function removeSource(graph: GraphDoc, sourceId: string) {
  const out = withdraw(graph, (p) => p.source === "src:" + sourceId);
  const sources = { ...graph.sources };
  delete sources[sourceId];
  return { ...out, graph: { ...out.graph, sources }, found: out.found || Object.hasOwn(graph.sources, sourceId) };
}

const STOP = new Set(
  (
    "a an and are as at be been but by can for from has have if in into is it its of on or so than that the " +
    "their then there these this those to was were what when which who will with"
  ).split(" "),
);
// Words for lexical matching: lowercased, stop words dropped, plurals folded.
function words(text: string) {
  const out: string[] = [];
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
function rank(nodes: Proposition[], query: string) {
  const sequence = words(query);
  const terms = [...new Set(sequence)];
  if (!terms.length) return [];
  const spaced = (list: string[]) => " " + list.join(" ") + " ";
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
  const scored: { node: Proposition; score: number; phrase: boolean }[] = [];
  for (const d of docs) {
    let score = 0;
    for (const t of terms) {
      if (d.name.has(t)) score += 1.5 * weight.get(t)!;
      else if (d.body.has(t)) score += weight.get(t)!;
      else if (t.length >= 4 && d.all.some((w) => w.length >= 4 && (w.startsWith(t) || t.startsWith(w))))
        score += 0.5 * weight.get(t)!;
    }
    if (score)
      scored.push({ node: d.node, score: score / total, phrase: d.fields.some((f) => spaced(f).includes(phrase)) });
  }
  return scored.sort((a, b) => b.score - a.score);
}
function vector(text: string): number[] | null {
  const v = embed(text);
  return v.some((x) => x !== 0) ? Array.from(v) : null;
}

// Statements that may say the same as this one, most alike first. Alike is not
// the same: two definitions with one word changed are very alike. So this only
// chooses what somebody should compare.
const ALIKE = 0.7;
export function alike<T extends { statement: string }>(statement: string, among: T[], least = ALIKE): T[] {
  const about = embed(statement);
  return among
    .map((item) => ({ item, score: identity(item.statement) === identity(statement) ? 1 : cosine(about, embed(item.statement)) }))
    .filter((x) => x.score >= least)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.item);
}

/** Every proposition the graph has or had: what findings can be compared with. */
export const idsIn = ({ nodes, removed = [] }: Pick<GraphDoc, "nodes" | "removed">) => new Set([...Object.keys(nodes), ...removed.map((r) => r.id)]);

const emptyGraph = (): GraphDoc => ({ version: 1, nodes: {}, chains: {}, sources: {} });
function graphShape(doc: any): GraphDoc {
  if (doc === undefined) return emptyGraph();
  if (doc?.version !== 1) throw Error("Unsupported graph document");
  return {
    version: 1,
    nodes: doc.nodes ?? {},
    chains: doc.chains ?? {},
    sources: doc.sources ?? {},
    ...(Array.isArray(doc.removed) ? { removed: doc.removed } : {}),
  };
}
const jobsShape = (doc: any): JobsDoc => ({ jobs: Array.isArray(doc?.jobs) ? doc.jobs : [] });

function checkSource(source: any): Source {
  if (!source || typeof source !== "object" || Array.isArray(source)) throw new Invalid("A source must be an object");
  const { id, name, path, chars, importedAt, status, error, stats, pdf } = source;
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
  if (pdf !== undefined && !(pdf && /^[0-9a-f]{64}$/.test(pdf.hash) && isPage(pdf.pages) && (pdf.lost === undefined || (Array.isArray(pdf.lost) && pdf.lost.length < 5000 && pdf.lost.every(isPage)))))
    throw new Invalid("A PDF needs its hash and how many pages it has");
  return JSON.parse(JSON.stringify(source));
}
function checkJobState(state: any): Job["state"] {
  if (!JOB_STATES.includes(state)) throw new Invalid("A job's state is one of " + JOB_STATES.join(", "));
  return state;
}

export function createGraph({
  s3,
  bucket,
  vectors,
  vectorBucket,
  now = () => new Date(),
}: {
  s3: Storage;
  bucket: string;
  vectors?: Clients["vectors"];
  vectorBucket?: string;
  now?: () => Date | number;
}) {
  const iso = () => new Date(now()).toISOString();
  const root = (account: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/";
  };
  const graphKey = (account: string) => root(account) + "graph/graph.json";
  const jobsKey = (account: string) => root(account) + "graph/jobs.json";
  const sourceKey = (account: string, id: unknown) => {
    if (!isSourceId(id)) throw new Invalid("Invalid source id");
    return root(account) + "sources/" + id + ".md";
  };

  async function load<Doc>(key: string, shape: (doc: unknown) => Doc): Promise<{ doc: Doc; raw: string; etag?: string }> {
    let r;
    try {
      r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    } catch (e: any) {
      if (!missing(e)) throw e;
      const doc = shape(undefined);
      return { doc, raw: JSON.stringify(doc), etag: undefined };
    }
    const raw = await r.Body!.transformToString();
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
  async function cas<Doc, Result>(
    key: string,
    shape: (doc: unknown) => Doc,
    apply: (doc: Doc) => [next: Doc, result: Result],
  ): Promise<Result> {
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
      } catch (e: any) {
        if (![409, 412].includes(e?.$metadata?.httpStatusCode)) throw e;
      }
    }
    throw Error("The graph is busy. Retry shortly.");
  }

  // The vector index only improves search. The graph document stays the truth,
  // so vector failures are logged and otherwise ignored.
  const indexing = Boolean(vectors && vectorBucket);
  const ensured = new Set<string>();
  const indexName = (account: string) => "p-" + account.slice(0, 60);
  const warn = (e: any) => console.warn("graph vectors", e?.name, e?.message);
  async function ensureIndex(account: string) {
    const name = indexName(account);
    if (ensured.has(name)) return name;
    try {
      await vectors!.send(new GetIndexCommand({ vectorBucketName: vectorBucket, indexName: name }));
    } catch (e: any) {
      if (!missing(e)) throw e;
      try {
        await vectors!.send(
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
      } catch (e: any) {
        if (e?.name !== "ConflictException") throw e;
      }
    }
    ensured.add(name);
    return name;
  }
  async function indexNodes(account: string, nodes: Proposition[]) {
    if (!indexing || !nodes.length) return;
    try {
      const name = await ensureIndex(account);
      const entries: PutInputVector[] = [];
      for (const node of nodes) {
        const text = node.name + "\n" + node.statement;
        const data = vector(text);
        if (data) entries.push({ key: node.id, data: { float32: data }, metadata: { text } });
      }
      for (let i = 0; i < entries.length; i += BATCH)
        await vectors!.send(
          new PutVectorsCommand({
            vectorBucketName: vectorBucket,
            indexName: name,
            vectors: entries.slice(i, i + BATCH),
          }),
        );
    } catch (e: any) {
      warn(e);
    }
  }
  async function unindex(account: string, keys: string[]) {
    if (!indexing || !keys.length) return;
    try {
      for (let i = 0; i < keys.length; i += 500)
        await vectors!.send(
          new DeleteVectorsCommand({
            vectorBucketName: vectorBucket,
            indexName: indexName(account),
            keys: keys.slice(i, i + 500),
          }),
        );
    } catch (e: any) {
      if (!missing(e)) warn(e);
    }
  }
  async function nearest(account: string, query: string, topK: number) {
    if (!indexing) return [];
    try {
      const name = await ensureIndex(account);
      const queryVector = vector(query);
      const r = await vectors!.send(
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
      return (r.vectors || []).map((v) => v.key!);
    } catch (e: any) {
      warn(e);
      return [];
    }
  }

  async function read(account: string) {
    const { doc, etag } = await load(graphKey(account), graphShape);
    return { nodes: doc.nodes, chains: doc.chains, sources: doc.sources, removed: doc.removed ?? [], etag };
  }
  async function snapshot(account: string) {
    const [{ nodes, chains, sources }, jobs] = await Promise.all([read(account), listJobs(account)]);
    const at = Date.parse(iso());
    return { nodes: Object.values(nodes), chains: Object.values(chains), sources: Object.values(sources).map((s) => sourceNow(s, jobs, at)), jobs };
  }
  async function getNode(account: string, id: unknown) {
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
  async function find(account: string, input: unknown, limit = 20) {
    if (typeof input !== "string" || !input.trim()) return [];
    const query = input.trim().slice(0, LIMITS.query);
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
  /**
   * Merges findings that were compared with the propositions in `seen` (idsIn). If the
   * graph holds others by now, nothing is written and this resolves to null:
   * one of them may say the same, so compare again.
   */
  async function mergeAgainst(account: string, input: Findings, seen?: Set<string>) {
    const out = await cas(graphKey(account), graphShape, (doc) => {
      if (seen && [...idsIn(doc)].some((id) => !seen.has(id))) return [doc, null];
      const result = mergeInto(doc, input, { now: iso(), id: newId });
      return [result.graph, result];
    });
    if (!out) return null;
    await indexNodes(account, [...new Set(Object.values(out.ids))].map((id) => out.graph.nodes[id]));
    return { stats: out.stats, ids: out.ids };
  }
  const merge = async (account: string, input: Findings) => (await mergeAgainst(account, input))!.stats;
  /** Changes the graph, which mustn't gain or lose propositions by it. `change` may run more than once. */
  const update = (account: string, change: (doc: GraphDoc) => GraphDoc) => cas(graphKey(account), graphShape, (doc) => [change(doc), undefined]);
  /** Changes where things came from. */
  const replaced = (doc: GraphDoc, places: (p: Provenance) => Provenance[]): GraphDoc => {
    const on = <T extends { provenance: Provenance[] }>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).map(([id, x]) => [id, { ...x, provenance: union([], x.provenance.flatMap(places)) }]));
    return { ...doc, nodes: on(doc.nodes), chains: on(doc.chains) };
  };
  /** What these passages said in another note, this one says too. */
  const alsoIn = (account: string, id: string, passages: Map<string, { from: string; page?: number }>) =>
    update(account, (doc) =>
      replaced(doc, (p) => {
        const same = passages.get(p.part ?? "");
        if (!same || p.source !== noteOrigin(same.from)) return [p];
        return [p, place(noteOrigin(id), { part: p.part, page: same.page })];
      }),
    );
  /** Passages of these notes have other fingerprints, although they say the same. */
  const renameParts = (account: string, notes: Map<string, Map<string, string>>) => {
    const by = new Map([...notes].map(([id, parts]) => [noteOrigin(id), parts]));
    return update(account, (doc) => replaced(doc, (p) => [{ ...p, ...(p.part && by.get(p.source)?.has(p.part) ? { part: by.get(p.source)!.get(p.part) } : {}) }]));
  };
  /** Takes back what a note said: all of it, or the passages in `parts`. */
  async function withdrawNote(account: string, id: string, parts?: Set<string>) {
    const origin = noteOrigin(id);
    const out = await cas(graphKey(account), graphShape, (doc) => {
      const result = withdraw(doc, (p) => p.source === origin && (!parts || parts.has(p.part ?? "")));
      return [result.graph, result];
    });
    await unindex(account, out.dropped);
    return { nodes: out.dropped.length, chains: out.chains };
  }
  // Inserts or replaces the whole record, so pass a complete Source.
  async function upsertSource(account: string, source: Source) {
    const record = checkSource(source);
    return cas(graphKey(account), graphShape, (doc) => [
      { ...doc, sources: { ...doc.sources, [record.id]: record } },
      record,
    ]);
  }
  async function sourceText(account: string, id: string) {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: sourceKey(account, id) }));
      return await r.Body!.transformToString();
    } catch (e: any) {
      if (missing(e)) return null;
      throw e;
    }
  }
  async function putSourceText(account: string, id: string, text: string) {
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
  async function deleteNode(account: string, id: unknown) {
    if (!isNodeId(id)) return null;
    const removed = await cas(graphKey(account), graphShape, (doc) => {
      const out = removeNode(doc, id, iso());
      return [out.graph, out.removed];
    });
    if (removed) await unindex(account, [id]);
    return removed;
  }
  async function deleteSource(account: string, id: string) {
    const key = sourceKey(account, id);
    const out = await cas(graphKey(account), graphShape, (doc) => {
      const result = removeSource(doc, id);
      return [result.graph, result];
    });
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    await unindex(account, out.dropped);
    return out.found ? { nodes: out.dropped.length, chains: out.chains } : null;
  }

  /** Newest first, as they are now: see jobs.ts. */
  async function listJobs(account: string) {
    const at = Date.parse(iso());
    return (await load(jobsKey(account), jobsShape)).doc.jobs.map((j) => jobNow(j, at));
  }
  const jobs = {
    async add(account: string, job: Pick<Job, "kind" | "target"> & Partial<Pick<Job, "state" | "error">>) {
      if (!job || typeof job !== "object") throw new Invalid("A job must be an object");
      if (!JobKind.safeParse(job.kind).success) throw new Invalid("A job's kind is one of " + JobKind.options.join(", "));
      if (typeof job.target !== "string" || !TARGET.test(job.target))
        throw new Invalid("A job targets the id of a source, chat or note");
      const state = checkJobState(job.state ?? "queued");
      const id = newId("job_");
      return cas(jobsKey(account), jobsShape, (doc) => {
        const at = iso();
        const entry: Job = { id, kind: job.kind, target: job.target, state, createdAt: at, updatedAt: at };
        if (typeof job.error === "string" && job.error) entry.error = job.error.slice(0, 2000);
        return [{ jobs: [entry, ...doc.jobs].slice(0, LIMITS.jobs) }, entry];
      });
    },
    // Sets state and error (error: null clears it). Resolves to the updated
    // job, or null when it is unknown or no longer kept.
    async update(account: string, id: string, patch: { state?: Job["state"]; error?: string | null }) {
      if (!patch || typeof patch !== "object") throw new Invalid("A job update must be an object");
      if (patch.state !== undefined) checkJobState(patch.state);
      return cas<JobsDoc, Job | null>(jobsKey(account), jobsShape, (doc) => {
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
    mergeAgainst,
    update,
    alsoIn,
    renameParts,
    withdrawNote,
    upsertSource,
    sourceText,
    putSourceText,
    deleteNode,
    deleteSource,
    jobs,
    indexName,
  };
}
