import { createHash } from "node:crypto";
import { pageAt } from "../../lib/pdf/pages";
import { aliasesOf, propertyOf, splitFront } from "../../lib/editor/front";
import { retag, scan } from "../../lib/editor/scan";
import { apply } from "../../lib/database/change";
import { isImported, noteName } from "../../lib/schema/notes";
import { firstAccent } from "../../lib/speech/languages";
import { changeWords, checkOf, listOf, metWords } from "./writing";
import { nothing, opening, review, reviewRoutes } from "./review";

// The mock account behind the browser tests: chats, a small graph about primes,
// one source, every route in cloud/GRAPH.md and the chat stream.
//
// `seed()` makes an account's data (`db`); tests read and change it directly.
// A test that needs another route or reply passes `routes` or `reply` to
// `open` (app.mjs) instead of adding a case here.

/** The id the server gives the user in next-site.ts. */
export const account = createHash("sha256").update("kettle:test-user").digest("hex");
const primesText = `# Prime numbers

A **prime** has exactly two divisors: 1 and itself.

## Euclid’s argument

1. Take any finite list of primes $p_1, \\dots, p_n$.
2. Look at $N = p_1 p_2 \\cdots p_n + 1$.
3. Dividing $N$ by any prime on the list leaves 1, so its prime factors are new.

So no finite list holds every prime.
`;
/** One written note. */
export const written = (o = {}) => ({
  id: "note_Seed00000001",
  title: "Why I like primes",
  text: "They are the **atoms** of arithmetic.\n\n- Every number is a product of primes\n- Only one way: $12 = 2^2 \\cdot 3$",
  createdAt: iso(server.now() - 3 * 86400e3),
  updatedAt: iso(server.now() - 3 * 86400e3),
  rev: 3,
  ...o,
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The time the mock server gives things; the pictures (visual.spec.ts) fix it. */
export const server = { now: () => Date.now() };
export const iso = (t = server.now()) => new Date(t).toISOString();
export const sourceId = (path) => "src_" + createHash("sha256").update(path).digest("hex").slice(0, 16);

/** An account's data. `empty` leaves out the chats, graph and source. */
export function seed({ empty = false } = {}) {
  const midnight = new Date(server.now());
  midnight.setHours(0, 0, 0, 0);
  const yesterday = iso(midnight.getTime() - 12 * 3600e3);
  const older = iso(server.now() - 12 * 86400e3);
  const primes = sourceId("Maths/Primes.md");
  const S = { source: "src:" + primes };
  const C = { source: "chat:c_PrimeSeed001", messageId: "m_seed2" };
  const node = (id, name, statement, provenance, aliases = []) => ({
    id,
    name,
    statement,
    aliases,
    createdAt: older,
    provenance,
  });
  const chain = (id, premises, conclusion) => ({
    id,
    premises,
    conclusion,
    createdAt: older,
    provenance: [S],
  });
  return {
    nodes: empty
      ? []
      : [
          node(
            "n_InfPrimes001",
            "Infinitely many primes",
            "There are infinitely many prime numbers.",
            [S, C],
            ["Euclid’s theorem", "No largest prime"],
          ),
          node("n_FiniteList01", "Finite list assumption", "Suppose the primes form a finite list p₁, …, pₙ.", [S]),
          node(
            "n_ProductOne01",
            "Product plus one",
            "N = p₁ × … × pₙ + 1 leaves remainder 1 when divided by each listed prime.",
            [S],
          ),
          node(
            "n_PrimeFactor1",
            "Every number has a prime factor",
            "Every integer greater than 1 has at least one prime factor.",
            [S, C],
          ),
          node("n_NewPrime0001", "An unlisted prime exists", "Some prime factor of N is missing from the list.", [S]),
          node("n_TwinPrimes01", "Twin primes", "Twin primes are pairs of primes that differ by 2, such as 11 and 13.", [C]),
        ],
    chains: empty
      ? []
      : [
          chain("arg_ProductOne01", ["n_FiniteList01"], "n_ProductOne01"),
          chain("arg_NewPrime0001", ["n_PrimeFactor1", "n_ProductOne01"], "n_NewPrime0001"),
          chain("arg_Infinite0001", ["n_FiniteList01", "n_NewPrime0001"], "n_InfPrimes001"),
        ],
    sources: empty
      ? []
      : [
          {
            id: primes,
            name: "Primes.md",
            path: "Maths/Primes.md",
            chars: 1840,
            importedAt: older,
            status: "done",
            stats: { propositions: 5, chains: 3, linked: 0 },
          },
        ],
    jobs: [],
    groups: [],
    /** Who belongs to a topic, by its name in lower case, once it was sorted. */
    belongs: {},
    /** The topics that an agent finds. */
    topics: [],
    chats: empty
      ? []
      : [
          {
            id: "c_PrimeSeed001",
            title: "Prime numbers",
            createdAt: yesterday,
            updatedAt: yesterday,
            messages: [
              {
                id: "m_seed1",
                role: "user",
                text: "What makes a number prime?",
                at: yesterday,
              },
              {
                id: "m_seed2",
                role: "assistant",
                text: "A prime has exactly two divisors: 1 and itself. [[n_PrimeFactor1]], and there is no largest prime: [[n_InfPrimes001]].",
                at: yesterday,
                steps: [
                  {
                    tool: "search_graph",
                    label: "Searched your graph",
                    detail: "prime",
                  },
                ],
                usd: 0.004,
              },
            ],
          },
          {
            id: "c_GraphTheory1",
            title: "Graph theory basics",
            createdAt: older,
            updatedAt: older,
            messages: [
              {
                id: "m_old1",
                role: "user",
                text: "What is a graph?",
                at: older,
              },
              {
                id: "m_old2",
                role: "assistant",
                text: "A set of vertices joined by edges.",
                at: older,
              },
            ],
          },
        ],
    /** Notes, as `Note` in lib/schema/notes.ts. An imported one is made from its
        source until something changes it (`noteOf`). */
    notes: [],
    /** The text of earlier versions: { [id]: { [rev]: { title, text } } }. */
    versions: {},
    /** `Database` in lib/schema/database.ts, by id. */
    databases: {},
    /** Pictures and drawings in notes, as they were sent, by id. */
    pictures: {},
    /** What is known: `Recall` by proposition, `NoteChecks` by note, the switches in Settings (lib/schema/knowledge.ts). */
    recall: empty ? {} : { n_PrimeFactor1: { now: 0.82, testedAt: yesterday, last: 3, answers: 2 } },
    checks: {},
    checkSettings: { facts: true, web: true, lookups: true },
    /** Whether handwriting is read in conversations, what each look at it finds, and what was asked. */
    handwriting: { on: true, reads: [] as (string | null)[], asked: [] as any[] },
    /** How many pictures of the whiteboard and the calculator go with what is said. */
    moments: "usual",
    /** How far today's review is, and what was asked for with /v2/review/start (review.ts). */
    review: empty ? nothing(server.now()) : review(server.now()),
    reviews: [] as any[],
    /** `VoiceSettings` in lib/schema/voice.ts. */
    voices: {
      voice: "v_adam",
      voices: [
        { id: "v_adam", name: "Adam Tyler", about: "Friendly explainer · US Midwest accent", sample: true, removable: false },
        { id: "v_alex", name: "Alex Wright", about: "Clear and cheerful · American accent", sample: true, removable: true },
        { id: "v_talia", name: "Talia", about: "Warm soft guide · American accent", sample: false, removable: false },
      ],
    },
    /** ElevenLabs' library, what it was searched for, and which samples were played. */
    voiceLibrary: voiceLibrary(),
    voiceSearches: [] as any[],
    voiceSamples: [] as string[],
    /** `Learning[]` in lib/schema/speech.ts. */
    learning: [],
    /** The words met of each language (`WordView[]` in lib/schema/words.ts). */
    words: { vi: metWords() } as Record<string, any[]>,
    /** The phrases that were said, as `lang: text`. */
    said: [],
    /** How a sentence with maths is said, by how it is written. */
    spokenMaths: {},
    usd: 1.23,
    /** What was reported of each pass, the first time (lib/voice/used.ts). */
    voiceUsed: {},
    seq: 0,
    log: [],
    turns: [],
    /** The model and thinking each turn asked for. */
    minds: [],
    imports: [],
    /** Pictures of pages that were sent to be written down. */
    pages: [],
    deletes: [],
    inflight: 0,
    maxInflight: 0,
    /** What was asked of the groups. */
    groupChanges: [],
    graphCalls: 0,
    /** Of the small request that follows the jobs. */
    jobCalls: 0,
    failed: false,
    /** Paths that answer with an error: { "/v2/chats": { status, error } }. */
    fail: {},
    /** What was ever sent and answered. */
    totals: undefined,
    /** How the next answer to a question goes: undefined, "limit" or "fail". */
    answerMode: undefined,
    /** True keeps jobs where they are instead of moving them on each time they are asked about. */
    still: false,
  };
}

/** Voices as ElevenLabs shares them: 100 in English, a few in French and Vietnamese. */
function voiceLibrary() {
  const names = ["Allison", "Mark", "Hope", "Jon", "Samara", "Christopher", "Nichalia", "Sully", "River", "Poppy"];
  const sounds = ["Inviting and velvety", "Natural conversations", "Bright and friendly", "Calm, kind teacher", "Deep, resonant and comforting"];
  const accents = ["american", "british", "american", "australian"];
  const english = Array.from({ length: 104 }, (_, i) => {
    const language = i < 100 ? "en" : "fr";
    const accent = i < 100 ? accents[i % 4] : "parisian";
    const name = names[i % 10] + (i < 10 ? "" : " " + (Math.floor(i / 10) + 1));
    const about = `${sounds[i % 5]} · ${language === "fr" ? "French, " : ""}${accent[0].toUpperCase() + accent.slice(1)} accent`;
    return { id: "v_library" + i, name, about, sample: true, language, accent, gender: i % 10 === 8 ? "neutral" : i % 2 ? "male" : "female", age: ["young", "middle_aged", "old"][i % 3], use: ["conversational", "narrative_story", "informative_educational"][i % 3] };
  });
  const vietnamese = [
    { id: "v_hien", name: "Hien", about: "Warm and deep broadcaster · Vietnamese, Northern accent", accent: "northern", gender: "female", age: "middle_aged" },
    { id: "v_nhu", name: "Nhu", about: "Clear and bright · Vietnamese, Northern accent", accent: "northern", gender: "female", age: "young" },
    { id: "v_minh", name: "Minh", about: "Calm storyteller · Vietnamese, Southern accent", accent: "southern", gender: "male", age: "young" },
  ];
  return [...english, ...vietnamese.map((v) => ({ ...v, sample: true, language: "vi", use: "narrative_story" }))];
}
const accentNames = { en: ["american", "australian", "british"], fr: ["parisian", "quebec"], vi: ["central", "northern", "southern"] };
function searchVoices(db, query) {
  const { search, sort, page, ...filters } = query;
  db.voiceSearches.push(query);
  const found = db.voiceLibrary.filter((v) => Object.entries(filters).every(([name, value]) => !value || v[name] === value) && (v.name + v.about).toLowerCase().includes(search.toLowerCase()));
  if (sort === "newest") found.reverse();
  const accents = (accentNames[filters.language] ?? []).map((accent) => ({ accent, name: accent[0].toUpperCase() + accent.slice(1) }));
  return { voices: found.slice(page * 40, page * 40 + 40).map(({ id, name, about, sample }) => ({ id, name, about, sample })), total: found.length, more: found.length > page * 40 + 40, accents };
}
/** One of the library is added to the account at ElevenLabs. */
function addVoice(db, id) {
  const shared = db.voiceLibrary.find((v) => v.id === id);
  if (shared && !db.voices.voices.some((v) => v.id === id)) db.voices.voices.push({ id, name: shared.name, about: shared.about, sample: true, removable: true });
}
/** `VoiceSettings`, after choosing the one that reads when it is given. */
function voiceSettings(db, id?) {
  addVoice(db, id);
  if (id) db.voices.voice = id;
  const saying = (id) => db.learning.filter((l) => l.voice === id).map((l) => l.lang);
  return { ...db.voices, voices: db.voices.voices.map((v) => (saying(v.id).length ? { ...v, removable: false, languages: saying(v.id) } : v)) };
}
/** As `learn` in lib/server/voices.ts. */
function learn(db, { set, drop }: any) {
  if (drop) db.learning = db.learning.filter((l) => l.lang !== drop);
  if (set) {
    addVoice(db, set.voice);
    const before = db.learning.find((l) => l.lang === set.lang);
    const accent = set.accent ?? before?.accent ?? firstAccent(set.lang);
    const next = { ...before, ...set, accent, voice: set.voice ?? (before?.accent === accent ? before?.voice : undefined) };
    db.learning = before ? db.learning.map((l) => (l === before ? next : l)) : [...db.learning, next];
  }
  return { learning: db.learning };
}

/** A sound file with nothing to hear in it. */
export function silent(seconds: number) {
  const bytes = seconds * 32_000;
  const size = (n: number) => Buffer.from(Uint32Array.of(n).buffer);
  return Buffer.concat([Buffer.from("RIFF"), size(36 + bytes), Buffer.from("57415645666d74201000000001000100803e0000007d00000200100064617461", "hex"), size(bytes), Buffer.alloc(bytes)]);
}
const silence = silent(0.25);
export const settleVoice = (db, used = []) => used.forEach(({ id, amount }) => (db.voiceUsed[id] ??= amount));
const usage = (db) => ({
  month: iso().slice(0, 7),
  ai: {
    usd: db.usd,
    budgetUsd: 5,
    today: db.turns.length,
    dailyTurns: 200,
    turns: 30 + db.turns.length,
    tokens: { input: 120000, output: 30000, cacheRead: 0, cacheWrite: 0 },
  },
  voice: { usd: 0.18, seconds: 560, characters: 3640 },
  mcp: { today: 0, daily: 1000, month: 4 },
  storage: { bytes: 2.5e6, limitBytes: 1e9, files: 3, fileLimit: 10000 },
  agents: { count: 0, limit: 5 },
});
const summary = (c) => ({
  id: c.id,
  title: c.title,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
  messages: c.messages.length,
});
const detail = (db, id) => {
  const node = db.nodes.find((n) => n.id === id);
  return (
    node && {
      node,
      supports: db.chains.filter((c) => c.premises.includes(id)),
      supportedBy: db.chains.filter((c) => c.conclusion === id),
    }
  );
};
const words = (db, name) => db.nodes.filter((n) => (n.name + n.statement).toLowerCase().includes(name.toLowerCase())).map((n) => n.id);
/** What finding topics and sorting propositions into groups leads to. */
function sortGroups(db, target) {
  const has = (name) => db.groups.some((g) => g.name.toLowerCase() === name.toLowerCase());
  if (target === "find")
    for (const { name, color } of db.topics) if (!has(name)) db.groups.push({ id: "g_" + name.replace(/\W/g, "").padEnd(12, "0").slice(0, 12), name, color, members: [], sorted: false, near: {} });
  db.groups = db.groups.map((g) => (g.sorted ? g : { ...g, sorted: true, members: db.belongs[g.name.toLowerCase()] ?? words(db, g.name) }));
}
// Jobs move one step each time they are asked about: queued, running, done.
function advance(db) {
  if (db.still) return;
  for (const job of db.jobs) {
    if (job.state === "done" || job.state === "failed") continue;
    const source = db.sources.find((s) => s.id === job.target);
    job.updatedAt = iso();
    if (job.state === "queued") {
      job.state = "running";
      if (source) source.status = "extracting";
      continue;
    }
    job.state = "done";
    if (job.kind === "groups") sortGroups(db, job.target);
    if (!source) continue;
    const text = db.imports.findLast((i) => sourceId(i.path) === source.id)?.text || "";
    const page = (line) => pageAt(text, text.indexOf(line));
    const lines = text
      .split("\n")
      .filter((l) => /^[-A-Za-z]/.test(l))
      .slice(0, 3);
    const ids = lines.map((_, i) => "n_" + (source.name.replace(/\W/g, "") + "Fact" + i).padEnd(12, "0").slice(0, 12));
    lines.forEach((line, i) =>
      db.nodes.push({
        id: ids[i],
        name: source.name.split(".")[0] + " fact " + (i + 1),
        statement: line.replace(/^-\s*/, ""),
        aliases: [],
        createdAt: iso(),
        provenance: [{ source: "src:" + source.id, ...(page(line) && { page: page(line) }) }],
      }),
    );
    const chains = ids.slice(1).map((id, i) => ({
      id: "arg_" + id.slice(2),
      premises: [ids[i]],
      conclusion: id,
      createdAt: iso(),
      provenance: [{ source: "src:" + source.id }],
    }));
    db.chains.push(...chains);
    source.status = "done";
    source.stats = {
      propositions: ids.length,
      chains: chains.length,
      linked: 0,
    };
  }
}
function removeSource(db, id) {
  const origin = "src:" + id;
  db.sources = db.sources.filter((s) => s.id !== id);
  for (const item of [...db.nodes, ...db.chains]) item.provenance = item.provenance.filter((p) => p.source !== origin);
  db.nodes = db.nodes.filter((n) => n.provenance.length);
  const kept = new Set(db.nodes.map((n) => n.id));
  db.chains = db.chains.filter((c) => c.provenance.length && kept.has(c.conclusion) && c.premises.every((p) => kept.has(p)));
}

/** What a message keeps of the drawing sent with it, and of the plot beside it; `db.drawings` has the pictures. */
const drawn = (db, drawing) => (drawing ? { drawing: { ...kept(db, drawing), ...(drawing.plot ? { plot: kept(db, drawing.plot, "plot") } : {}) } } : {});
function kept(db, drawing, kind = drawing.kind) {
  const id = "d_" + ("Test" + ++db.seq).padEnd(12, "0");
  const images = drawing.images.map(({ data }) => {
    const png = Buffer.from(data, "base64");
    return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
  });
  (db.drawings ??= {})[id] = drawing;
  return { id, ...(kind ? { kind } : {}), images, ...(drawing.text ? { text: drawing.text } : {}), scene: !!drawing.scene, ...(drawing.accent ? { accent: drawing.accent } : {}) };
}

const hashOf = (text) => createHash("sha256").update(text).digest("hex");
const baseName = (path) => path.split("/").pop().replace(/\.[^.]+$/, "");
/** A note, also an imported one that nothing has changed. */
export function noteOf(db, id) {
  const note = db.notes.find((n) => n.id === id);
  if (note) return note;
  const source = db.sources.find((s) => s.id === id);
  if (!source) return;
  const text = db.imports.findLast((i) => sourceId(i.path) === id)?.text ?? source.text ?? primesText;
  const { path, importedAt, pdf } = source;
  return { id, title: baseName(path), text, createdAt: importedAt, updatedAt: importedAt, rev: 1, file: { path, importedAt, hash: hashOf(text), ...(pdf && { pdf }) }, versions: [] };
}
/** Puts in a note as it is after a change, and keeps how it was. */
function changeNote(db, note, change, keep = false) {
  const at = iso();
  const edited = !note.file || hashOf(note.text) !== note.file.hash;
  const versions = note.versions ?? [];
  if (keep || !versions.length || !edited) {
    (db.versions[note.id] ??= {})[note.rev] = { title: note.title, text: note.text };
    versions.unshift({ rev: note.rev, at: note.updatedAt, until: at, chars: note.text.length });
  }
  if (!db.notes.includes(note)) db.notes.push(note);
  const source = db.sources.find((s) => s.id === note.id);
  Object.assign(note, change, { updatedAt: at, rev: note.rev + 1, versions });
  if (source) Object.assign(source, { chars: note.text.length });
  return note;
}
const some = (key, list) => (list.length ? { [key]: list } : {});
/** As `entryOf` in lib/server/notes.ts. */
function noteSummary(n) {
  const { front } = splitFront(n.text);
  const { tags, links } = scan(n.text);
  const icon = propertyOf(front, "icon");
  return {
    id: n.id,
    name: noteName(n),
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    chars: n.text.length,
    ...(icon && { icon }),
    ...some("tags", tags),
    ...some("links", links),
    ...some("also", aliasesOf(front)),
    ...(n.file && { path: n.file.path }),
    ...(n.database && { database: n.database }),
  };
}
/** The files a message was sent with; `db.files` has what is in them. */
const attached = (db, files) => (files?.length ? { files: files.map(({ id }) => db.files[id].file) } : {});

const noteList = (db) =>
  [...new Set([...db.notes.map((n) => n.id), ...db.sources.map((s) => s.id)])]
    .map((id) => noteSummary(noteOf(db, id)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
/** Counts and disputes, as `overview` in lib/server/checks.ts works them out. */
function knownOf(db) {
  const checks = {};
  const disputes = {};
  for (const [note, { claims, ...rest }] of Object.entries<any>(db.checks)) {
    const count = (checks[note] = { ...rest, holds: 0, disputed: 0, unverified: 0 });
    for (const c of claims) {
      if (!c.dismissedAt) count[c.verdict]++;
      if (c.verdict !== "disputed") continue;
      for (const id of c.propositions)
        (disputes[id] ??= []).push({ note, claim: c.quote, reason: c.reason, ...(c.dismissedAt ? { dismissed: true } : {}) });
    }
  }
  return { checks, disputes };
}

/** Each route is (db, input, { origin }) => [status, JSON or bytes]. */
const routes = {
  "/v2/chats/drawing": (db, { drawing, part }) => {
    const data = part === "scene" ? db.drawings?.[drawing]?.scene : db.drawings?.[drawing]?.images[part]?.data;
    return data ? [200, Buffer.from(data, "base64")] : [404, { error: "No such drawing." }];
  },
  "/v2/chats/attach": async (db, { drop, to, page, ...input }) => {
    const files = (db.files ??= {});
    if (drop) return delete files[drop], [200, { ok: true }];
    if (to) return (files[to][page] = input.picture), ((files[to].file.scans ??= []).push(page)), [200, { ok: true }];
    await sleep(db.slowUploads ?? 0);
    const { name, kind, text, picture, pdf } = input;
    const file = { id: "a_" + ("Test" + ++db.seq).padEnd(12, "0"), name, kind, ...(kind === "picture" ? { w: 4, h: 3 } : { chars: text.length }), ...(pdf ? { pdf } : {}) };
    files[file.id] = { file, text, picture };
    return [200, file];
  },
  "/v2/chats/attachment": (db, { file, part }) => {
    const found = db.files?.[file]?.[part];
    return found ? [200, part === "text" ? Buffer.from(found) : Buffer.from(found, "base64")] : [404, { error: "No such file." }];
  },
  "/v2/chats": (db) => [
    200,
    {
      chats: db.chats.map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      totals: db.totals,
    },
  ],
  "/v2/chats/get": (db, { id }) => {
    const chat = db.chats.find((c) => c.id === id);
    return chat ? [200, chat] : [404, { error: "No such chat." }];
  },
  "/v2/chats/rename": (db, { id, title }) => {
    const chat = db.chats.find((c) => c.id === id);
    if (!chat) return [404, { error: "No such chat." }];
    chat.title = title;
    return [200, { ok: true }];
  },
  "/v2/chats/delete": (db, { id }) => {
    if (!db.chats.some((c) => c.id === id)) return [404, { error: "No such chat." }];
    db.chats = db.chats.filter((c) => c.id !== id);
    return [200, { ok: true }];
  },
  "/v2/graph": (db) => {
    db.graphCalls++;
    advance(db);
    return [
      200,
      {
        nodes: db.nodes,
        chains: db.chains,
        sources: db.sources,
        jobs: db.jobs,
        notes: noteList(db).filter((n) => !isImported(n.id)),
        groups: db.groups,
        recall: db.recall,
        review: db.review,
        ...knownOf(db),
      },
    ];
  },
  "/v2/graph/jobs": (db) => {
    db.jobCalls++;
    advance(db);
    return [200, { jobs: db.jobs }];
  },
  "/v2/graph/groups": (db, change) => {
    db.groupChanges.push(change);
    const { save, remove, take, find, sort } = change;
    const put = (g) => {
      const old = db.groups.find((o) => o.id === g.id);
      const next = old?.name === g.name ? { ...old, ...g } : { ...g, members: words(db, g.name), sorted: /source:|"/.test(g.name), near: {} };
      db.groups = old ? db.groups.map((o) => (o === old ? next : o)) : [...db.groups, next];
    };
    if (save) put(save);
    for (const { query, color } of take ?? []) put({ id: "g_" + String(++db.seq).padStart(12, "0"), name: query, color });
    if (remove) db.groups = db.groups.filter((g) => g.id !== remove);
    if (!find && !sort && db.groups.every((g) => g.sorted)) return [200, { groups: db.groups, job: null }];
    const job = { id: "job_" + ++db.seq, kind: "groups", target: find ? "find" : "sort", state: "queued", createdAt: iso(), updatedAt: iso() };
    db.jobs.unshift(job);
    return [200, { groups: db.groups, job }];
  },
  "/v2/graph/node": (db, { id }) => {
    if (!/^n_[A-Za-z0-9]{12}$/.test(id)) return [400, { error: "id must be a proposition id." }];
    const d = detail(db, id);
    return d ? [200, d] : [404, { error: "No such proposition." }];
  },
  "/v2/graph/search": (db, { query, limit = 20 }) => {
    const q = String(query).toLowerCase();
    const nodes = db.nodes.filter((n) => [n.name, n.statement, ...n.aliases].some((t) => t.toLowerCase().includes(q)));
    return [200, { nodes: nodes.slice(0, limit) }];
  },
  "/v2/graph/import": async (db, { path, text, pdf, replace }) => {
    db.inflight++;
    db.maxInflight = Math.max(db.maxInflight, db.inflight);
    await sleep(40);
    db.inflight--;
    const id = sourceId(path);
    const note = db.notes.find((n) => n.id === id);
    if (note && !replace && note.text !== text && hashOf(note.text) !== note.file?.hash)
      return [409, { error: "This note was edited here since it was imported.", edited: true }];
    db.imports.push({ path, text, ...(pdf && { pdf }) });
    if (note) changeNote(db, note, { text, file: { path, importedAt: iso(), hash: hashOf(text), ...(pdf && { pdf }) } }, true);
    db.sources = db.sources.filter((s) => s.id !== id);
    const source = {
      id,
      name: path.split("/").pop(),
      path,
      chars: text.length,
      importedAt: iso(),
      status: "queued",
      ...(pdf && { pdf }),
    };
    db.sources.push(source);
    const job = {
      id: "job_" + ++db.seq,
      kind: "source",
      target: id,
      state: "queued",
      createdAt: iso(),
      updatedAt: iso(),
    };
    db.jobs.unshift(job);
    return [200, { source, job }];
  },
  // Writes down a page as its letters say, with a formula.
  "/v2/pdf/page": (db, page) => {
    db.pages.push(page);
    return [200, { text: (page.letters ?? "What only the picture shows.") + "\n\n$$e^{i\\pi} + 1 = 0$$", done: true }];
  },
  "/v2/graph/extract": (db, { chatId }) => {
    // Only answers can add to the graph.
    if (!db.chats.find((c) => c.id === chatId)?.messages.some((m) => m.answer)) return [200, { job: null }];
    const job = {
      id: "job_" + ++db.seq,
      kind: "chat",
      target: chatId,
      state: "queued",
      createdAt: iso(),
      updatedAt: iso(),
    };
    db.jobs.unshift(job);
    return [200, { job }];
  },
  "/v2/graph/delete": (db, body) => {
    db.deletes.push(body);
    if (body.nodeId) {
      if (!db.nodes.some((n) => n.id === body.nodeId)) return [404, { error: "No such proposition." }];
      db.nodes = db.nodes.filter((n) => n.id !== body.nodeId);
      db.chains = db.chains.filter((c) => c.conclusion !== body.nodeId && !c.premises.includes(body.nodeId));
      return [200, { ok: true }];
    }
    if (!db.sources.some((s) => s.id === body.sourceId)) return [404, { error: "No such source." }];
    removeSource(db, body.sourceId);
    db.notes = db.notes.filter((n) => n.id !== body.sourceId);
    return [200, { ok: true }];
  },
  "/v2/graph/source": (db, { id }) => {
    const note = isImported(id) && noteOf(db, id);
    return note ? [200, { text: note.text }] : [404, { error: "No such source." }];
  },
  "/v2/notes": (db) => [
    200,
    {
      notes: noteList(db),
    },
  ],
  "/v2/notes/get": (db, { id }) => {
    const note = noteOf(db, id);
    if (note) return [200, note];
    const table: any = Object.values(db.databases).find((d: any) => d.rows.some((r) => r.id === id));
    const row = table?.rows.find((r) => r.id === id);
    return row ? [200, { ...row, values: undefined, text: "", rev: 0, database: table.id }] : [404, { error: "No such note." }];
  },
  "/v2/notes/version": (db, { id, rev }) => {
    const version = db.versions[id]?.[rev];
    return version ? [200, version] : [404, { error: "This version isn’t kept any more." }];
  },
  "/v2/notes/tag": (db, { from, to }) => {
    const changed = noteList(db).flatMap(({ id }) => {
      const note = noteOf(db, id);
      const text = retag(note.text, from, to);
      return text === note.text ? [] : [noteSummary(changeNote(db, note, { text }))];
    });
    return [200, { notes: changed }];
  },
  "/v2/notes/picture": (db, { id, data, drawing, scene }) => {
    if (data) return (db.pictures[id] ??= { data, drawing }), [200, { ok: true }];
    const kept = db.pictures[id];
    if (!kept || (scene && !kept.drawing)) return [404, { error: "No such picture." }];
    return [200, scene ? kept.drawing : Buffer.from(kept.data, "base64")];
  },
  "/v2/notes/save": (db, { id, title, text, rev, keep, database }) => {
    const note = noteOf(db, id);
    if (!note) {
      if (rev) return [404, { error: "This note was deleted." }];
      const row = db.databases[database]?.rows.find((r) => r.id === id);
      db.notes.push({ id, title: row?.title ?? title, text, createdAt: iso(), updatedAt: iso(), rev: 1, versions: [], ...(row && { database }) });
      return [200, db.notes.at(-1)];
    }
    if (note.title === title && note.text === text) return [200, note];
    if (note.rev !== rev) return [409, { error: "This note was changed somewhere else.", note }];
    return [200, changeNote(db, note, { title, text }, keep)];
  },
  // As lib/server/services.ts does.
  "/v2/databases": (db) => [200, { databases: Object.values(db.databases).map(({ id, name, rows, updatedAt }: any) => ({ id, name, rows: rows.length, updatedAt })) }],
  "/v2/databases/get": (db, { id }) => (db.databases[id] ? [200, db.databases[id]] : [404, { error: "No such database." }]),
  "/v2/databases/change": (db, batch) => {
    const before = db.databases[batch.database];
    const after: any = apply(before, batch);
    if (!after) return [404, { error: "This database was deleted." }];
    db.databases[batch.database] = after;
    const left = new Map(after.rows.map((r) => [r.id, r]));
    db.notes = db.notes.filter((n) => n.database !== after.id || left.has(n.id));
    for (const n of db.notes) if (left.has(n.id)) n.title = (left.get(n.id) as any).title;
    return [200, { rev: after.rev, ...((before?.rev ?? 0) === batch.rev && before !== after ? {} : { database: after }) }];
  },
  "/v2/notes/delete": (db, { id }) => {
    if (!noteOf(db, id)) return [404, { error: "No such note." }];
    db.notes = db.notes.filter((n) => n.id !== id);
    if (isImported(id)) removeSource(db, id);
    return [200, { ok: true }];
  },
  "/v2/notes/read": (db, { id, all }) => {
    const note = noteOf(db, id);
    if (!note) return [404, { error: "No such note." }];
    const at = iso();
    const { left, ...known } = db.checks[id] ?? {};
    db.checks[id] = {
      claims: [],
      ...known,
      ...(left && !all && { left }),
      read: { state: "done", at, rev: note.rev },
      check: { state: "done", at },
    };
    db.jobs.unshift({ id: "job_" + ++db.seq, kind: isImported(id) ? "source" : "note", target: id, state: "done", createdAt: at, updatedAt: at });
    return [200, { job: db.jobs[0] }];
  },
  "/v2/notes/checks": (db, { id }) => [200, db.checks[id] ?? { claims: [] }],
  "/v2/notes/dismiss": (db, { id, claim, dismissed }) => {
    const found = db.checks[id]?.claims.find((c) => c.id === claim);
    if (!found) return [404, { error: "This claim has changed." }];
    found.dismissedAt = dismissed ? iso() : undefined;
    return [200, { ok: true }];
  },
  "/v2/notes/settings": (db, change) => [200, Object.assign(db.checkSettings, change)],
  ...reviewRoutes,
  "/v2/handwriting": (db, input) => (db.handwriting.asked.push(input), [200, db.handwriting.on ? { text: db.handwriting.reads.shift() ?? null } : { text: null, off: true }]),
  "/v2/handwriting/settings": (db, { on }) => ((db.handwriting.on = on ?? db.handwriting.on), [200, { on: db.handwriting.on }]),
  "/v2/moments": (db, { level }) => ((db.moments = level ?? db.moments), [200, { level: db.moments }]),
  "/v2/voice/settings": (db, { voice }) => [200, voiceSettings(db, voice)],
  "/v2/voice/remove": (db, { voice }) => ((db.voices.voices = db.voices.voices.filter((v) => v.id !== voice)), [200, voiceSettings(db)]),
  "/v2/voice/library": (db, query) => [200, searchVoices(db, query)],
  "/v2/voice/used": (db, { used }) => (settleVoice(db, used), [200, { ok: true }]),
  "/v2/voice/sample": (db, { voice }) => (db.voiceSamples.push(voice), [200, silence]),
  "/v2/voice/learning": (db, { change = {} }) => [200, learn(db, change)],
  "/v2/voice/say": (db, { lang, text, questionId }) => (db.said.push(questionId ? "question: " + questionId : lang + ": " + text), [200, silence]),
  "/v2/words": (db, { lang, change }) => (change && changeWords(db, lang, change), [200, listOf(db, lang)]),
  "/v2/speech/sounds": (_db, { text }) => [200, { target: { words: text.split(/\s+/).map((text: string) => ({ text, syllables: [{ tone: null, phones: (sounds[text.toLowerCase()] ?? []).map((ipa) => ({ ipa, alts: [] })) }] })) } }],
  "/v2/speech/files": (_db, { lang }) => [200, { model: "/model", language: "/" + lang, judge: "pronunciada 1.6.0 · " + lang }],
  "/v2/voice/maths": (db, { text }) => [200, { said: db.spokenMaths[text] ?? null }],
  "/v2/usage": (db) => [200, usage(db)],
  "/v2/ai": (_db, _input, { origin }) => [
    200,
    {
      url: origin + "/chat",
      token: "test-token",
      expires: Math.floor(Date.now() / 1000) + 3600,
    },
  ],
  "/v2/agents": (db, { action, name, scope }) =>
    action === "create"
      ? [
          200,
          {
            agent: { id: "ag_1", name, scope, created: iso() },
            token: "fa_test_token",
          },
        ]
      : [200, { agents: [] }],
  "/v2/desktop-link": (db, { action, id }) => {
    if (action === "remove") db.computers = db.computers.filter((c) => c.id !== id);
    return [200, action === "remove" ? { removed: true } : { computers: db.computers ?? [] }];
  },
};

function reply(n) {
  return n === 1
    ? [
        "Euclid proved it by contradiction. Start from a [[n_FiniteList01]], multiply ",
        "the primes together and add one. That number has a prime factor that isn’t on the list, so [[n_InfPrimes001]].\n\n",
        "- The list can’t be complete\n- Repeating the argument never runs out\n\nIn symbols, $N = p_1 p_2 \\cdots p_n + 1$.",
      ]
    : [`Not directly. Reply ${n}: the new prime factors need not be the next prime after the list, but [[n_NewPrime0001]].`];
}
async function chatStream(route, db, { closed, reply: custom }) {
  const req = route.request();
  const send = (status, events) =>
    route
      .fulfill({
        status,
        contentType: "application/x-ndjson",
        body: events.map((e) => JSON.stringify(e)).join("\n") + "\n",
      })
      .catch(() => {});
  if (req.headers().authorization !== "Bearer test-token") return send(401, [{ type: "error", message: "Sign in again." }]);
  // The model and its thinking are on every turn, and kept apart.
  const { model, effort, ...input } = req.postDataJSON();
  db.minds.push({ model, effort });
  db.turns.push(input);
  if (input.answer) return answerStream(send, db, input);
  // Never answers: the reply is on its way until it's stopped or the page closes.
  if (/slow/i.test(input.text)) return closed;
  let chat = input.chatId && db.chats.find((c) => c.id === input.chatId);
  if (input.chatId && !chat)
    return send(200, [
      {
        type: "error",
        message: "This chat no longer exists. Start a new chat.",
      },
    ]);
  if (!chat) {
    const id = "c_" + ("Test" + ++db.seq).padEnd(12, "0");
    chat = {
      id,
      title: (input.text || input.spoken || input.files?.[0].name || "Drawing").replace(/[?.!]+$/, "").slice(0, 60),
      createdAt: iso(),
      updatedAt: iso(),
      messages: [],
    };
    db.chats.push(chat);
  }
  chat.updatedAt = iso();
  if (input.opens && !custom) return send(200, [{ type: "chat", id: chat.id, title: chat.title }, ...opening(chat, iso())]);
  chat.messages.push({
    id: "m_u" + ++db.seq,
    role: "user",
    text: input.text,
    at: iso(),
    ...(input.attachments?.length ? { attachments: input.attachments } : {}),
    ...drawn(db, input.drawing),
    ...attached(db, input.files),
    ...(input.spoken ? { spoken: input.spoken } : {}),
  });
  const events: any[] = [
    { type: "chat", id: chat.id, title: chat.title },
    ...(input.spoken ? [{ type: "heard" }] : []),
  ];
  const scripted = custom?.(input, { db, chat });
  if (scripted) return send(200, [...events, ...scripted]);
  events.push({
    type: "tool",
    name: "search_graph",
    label: "Searched your graph",
    detail: "primes",
  });
  if (/fail/i.test(input.text) && !db.failed) {
    db.failed = true;
    events.push(
      {
        type: "error",
        message: "Replies are busy right now. Try again in a moment.",
      },
      { type: "done", messageId: "m_a" + ++db.seq, usd: 0 },
    );
    return send(200, events);
  }
  if (/quiz/i.test(input.text)) {
    const question = {
      id: "q_Prime" + String(++db.seq).padStart(7, "0"),
      kind: "choice",
      question: "Is $N = p_1 \\cdots p_n + 1$ always prime?",
      options: ["Yes, always", "No, but its prime factors are new", "Only when $n$ is even"],
      confidence: true,
    };
    const messageId = "m_a" + ++db.seq;
    chat.messages.push({
      id: messageId,
      role: "assistant",
      text: "Quick check first.",
      at: iso(),
      usd: 0.01,
      question,
    });
    return send(200, [
      events[0],
      { type: "text", text: "Quick check first." },
      { type: "question", question },
      { type: "done", messageId, usd: 0.01 },
    ]);
  }
  const n = db.turns.filter((t) => !/slow|fail/i.test(t.text)).length + (db.failed ? 1 : 0);
  const parts = reply(n);
  for (const text of parts) events.push({ type: "text", text });
  const messageId = "m_a" + ++db.seq;
  events.push({ type: "done", messageId, usd: 0.02 });
  db.usd = Math.round((db.usd + 0.02) * 100) / 100;
  chat.messages.push({
    id: messageId,
    role: "assistant",
    text: parts.join(""),
    at: iso(),
    usd: 0.02,
    steps: [{ tool: "search_graph", label: "Searched your graph", detail: "primes" }],
  });
  return send(200, events);
}

// An answer is stored before the reply, and only while its question is open.
function answerStream(send, db, { chatId, answer, spoken, drawing, files }) {
  const chat = db.chats.find((c) => c.id === chatId);
  if (chat?.messages.at(-1)?.question?.id !== answer.questionId)
    return send(400, [{ type: "error", message: "That question is no longer open." }]);
  const first = { type: "chat", id: chat.id, title: chat.title };
  const mode = db.answerMode;
  db.answerMode = undefined;
  if (mode === "limit")
    return send(200, [
      first,
      { type: "error", message: "The monthly AI budget is used up." },
      { type: "done", messageId: null, usd: 0 },
    ]);
  // What the server makes of something written comes before the reply.
  const check = checkOf(chat.messages.at(-1).question, answer);
  if (check) answer = { ...answer, check };
  chat.messages.push({
    id: "m_u" + ++db.seq,
    role: "user",
    text: "B · 80 % confident",
    at: iso(),
    answer,
    ...drawn(db, drawing),
    ...attached(db, files),
    ...(spoken ? { spoken } : {}),
  });
  const messageId = "m_a" + ++db.seq;
  const error = mode === "fail" ? "Replies are busy right now. Try again in a moment." : undefined;
  const text = error ? "" : "Right, and your reason holds: N can be composite.";
  chat.messages.push({
    id: messageId,
    role: "assistant",
    text,
    at: iso(),
    usd: 0.01,
    ...(error ? { error } : {}),
  });
  return send(200, [
    first,
    ...(check ? [{ type: "checked", answer }] : []),
    error ? { type: "error", message: error } : { type: "text", text },
    { type: "done", messageId, usd: 0.01 },
  ]);
}

/**
 * Answers the account's requests from `db`. `routes` adds or replaces routes;
 * `reply(input, { db, chat })` may return the stream events of a reply.
 */
export async function mock(
  context,
  db,
  {
    origin,
    closed,
    routes: extra = {},
    reply,
  }: {
    origin: string;
    closed?: Promise<void>;
    routes?: Record<string, any>;
    reply?: any;
  },
) {
  const all = { ...routes, ...extra };
  await context.route(
    (url) => url.origin === origin && /^\/(v1|v2|auth|chat)\b/.test(url.pathname),
    async (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      db.log.push(path);
      const json = (status, data) =>
        route
          .fulfill({
            status,
            contentType: Buffer.isBuffer(data) ? "application/octet-stream" : "application/json",
            body: Buffer.isBuffer(data) ? data : JSON.stringify(data),
          })
          .catch(() => {});
      if (path === "/chat") return chatStream(route, db, { closed, reply });
      if (path === "/v1/session") return json(200, { account, email: "ada@example.com", signedIn: true });
      if (path === "/auth/logout") return json(200, { location: "https://example.com/" });
      if (req.headers()["x-slate-account"] !== account) return json(403, { error: "Wrong account." });
      if (db.fail[path]) return json(db.fail[path].status, { error: db.fail[path].error });
      const handler = all[path];
      if (!handler) return json(404, { error: "No such route." });
      const [status, data] = await handler(db, req.postDataJSON() || {}, {
        origin,
      });
      return json(status, data);
    },
  );
}
/** What a few words are made of, as the server works it out. Words without any are not in a target. */
const sounds: Record<string, string[]> = { xin: ["s", "i", "n"], chào: ["tɕ", "aː", "w"], anh: ["a", "ŋ"], nghiêng: ["ŋ", "iə", "ŋ"], một: ["m", "o", "t̚"] };
