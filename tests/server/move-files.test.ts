// Files from before notes were of one kind become notes: nothing is lost,
// nobody is asked anything, and it can stop anywhere and run again.
import { beforeEach, expect, test, vi } from "vitest";
import { pageMark } from "../../lib/pdf/pages";
import type { Job, Source } from "../../lib/schema/graph";
import type { Claim } from "../../lib/schema/knowledge";
import { claimId } from "../../lib/server/checks";
import { documentParts, fingerprint, partId } from "../../lib/server/extract";
import { fakeS3, fakeSign, fakeVectors } from "../../lib/server/fakes";
import { notePassages } from "../../lib/server/passages";
import { services, useClients } from "../../lib/server/services";
import { worker } from "../../lib/server/worker";
import { notesRequest } from "./lambda";

const account = "ab".repeat(32);
const NOW = Date.parse("2026-12-27T12:00:00.000Z");
const HOUR = 3600_000;
const OLD = new Date(NOW - 48 * HOUR).toISOString();
const LATELY = new Date(NOW - HOUR).toISOString();
let queued: { account: string; job: Job }[] = [];
let calls: any[] = [];
let script: any[] = [];
let s3 = fakeS3();
/** Counts down with every write; at 0 the storage fails. */
let writes = Infinity;
const claude = {
  beta: {
    messages: {
      stream(params: any) {
        calls.push(structuredClone(params));
        const step = script.shift();
        return {
          on: () => {},
          async finalMessage() {
            if (!step) throw Error("Nobody should be asked");
            return { usage: { input_tokens: 10, output_tokens: 10 }, stop_reason: "tool_use", ...step };
          },
        };
      },
    },
  },
};
const tool = (name: string, input: unknown) => ({ content: [{ type: "tool_use", id: "tu_1", name, input }] });
/** A server that has just started, on the same storage. */
function restart() {
  const storage = {
    send: async (command: any) => {
      if (/^(Put|Delete)/.test(command.constructor.name) && writes-- <= 0) throw Error("Stopped");
      return s3.send(command);
    },
  };
  useClients({ s3: storage as any, vectors: fakeVectors() as any, sign: fakeSign("https://storage.test"), ai: claude as any, enqueue: async (account: string, job: Job) => void queued.push({ account, job }) });
}
const post = async (path: string, input: unknown = {}) => {
  const { statusCode, body } = await notesRequest(path, account, input);
  return { status: statusCode, body: JSON.parse(body) };
};
const work = async () => {
  while (queued.length) await worker(queued.shift());
};

beforeEach(() => {
  vi.stubEnv("VAULT_BUCKET", "kettle-test-only");
  vi.stubEnv("VECTOR_BUCKET", "kettle-test-vectors");
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  [queued, calls, script, s3, writes] = [[], [], [], fakeS3(), Infinity];
  restart();
});

const idOf = (path: string) => "src_" + fingerprint(path).slice(0, 16);
const claim = (quote: string, more: Partial<Claim> = {}): Claim => ({ id: claimId(quote), quote, verdict: "holds", reason: "", checkedAt: OLD, propositions: [], ...more });
const MITOSIS = "Mitosis makes two identical diploid cells.";
const MEIOSIS = "Meiosis makes four different haploid cells.";
const OHM = "The current through a resistor is its voltage divided by its resistance.";
const WARM = "Resistors get warm.";
const TIDES = "Tides come mostly from the pull of the Moon.";
const filler = (word: string) => Array.from({ length: 60 }, (_, i) => `${word} ${i} ` + "and so on it goes ".repeat(35)).join("\n\n");
type Says = { statement: string; quote?: string; page?: number; noPart?: boolean };
type File = {
  path: string;
  text: string | null;
  status: Source["status"];
  importedAt?: string;
  error?: string;
  pdf?: Source["pdf"];
  says?: Says[];
  /** Which of its parts have been read, and which have been checked. */
  read?: number[];
  checked?: number[];
  claims?: Claim[];
};
const files: Record<string, File> = {
  done: {
    path: "Bio/Cells.md",
    text: `---\ntags: [biology, cells/division]\nsource: a book\n---\n\n# Cells\n\n${MITOSIS}\n\n## Gametes\n\n${MEIOSIS}\n\nPlants have six kingdoms. See [[Resistors]].\n`,
    status: "done",
    says: [{ statement: MITOSIS }, { statement: MEIOSIS }],
    read: [0],
    checked: [0],
    claims: [claim(MITOSIS), claim("Plants have six kingdoms.", { verdict: "disputed", reason: "No.", dismissedAt: OLD }), claim(MEIOSIS, { verdict: "disputed", reason: "Hm." })],
  },
  unchecked: { path: "Resistors.md", text: `${OHM}\n\n${WARM}`, status: "done", says: [{ statement: OHM }, { statement: WARM }], read: [0] },
  long: {
    path: "Long.md",
    text: `${TIDES}\n\n${filler("alpha")}\n\n${filler("beta")}\n\nThe last words are about basalt.`,
    status: "partial",
    error: "1 of 2 parts could not be read.",
    says: [{ statement: TIDES }],
    read: [0],
    checked: [0],
    claims: [claim(TIDES)],
  },
  failed: { path: "Failed.md", text: "Glass is an amorphous solid.", status: "failed", error: "The service was busy." },
  queued: { path: "Queued.md", text: "Copper conducts heat well.", status: "queued", importedAt: LATELY },
  reading: { path: "Reading.md", text: `${filler("gamma")}\n\n${filler("delta")}`, status: "extracting", importedAt: LATELY, read: [0], says: [{ statement: "Gamma goes on." }] },
  missing: { path: "Missing.md", text: null, status: "done", says: [{ statement: "Granite is an igneous rock." }], read: [] },
  pdf: {
    path: "Waves.pdf",
    text: `${pageMark(3)}\n\nSound is a pressure wave.\n\n${pageMark(20)}\n\nLight needs no medium.\n`,
    status: "done",
    pdf: { hash: "0f".repeat(32), pages: 30 },
    says: [{ statement: "Sound is a pressure wave.", page: 3 }, { statement: "Light needs no medium.", page: 20 }],
    read: [0, 1],
    checked: [0, 1],
    claims: [claim("Light needs no medium.", { page: 20 })],
  },
  // From before it was kept which part said something, and imported again with other words since.
  ancient: { path: "Ancient.md", text: "Iron rusts in damp air.\n\nZinc protects it.", status: "done", says: [{ statement: "Iron rusts in damp air.", noPart: true }, { statement: "Tin melts at 232 °C.", quote: "gone" }], read: [0] },
  empty: { path: "Empty.md", text: "", status: "done" },
};
const written = "note_AbcdefGhij12";
const WRITTEN = `---\ntags: rocks\n---\nMarble is a metamorphic rock.\n\nSlate splits into sheets.`;

/** Stores everything as the server did before. */
async function store() {
  const { graph, extraction, checks } = services();
  const nodes: Record<string, string> = {};
  for (const [name, f] of Object.entries(files)) {
    const id = idOf(f.path);
    if (f.text !== null) await graph.putSourceText(account, id, f.text);
    const parts = documentParts(f.text ?? "");
    const importedAt = f.importedAt ?? OLD;
    await graph.upsertSource(account, {
      id, name: f.path.split("/").at(-1)!.replace(/\.\w+$/, ""), path: f.path, chars: f.text?.length ?? 0, importedAt, status: f.status,
      ...(f.error ? { error: f.error } : {}), ...(f.pdf ? { pdf: f.pdf } : {}), ...(f.says ? { stats: { propositions: f.says.length, chains: 0, linked: 0 } } : {}),
    });
    const partFor = (s: Says) => (s.noPart ? undefined : partId(s.quote ? fingerprint(s.quote) : (parts.find((p) => p.body.includes(s.statement)) ?? parts[0] ?? { fp: fingerprint("lost") }).fp));
    const said = (f.says ?? []).map((s, i) => ({ id: "p" + i, name: s.statement.slice(0, 20), statement: s.statement, part: partFor(s), page: s.page }));
    if (said.length)
      await graph.merge(account, { origin: { source: "src:" + id }, propositions: said, chains: name === "done" || name === "unchecked" ? [{ premises: ["p0"], conclusion: "p1", part: said[0].part }] : [] });
    for (const n of Object.values((await graph.read(account)).nodes)) nodes[n.statement] = n.id;
    if (f.read) await extraction.cover(account, (doc) => void (doc.sources[id] = Object.fromEntries(f.read!.map((i) => [parts[i].fp, importedAt]))));
    if (f.checked) {
      const found = Object.fromEntries(f.checked.map((i) => [partId(parts[i].fp), (f.claims ?? []).filter((c) => parts[i].body.includes(c.quote)).map((c) => ({ ...c, propositions: nodes[c.quote] ? [nodes[c.quote]] : [] }))]));
      await checks.store(account, id, found, new Set(parts.map((p) => partId(p.fp))));
      await checks.progress(account, id, "check", { state: "done" });
    }
  }
  // The same is also known from an answer.
  await graph.merge(account, { origin: { source: "chat:c_1" }, propositions: [{ id: "p1", name: "Mitosis", statement: MITOSIS, messageId: "m_1" }] });
  await graph.jobs.add(account, { kind: "source", target: idOf(files.queued.path) });

  // A note that was written here, whose properties were part of its first passage.
  const first = partId(fingerprint("---\ntags: rocks\n---\nMarble is a metamorphic rock."));
  const second = partId(fingerprint("Slate splits into sheets."));
  const base = `v2/${account}/notes/`;
  s3.upload(base + written + ".json", JSON.stringify({ id: written, title: "Rocks", text: WRITTEN, createdAt: OLD, updatedAt: OLD, rev: 4 }));
  s3.upload(base + "index.json", JSON.stringify({ notes: [{ id: written, name: "Rocks", createdAt: OLD, updatedAt: OLD, chars: WRITTEN.length, rev: 4 }] }));
  await graph.merge(account, { origin: { source: "note:" + written }, propositions: [{ id: "p1", name: "Marble", statement: "Marble is a metamorphic rock.", part: first }, { id: "p2", name: "Old words", statement: "Chalk is soft.", part: "0123456789abcdef" }] });
  await extraction.cover(account, (doc) => void (doc.sources[written] = { [first]: OLD, [second]: OLD, "0123456789abcdef": OLD }));
  await checks.store(account, written, { [first]: [claim("Marble is a metamorphic rock.", { dismissedAt: OLD, verdict: "disputed", reason: "x" })], [second]: [] }, new Set([first, second]));
  await checks.progress(account, written, "read", { state: "done", rev: 4 });
}
/** Everything that is known, without the passages it is known by. */
async function known() {
  const { graph, checks } = services();
  const { nodes, chains } = await graph.read(account);
  const origins = (all: { provenance: any[] }) => [...new Set(all.provenance.map(({ source, messageId, how, page }) => JSON.stringify([source, messageId, how, page])))].sort();
  const { notes } = await checks.read(account);
  return {
    nodes: Object.values(nodes).map((n) => [n.id, n.name, n.statement, n.aliases, origins(n)]),
    chains: Object.values(chains).map((c) => [c.id, c.premises, c.conclusion, origins(c)]),
    claims: Object.fromEntries(Object.entries(notes).map(([id, e]) => [id, Object.values(e.passages).flatMap((p) => p.claims).sort((a, b) => a.id.localeCompare(b.id))]).filter(([, claims]) => claims.length)),
  };
}
/** All that is stored, for comparing one way there with another. */
const stored = () =>
  Object.fromEntries(
    [...s3.objects].filter(([key]) => !key.includes("/usage")).map(([key, { body }]) => {
      const raw = body.toString();
      const sorted = (_: string, v: any) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v);
      return [key, key.endsWith(".json") ? JSON.parse(JSON.stringify(JSON.parse(raw), sorted)) : raw];
    }).sort(),
  );
const partsOf = async (statement: string) => Object.values((await services().graph.read(account)).nodes).find((n) => n.statement === statement)!.provenance;
const WAIT = ["Queued.md", "Reading.md"];

test("files of every state become notes, and all that was known of them still is", async () => {
  await store();
  const before = await known();
  const snapshot = (await post("/v2/graph")).body;
  expect(await known()).toEqual(before);
  expect(calls).toEqual([]);
  expect(queued).toEqual([]);

  const { graph } = services();
  expect(Object.values((await graph.read(account)).sources).map((s) => s.path).sort()).toEqual(WAIT);
  const states = Object.fromEntries(snapshot.sources.map((s: Source) => [s.path, s.status]));
  expect(states).toEqual({
    "Bio/Cells.md": "done", "Resistors.md": "done", "Long.md": "partial", "Failed.md": "failed", "Queued.md": "queued", "Reading.md": "extracting",
    "Missing.md": "partial", "Waves.pdf": "done", "Ancient.md": "done", "Empty.md": "done",
  });
  expect(snapshot.notes).toMatchObject([{ id: written, name: "Rocks", tags: ["rocks"] }]);
  // Every text is there character by character, also of those that wait.
  for (const f of Object.values(files)) {
    const { body } = await post("/v2/notes/get", { id: idOf(f.path) });
    expect(body).toMatchObject({ id: idOf(f.path), text: f.text ?? "", rev: 1, file: { path: f.path, importedAt: f.importedAt ?? OLD, ...(f.pdf ? { pdf: f.pdf } : {}) } });
    expect((await post("/v2/graph/source", { id: idOf(f.path) })).body).toEqual({ text: f.text ?? "" });
  }
  const listed = (await post("/v2/notes")).body.notes;
  expect(listed).toHaveLength(Object.keys(files).length + 1);
  expect(listed.find((n: any) => n.path === "Bio/Cells.md")).toMatchObject({ name: "Cells", tags: ["biology", "cells/division"], links: ["Resistors"] });
});

test("what a file said is tied to the passages that say it", async () => {
  await store();
  await post("/v2/graph");
  const [mitosis, meiosis] = notePassages(files.done.text!);
  expect((await partsOf(MITOSIS)).map((p) => p.part)).toEqual([mitosis.fp, undefined]);
  expect((await partsOf(MEIOSIS)).map((p) => p.part)).toEqual([meiosis.fp]);
  const [sound, light] = notePassages(files.pdf.text!);
  expect(await partsOf("Sound is a pressure wave.")).toMatchObject([{ part: sound.fp, page: 3 }]);
  expect(await partsOf("Light needs no medium.")).toMatchObject([{ part: light.fp, page: 20 }]);
  // Where nobody can say which words it came from, it stays with the note as a whole.
  expect(await partsOf("Tin melts at 232 °C.")).toEqual([{ source: "src:" + idOf(files.ancient.path) }]);
  expect(await partsOf("Granite is an igneous rock.")).toEqual([{ source: "src:" + idOf(files.missing.path) }]);
  // A written note's old words are left to its next reading.
  expect(await partsOf("Marble is a metamorphic rock.")).toMatchObject([{ part: notePassages(WRITTEN)[0].fp }]);
  expect(await partsOf("Chalk is soft.")).toMatchObject([{ part: "0123456789abcdef" }]);
  const { notes } = await services().checks.read(account);
  expect(notes[idOf(files.done.path)].passages[meiosis.fp].claims).toMatchObject([{ quote: MEIOSIS }]);
});

test("wherever the move stops, starting again comes to the same end", async () => {
  await store();
  const initial = new Map(s3.objects);
  const before = await known();
  await post("/v2/graph");
  const whole = stored();
  // Again changes nothing.
  restart();
  await post("/v2/graph");
  expect(stored()).toEqual(whole);

  let stops = 0;
  for (; ; stops++) {
    s3.objects.clear();
    for (const [key, value] of initial) s3.objects.set(key, value);
    restart();
    writes = stops;
    const { status, body } = await post("/v2/graph");
    const reached = writes >= 0;
    writes = Infinity;
    if (!reached) {
      // Until then everything is still shown.
      expect(status).toBe(200);
      expect(body.sources).toHaveLength(Object.keys(files).length);
      expect((await known()).nodes).toEqual(before.nodes);
      expect((await known()).claims).toEqual(before.claims);
    }
    restart();
    await post("/v2/graph");
    expect(stored(), "stopped at write " + stops).toEqual(whole);
    if (reached) break;
  }
  expect(stops).toBeGreaterThan(12);
  expect(calls).toEqual([]);
}, 60_000);

test("an edit after the move stopped halfway is kept, with everything that was known", async () => {
  await store();
  const initial = new Map(s3.objects);
  const before = await known();
  const id = idOf(files.done.path);
  const text = files.done.text + "\nAdded.\n";
  for (let stops = 0, reached = false; !reached; stops++) {
    s3.objects.clear();
    for (const [key, value] of initial) s3.objects.set(key, value);
    restart();
    writes = stops;
    await post("/v2/graph");
    reached = writes >= 0;
    writes = Infinity;
    restart();
    expect((await post("/v2/notes/save", { id, title: "Cells", text, rev: 1 })).status).toBe(200);
    restart();
    await post("/v2/graph");
    expect((await post("/v2/notes/get", { id })).body).toMatchObject({ text, rev: 2 });
    expect((await post("/v2/notes/version", { id, rev: 1 })).body.text).toBe(files.done.text);
    expect(await known(), "stopped at write " + stops).toEqual(before);
  }
}, 60_000);

test("two servers that move the same files at once come to the same end", async () => {
  await store();
  const initial = new Map(s3.objects);
  await post("/v2/graph");
  const whole = stored();
  s3.objects.clear();
  for (const [key, value] of initial) s3.objects.set(key, value);
  restart();
  const one = services().overview;
  restart();
  await Promise.all([one(account), services().overview(account)]);
  expect(stored()).toEqual(whole);
});

test("after an edit only the changed passage is read and checked, and a file nobody checked isn't", async () => {
  await store();
  await post("/v2/graph");
  const id = idOf(files.done.path);
  const more = "Meiosis makes four different haploid cells, the gametes.";
  await post("/v2/notes/save", { id, title: "Cells", text: files.done.text!.replace(MEIOSIS, more), rev: 1 });
  script = [
    tool("submit_findings", { propositions: [{ id: "p1", name: "Meiosis", statement: more, aliases: [], messageId: "s1" }], chains: [] }),
    tool("submit_links", { links: [] }),
    tool("submit_checks", { claims: [] }),
  ];
  await post("/v2/notes/read", { id });
  await work();
  expect(calls).toHaveLength(3);
  for (const i of [0, 2]) {
    const text = calls[i].messages[0].content[0].text as string;
    expect(text.match(/<passage /g)).toHaveLength(1);
    expect(text).toMatch(new RegExp(`<passage id="s1">[^]*${more}`));
  }
  const statements = Object.values((await services().graph.read(account)).nodes).map((n) => n.statement);
  expect(statements).toContain(MITOSIS);
  expect(statements).toContain(more);
  expect(statements).not.toContain(MEIOSIS);
  const checks = (await post("/v2/notes/checks", { id })).body;
  // The dismissed claim is still there and still dismissed.
  expect(checks.claims).toMatchObject([{ quote: MITOSIS }, { quote: "Plants have six kingdoms.", dismissedAt: OLD }]);
  // The words of the file are kept.
  const note = (await post("/v2/notes/get", { id })).body;
  expect(note.versions).toMatchObject([{ rev: 1 }]);
  expect((await post("/v2/notes/version", { id, rev: 1 })).body).toEqual({ title: "Cells", text: files.done.text });

  // An unread file is only read when somebody asks for it.
  calls = [];
  for (const f of [files.failed, files.unchecked, files.long]) await post("/v2/notes/read", { id: idOf(f.path) });
  await post("/v2/notes/read", { id: written });
  await work();
  expect(calls).toEqual([]);
  expect(Object.fromEntries((await post("/v2/graph")).body.sources.map((s: Source) => [s.path, s.status]))).toMatchObject({ "Failed.md": "failed", "Resistors.md": "done", "Long.md": "partial" });
  script = [tool("submit_findings", { propositions: [], chains: [] }), tool("submit_checks", { claims: [] })];
  await post("/v2/notes/read", { id: idOf(files.failed.path), all: true });
  await work();
  expect(calls).toHaveLength(2);
  expect((await post("/v2/graph")).body.sources.find((s: Source) => s.path === "Failed.md").status).toBe("done");
});

test("groups and answers stay with what a moved file says, and what an edit adds to it is sorted", async () => {
  await store();
  const { graph, groups, memory } = services();
  const path = `v2/${account}/graph/groups.json`;
  const idOfStatement = async (statement: string) => Object.values((await graph.read(account)).nodes).find((n) => n.statement === statement)!.id;
  const [mitosis, meiosis] = [await idOfStatement(MITOSIS), await idOfStatement(MEIOSIS)];
  const topic = { id: "g_abcdefghijkl", name: "Cells", color: "#62bbad", members: [mitosis, meiosis], judged: Object.keys((await graph.read(account)).nodes) };
  s3.upload(path, JSON.stringify({ version: 1, groups: [topic], gone: [] }));
  await memory.record(account, [{ node: mitosis, review: { chat: "c_Earlier00001", message: "m_1", at: OLD, grade: 1 } }]);

  expect((await post("/v2/graph")).body.groups).toMatchObject([{ name: "Cells", members: [mitosis, meiosis], sorted: true }]);
  expect(queued).toEqual([]);
  expect(JSON.parse(s3.objects.get(path)!.body.toString()).groups).toEqual([topic]);
  const practice = (await post("/v2/practice", { place: "touch" })).body;
  expect(practice.next[0]).toMatchObject({ name: MITOSIS.slice(0, 20), reason: { why: "missed" } });
  const id = idOf(files.done.path);
  // What the fact check disputes in it is not asked about.
  expect(practice.topics).toContainEqual({ key: "src:" + id, name: "Cells", pieces: 1, ready: 1 });
  expect(practice.topics).toContainEqual(expect.objectContaining({ key: "note:" + written, name: "Rocks" }));

  const more = "Crossing over mixes the genes of both parents.";
  await post("/v2/notes/save", { id, title: "Cells", text: files.done.text + "\n" + more + "\n", rev: 1 });
  script = [
    tool("submit_findings", { propositions: [{ id: "p1", name: "Crossing over", statement: more, aliases: [], messageId: "s1" }], chains: [] }),
    tool("submit_links", { links: [] }),
  ];
  await post("/v2/notes/settings", { facts: false });
  await post("/v2/notes/read", { id });
  await worker(queued.shift());
  expect(queued).toMatchObject([{ job: { kind: "groups", target: "sort" } }]);
  script = [tool("submit_sorting", { topics: [{ topic: "t1", members: ["p1"] }] })];
  await work();
  expect((await groups.view(account))[0].members).toEqual([mitosis, meiosis, await idOfStatement(more)]);
});

test("what no claim places in a passage stays in the graph whichever passage is edited", async () => {
  await store();
  await post("/v2/graph");
  const { path, text } = files.unchecked;
  const id = idOf(path);
  const chains = async () => (await known()).chains.filter((c) => JSON.stringify(c).includes("src:" + id));
  expect(await chains()).toHaveLength(1);
  await post("/v2/notes/save", { id, title: "Resistors", text: text!.replace(OHM, "Something else."), rev: 1 });
  script = [tool("submit_findings", { propositions: [], chains: [] }), tool("submit_checks", { claims: [] })];
  await post("/v2/notes/read", { id });
  await work();
  expect(calls).toHaveLength(2);
  // The words were the same, but nobody ever said that this is where it came from.
  expect(await partsOf(OHM)).toEqual([{ source: "src:" + id }]);
  expect(await chains()).toHaveLength(1);
});

test("a file whose reading was under way goes on where it was, as a note", async () => {
  await store();
  await post("/v2/graph");
  const id = idOf(files.reading.path);
  // Its job waited in the queue while the server was replaced.
  script = [tool("submit_findings", { propositions: [], chains: [] }), tool("submit_checks", { claims: [] }), tool("submit_checks", { claims: [] })];
  await worker({ account, job: await services().graph.jobs.add(account, { kind: "source", target: id }) });
  expect(calls).toHaveLength(1);
  const text = calls[0].messages[0].content[0].text as string;
  const readBefore = documentParts(files.reading.text!)[0].body;
  for (const [, passage] of text.matchAll(/<passage id="s\d+">[^]*?<text>\n?([^]*?)\n?<\/text>/g)) expect(readBefore).not.toContain(passage);
  expect((await services().graph.read(account)).sources).not.toHaveProperty(id);
  expect(await partsOf("Gamma goes on.")).toMatchObject([{ source: "src:" + id }]);
});

test("one that stopped without a word is moved once that is certain, and one that is saved or deleted at once", async () => {
  await store();
  await post("/v2/graph");
  const [q, r] = [idOf(files.queued.path), idOf(files.reading.path)];
  expect((await post("/v2/notes/save", { id: q, title: "Queued", text: "Copper conducts heat very well.", rev: 1 })).body).toMatchObject({ rev: 2 });
  expect(Object.keys((await services().graph.read(account)).sources)).toEqual([r]);
  vi.setSystemTime(NOW + 4 * HOUR);
  restart();
  const sources = (await post("/v2/graph")).body.sources;
  expect(sources.find((s: Source) => s.id === r)).toMatchObject({ status: "partial", error: expect.stringMatching(/stopped/) });
  expect((await services().graph.read(account)).sources).toEqual({});
});

test("a file under an old worker's hands isn't changed until that is over", async () => {
  await store();
  const id = idOf(files.queued.path);
  const { graph } = services();
  await graph.jobs.update(account, (await graph.jobs.list(account))[0].id, { state: "running" });
  expect((await post("/v2/notes/save", { id, title: "Queued", text: "Else.", rev: 1 })).status).toBe(503);
  expect((await graph.read(account)).sources).toHaveProperty(id);
  vi.setSystemTime(NOW + HOUR);
  expect((await post("/v2/notes/save", { id, title: "Queued", text: "Else.", rev: 1 })).status).toBe(200);
});

test("deleting a moved file takes its old text, its claims and what only it said", async () => {
  await store();
  await post("/v2/graph");
  const id = idOf(files.done.path);
  expect((await post("/v2/notes/delete", { id })).status).toBe(200);
  expect([...s3.objects.keys()].filter((key) => key.includes(id))).toEqual([]);
  const { nodes } = await services().graph.read(account);
  const left = Object.values(nodes).map((n) => n.statement);
  expect(left).toContain(MITOSIS);
  expect(left).not.toContain(MEIOSIS);
  expect(JSON.stringify(nodes)).not.toContain(id);
  expect((await post("/v2/notes/checks", { id })).body).toEqual({ claims: [] });
  restart();
  expect((await post("/v2/graph")).body.sources.map((s: Source) => s.id)).not.toContain(id);
});

test("a file that an old server imports during a deployment is moved with the next look at the graph", async () => {
  await post("/v2/graph");
  const { graph } = services();
  const id = idOf("Late.md");
  await graph.putSourceText(account, id, "Lead is heavy.");
  await graph.upsertSource(account, { id, name: "Late", path: "Late.md", chars: 14, importedAt: LATELY, status: "done" });
  expect((await post("/v2/graph")).body.sources).toMatchObject([{ id, status: "done" }]);
  expect((await graph.read(account)).sources).toEqual({});
  expect((await post("/v2/notes/get", { id })).body.text).toBe("Lead is heavy.");
});
