// Files used to be no notes: they had a record in graph.json and their text
// under sources/, and what had been read and checked was known by parts of up
// to 48,000 characters. Here each becomes a note that keeps its id
// (cloud/NOTES.md), and what was known of a part is told of the passages in it.
// Nobody is asked anything, so this costs nothing, and later only the passages
// that somebody changes are read again.
//
// It runs before notes are used, until no old file is left; when it fails, the
// files are still listed and read as they were. Every step can be
// done again and leaves alone what is done, and a file's old record goes last,
// so it doesn't matter where it stops. A file that is being read or checked
// has to wait until that is over: the worker may be one from before.
import type { Claim } from "../schema/knowledge";
import { atWork, type Proposition, type Provenance, type Source } from "../schema/graph";
import { isImported, noteOrigin, type Note } from "../schema/notes";
import type { Checks, ChecksDoc, NoteEntry } from "./checks";
import { documentParts, fingerprint, partId, type createExtraction } from "./extract";
import type { createGraph, GraphDoc } from "./graph";
import { sourceNow } from "./jobs";
import { entryOf, inLanes, publicSummary, type IndexEntry, type Notes } from "./notes";
import { notePassages, passagesOf, type Passage } from "./passages";
import { locate } from "./quotes";
import { splitFront } from "../editor/front";

/** So many at once, and no new ones after a while: the rest is moved with the next request. */
const CHUNK = 40;
const RUN_FOR_MS = 8_000;

/** What was read or checked as one: a part of a file, or a passage as passages were cut before. `key` is its name in what has been read. */
type Part = { key: string; id: string; inside: Passage[] };
/** `held`: for each paragraph of a passage, the parts that have it. */
export type Plan = { id: string; /** Written here: what isn't known of it is left to its reader. */ written?: boolean; passages: Passage[]; parts: Map<string, Part>; held: Map<string, string[][]> };

const squash = (text: string) => text.replace(/\s+/g, "");
/** Which of the note's passages each of its old parts holds. */
export function planOf(id: string, text: string, old: { key: string; body: string }[]): Plan {
  const passages = notePassages(text);
  const words = old.map(({ key, body }) => ({ key, all: squash(body) }));
  // A long passage can have been cut, so each of its paragraphs is looked for.
  const held = new Map(
    passages.map((p) => [p.fp, p.body.split(/\n[ \t]*\n/).map(squash).filter(Boolean).map((piece) => words.filter(({ all }) => all.includes(piece)).map(({ key }) => key))]),
  );
  const parts = old.map(({ key }): Part => ({ key, id: partId(key), inside: passages.filter((p) => held.get(p.fp)!.some((keys) => keys.includes(key))) }));
  return { id, passages, held, parts: new Map(parts.map((p) => [p.id, p])) };
}
const partsOfFile = (text: string) => documentParts(text).map((p) => ({ key: p.fp, body: p.body }));
/** Properties were part of the first passage. */
const passagesBefore = (text: string) => passagesOf(text).map((p) => ({ key: p.fp, body: p.body }));

/** What has been read: a passage when all of its words have. With `rest`, the others are left until somebody asks. */
export function coveredBy({ passages, held }: Plan, covered: Record<string, string> = {}, { all, rest }: { all?: string; rest?: boolean } = {}) {
  const now = { ...covered };
  for (const p of passages) {
    if (Object.hasOwn(covered, p.fp) && covered[p.fp]) continue;
    const read = held.get(p.fp)!.every((keys) => keys.some((key) => covered[key])) ? covered[held.get(p.fp)![0].find((key) => covered[key])!] : all;
    if (read) now[p.fp] = read;
    else if (rest) now[p.fp] ??= "";
  }
  return now;
}
/** What has been checked. A claim goes to the passage with its words. */
export function checkedBy({ passages, parts }: Plan, entry: NoteEntry | undefined, rest: boolean): NoteEntry["passages"] {
  const now: NoteEntry["passages"] = {};
  const put = (fp: string, at: string, claims: Claim[]) => {
    const known = now[fp]?.claims ?? [];
    now[fp] = { at, claims: [...known, ...claims.filter((c) => !known.some((k) => k.id === c.id))] };
  };
  const own = new Set(passages.map((p) => p.fp));
  for (const [id, { at, claims, left }] of Object.entries(entry?.passages ?? {})) {
    const part = own.has(id) ? undefined : parts.get(id);
    if (left && !now[id]) now[id] = { at, claims, left };
    else if (!part?.inside.length) put(id, at, claims);
    else {
      for (const p of part.inside) put(p.fp, at, []);
      for (const c of claims) {
        const start = c.quote.trim().split(/\s+/).slice(0, 6).join(" ");
        const at_ = part.inside.find((p) => locate(p.body, c.quote) === c.quote) ?? part.inside.find((p) => locate(p.body, start)) ?? part.inside[0];
        put(at_.fp, at, [c]);
      }
    }
  }
  if (rest) for (const p of passages) now[p.fp] ??= { at: "", claims: [], left: true };
  return now;
}

/** Where each proposition of a note comes from now. */
function placing({ id, written, passages, parts }: Plan, entry: Pick<NoteEntry, "passages"> | undefined) {
  const origin = noteOrigin(id);
  const own = new Set(passages.map((p) => p.fp));
  // Only by words that are there: a claim can also have been put somewhere because it had to go somewhere.
  const claimed = new Map<string, Set<string>>();
  for (const q of passages)
    for (const c of entry?.passages[q.fp]?.claims ?? [])
      if (locate(q.body, c.quote)) for (const node of c.propositions) claimed.set(node, (claimed.get(node) ?? new Set()).add(q.fp));
  /**
   * The passages that are known to say it: those with the claims that made it,
   * or the only one there was. None otherwise, however alike the words are: when
   * a passage changes, what is tied to it can go, so a guess could lose something.
   */
  function saying(node: Pick<Proposition, "id">, p: Provenance): Passage[] {
    const part = p.part === undefined ? undefined : parts.get(p.part);
    // From words that the note no longer has.
    if (p.part !== undefined && !part) return [];
    const held = part?.inside ?? passages;
    const onPage = p.page ? held.filter((q) => q.page === p.page) : [];
    const among = onPage.length ? onPage : held;
    const known = among.filter((q) => claimed.get(node.id)?.has(q.fp));
    return known.length || !part || held.length > 1 ? known : held;
  }
  const moved = (p: Provenance) => p.source === origin && !(p.part !== undefined && own.has(p.part)) && (!written || parts.has(p.part ?? ""));
  /** Without a passage it stays with the note as a whole, and only goes with it. */
  const from = (p: Provenance, said: Passage[]): Provenance[] => {
    const { part: _, ...rest } = p;
    return said.length ? said.map((q) => ({ ...rest, part: q.fp, ...(q.page ? { page: q.page } : {}) })) : [rest];
  };
  return { moved, saying, from };
}
const key = (p: Provenance) => [p.source, p.messageId, p.part, p.how, p.page].join("\n");
const once = (all: Provenance[]) => [...new Map(all.map((p) => [key(p), p])).values()];
/** The graph with these notes' propositions tied to passages, and without the records of files. */
export function tied(doc: GraphDoc, plans: Plan[], checks: Record<string, Pick<NoteEntry, "passages">>): GraphDoc {
  const by = new Map(plans.map((plan) => [noteOrigin(plan.id), placing(plan, checks[plan.id])]));
  const nodes = { ...doc.nodes };
  const chains = { ...doc.chains };
  for (const node of Object.values(nodes)) {
    if (!node.provenance.some((p) => by.get(p.source)?.moved(p))) continue;
    const provenance = node.provenance.flatMap((p) => {
      const at = by.get(p.source);
      return at?.moved(p) ? at.from(p, at.saying(node, p)) : [p];
    });
    nodes[node.id] = { ...node, provenance: once(provenance) };
  }
  for (const chain of Object.values(chains)) {
    if (!chain.provenance.some((p) => by.get(p.source)?.moved(p))) continue;
    const provenance = chain.provenance.flatMap((p) => {
      const at = by.get(p.source);
      if (!at?.moved(p)) return [p];
      const said = [...chain.premises, chain.conclusion].flatMap((id) => (doc.nodes[id] ? [at.saying(doc.nodes[id], p)] : []));
      // An argument may stand in any passage its propositions are in.
      return at.from(p, said.every((s) => s.length) ? [...new Set(said.flat())] : []);
    });
    chains[chain.id] = { ...chain, provenance: once(provenance) };
  }
  const gone = new Set(plans.map((p) => p.id));
  return { ...doc, nodes, chains, sources: Object.fromEntries(Object.entries(doc.sources).filter(([id]) => !gone.has(id))) };
}

/** Being read, or about to be: the reader goes on where that had come to. */
const open = ({ status }: Source) => status === "queued" || status === "extracting";
/** A file from before, as a list shows it. */
const waiting = (s: Source): IndexEntry => ({
  id: s.id,
  name: s.name,
  createdAt: s.importedAt,
  updatedAt: s.importedAt,
  chars: s.chars,
  file: { path: s.path, importedAt: s.importedAt, ...(s.pdf ? { pdf: s.pdf } : {}) },
  rev: 1,
  waiting: true,
});
const MISSING = "The imported text is missing. Import the file again.";

/** The notes, of which files from before are some. */
export function withOldFiles({
  notes,
  graph,
  checks,
  extraction,
  now = () => new Date(),
}: {
  notes: Notes;
  graph: Pick<ReturnType<typeof createGraph>, "read" | "update" | "sourceText" | "jobs">;
  checks: Pick<Checks, "update" | "read">;
  extraction: Pick<ReturnType<typeof createExtraction>, "cover">;
  now?: () => Date | number;
}): Notes & { moveFiles: typeof moveFiles; prepare: typeof prepare } {
  async function moveSome(account: string, sources: Source[]) {
    const files: { source: Source; text: string; plan: Plan }[] = [];
    await inLanes(sources, async (source) => {
      const text = await graph.sourceText(account, source.id);
      files.push({
        source: text === null ? { ...source, status: source.stats?.propositions ? "partial" : "failed", error: MISSING } : source,
        text: text ?? "",
        plan: planOf(source.id, text ?? "", partsOfFile(text ?? "")),
      });
    });
    await extraction.cover(account, (doc) => {
      for (const { source, plan } of files)
        doc.sources[plan.id] = coveredBy(plan, doc.sources[plan.id], { rest: !open(source), ...(source.status === "done" ? { all: source.importedAt } : {}) });
    });
    const { notes: known } = await checks.update(account, (doc): ChecksDoc => {
      const entries = { ...doc.notes };
      for (const { source, plan } of files) {
        const entry = entries[plan.id];
        const done = source.status === "done";
        entries[plan.id] = {
          ...entry,
          ...(entry?.read || open(source) ? {} : { read: { rev: 1, state: done ? "done" : "failed", at: source.importedAt, ...(done || !source.error ? {} : { error: source.error }) } }),
          passages: checkedBy(plan, entry, !open(source)),
        };
      }
      return { ...doc, notes: entries };
    });
    // Another request may have moved one by now, and the person deleted it.
    const left = (await graph.read(account)).sources;
    await notes.importAll(
      account,
      files.filter(({ source }) => left[source.id]).map(({ source: s, text }) => ({
        id: s.id,
        title: s.name.slice(0, 200),
        text,
        file: { path: s.path, importedAt: s.importedAt, hash: fingerprint(text), ...(s.pdf ? { pdf: s.pdf } : {}) },
      })),
    );
    await graph.update(account, (doc) => tied(doc, files.map((f) => f.plan), known));
  }
  /** Notes that were written here have no old record, but their list says less than it does now, and their properties were read as words. */
  async function renew(account: string) {
    const all: Note[] = [];
    await inLanes((await notes.index(account)).filter((n) => !n.file), async ({ id }) => {
      const note = await notes.get(account, id);
      if (note) all.push(note);
    });
    const plans = all.filter((n) => splitFront(n.text).front).map((n) => ({ ...planOf(n.id, n.text, passagesBefore(n.text)), written: true }));
    if (plans.length) {
      await extraction.cover(account, (doc) => {
        for (const plan of plans) if (doc.sources[plan.id]) doc.sources[plan.id] = coveredBy(plan, doc.sources[plan.id]);
      });
      const { notes: known } = await checks.update(account, (doc) => ({
        ...doc,
        notes: { ...doc.notes, ...Object.fromEntries(plans.flatMap((plan) => (doc.notes[plan.id] ? [[plan.id, { ...doc.notes[plan.id], passages: checkedBy(plan, doc.notes[plan.id], false) }]] : []))) },
      }));
      await graph.update(account, (doc) => tied(doc, plans, known));
    }
    return all;
  }
  const done = new Set<string>();
  /** Resolves to the files that still have to wait. `asked`: one that mustn't. */
  async function moveFiles(account: string, asked?: string): Promise<Source[]> {
    const [{ sources }, jobs] = await Promise.all([graph.read(account), graph.jobs.list(account)]);
    const at = new Date(now()).getTime();
    const busy = new Set(jobs.filter(atWork).map((j) => j.target));
    const chosen = Object.values(sources)
      .map((s) => sourceNow(s, jobs, at))
      .filter((s) => (asked === undefined ? !busy.has(s.id) && !open(s) : s.id === asked));
    const until = Date.now() + RUN_FOR_MS;
    for (let i = 0; i < chosen.length && Date.now() < until; i += CHUNK) await moveSome(account, chosen.slice(i, i + CHUNK));
    const rest = Object.values(chosen.length ? (await graph.read(account)).sources : sources);
    if (rest.length) done.delete(account);
    return rest;
  }
  /** Moves what is left, and remembers when nothing is. */
  async function ready(account: string): Promise<Source[]> {
    if (done.has(account)) return [];
    const { moved, renewed } = await notes.readIndex(account);
    if (!renewed) await notes.enter(account, (await renew(account)).map(entryOf), { same: true, renewed: true });
    if (!moved) {
      const rest = await moveFiles(account);
      if (rest.length) return rest;
      await notes.enter(account, [], { moved: true });
    }
    done.add(account);
    return [];
  }
  /** For those who only look: what couldn't be moved is shown as it was. */
  const looked = (account: string) =>
    ready(account).catch(async (e) => {
      console.error("move files", e?.name, e?.message);
      return Object.values((await graph.read(account)).sources);
    });
  /** Before one of them is changed. */
  async function settle(account: string, id: unknown) {
    if (typeof id !== "string" || done.has(account)) return;
    if (!(await ready(account)).some((s) => s.id === id)) return;
    // Only a worker from before leaves an old file where it was while it runs. It would write over what is moved.
    if ((await graph.jobs.list(account)).some((j) => j.target === id && j.state === "running")) throw Error("This file is still being read. Retry shortly.");
    await moveFiles(account, id);
  }
  /** Before a worker reads or checks one: it goes by passages, which an old file doesn't have. */
  async function prepare(account: string, id: string) {
    if (isImported(id)) await moveFiles(account, id);
    await ready(account);
  }
  const index = async (account: string) => {
    const rest = await looked(account);
    const known = await notes.index(account);
    const ids = new Set(known.map((n) => n.id));
    return [...known, ...rest.filter((s) => !ids.has(s.id)).map(waiting)];
  };
  return {
    ...notes,
    moveFiles,
    prepare,
    index,
    list: async (account) => (await index(account)).map(publicSummary),
    async get(account, id) {
      const note = await notes.get(account, id);
      if (note || typeof id !== "string" || done.has(account)) return note;
      const source = (await looked(account)).find((s) => s.id === id);
      if (!source) return notes.get(account, id);
      const text = (await graph.sourceText(account, id)) ?? "";
      const { file } = waiting(source);
      return { id, title: source.name.slice(0, 200), text, createdAt: source.importedAt, updatedAt: source.importedAt, rev: 1, file: { ...file!, hash: fingerprint(text) } };
    },
    async save(account, input, options) {
      await settle(account, (input as { id?: unknown })?.id);
      return notes.save(account, input, options);
    },
    async importAll(account, files) {
      for (const { id } of files) await settle(account, id);
      return notes.importAll(account, files);
    },
    async remove(account, id) {
      if (typeof id === "string" && isImported(id) && !done.has(account)) await moveFiles(account, id);
      return notes.remove(account, id);
    },
  };
}
export type NotesAndFiles = ReturnType<typeof withOldFiles>;
