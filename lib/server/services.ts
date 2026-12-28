// Puts the server together: one object holding the stores, the model loops and
// the tools, built on the clients for this process. Route handlers reach
// everything through `services()`.
import { createHash } from "node:crypto";
import { z } from "zod";
import { addingFeature } from "./adding";
import { createAgents } from "./agents";
import { createChecks } from "./checks";
import { createExtraction, fingerprint } from "./extract";
import { createFactChecker } from "./fact-check";
import { createGraph } from "./graph";
import { createMcp, graphTools } from "./graph-tools";
import { createGroups } from "./groups";
import { createHandwriting } from "./handwriting";
import { createKnowledge, facts } from "./knowledge";
import { createMemory } from "./memory";
import { createMoments, momentsFeature } from "./moments";
import { letters } from "@/lib/database/ids";
import { isDatabaseId, type Batch, type Database } from "@/lib/schema/database";
import { createNoteReader } from "./note-reader";
import { withOldFiles } from "./move-files";
import { createTags } from "./note-tags";
import { asImported, createNotes, isNoteId, publicSummary } from "./notes";
import { withOtherModels } from "./openrouter";
import { sayFeature } from "./say-feature";
import { createSearch } from "./search";
import { spokenFeature } from "./spoken";
import { createSketches } from "./sketches";
import { createSounds } from "./sounds";
import { conversationFeature } from "./conversation";
import { createStore } from "./store";
import { timelineFeature } from "./timeline";
import { pagesOf } from "@/lib/pdf/pages";
import { atWork, type Job, type Proposition, type Source } from "@/lib/schema/graph";
import { isImported, noteName, titleLimit, type Note } from "@/lib/schema/notes";
import { createAi, type ChatFeature } from "./ai";
import { calculatorFeature } from "./calculator";
import { whiteboardFeature } from "./whiteboard";
import { attachmentFeature } from "./attachment-feature";
import { createAttachments } from "./attachments";
import { createChats, isChatId } from "./chats";
import { createDatabases } from "./databases";
import { productionClients, type Clients } from "./clients";
import { drawingFeature } from "./drawing-feature";
import { createDrawings } from "./drawings";
import { Conflict, Invalid } from "./errors";
import { createBuilder } from "./interactive/build";
import { createInteractives } from "./interactive/feature";
import { s3Files } from "./interactive/s3";
import { createStore as createInteractiveStore } from "./interactive/store";
import { DAY, RUN_MS } from "./jobs";
import { createPageReader } from "./page-reader";
import { createPictures } from "./pictures";
import { createPathways } from "./pathway-feature";
import { createReview } from "./review";
import { interactiveUrl } from "./site";
import { createLookups } from "./lookups";
import { lessonFeature } from "./lesson-feature";
import { sourcesOf } from "./sources";
import { keyTerms } from "./key-terms";
import { createSpeaking } from "./speaking";
import { createSpokenMaths } from "./spoken-maths";
import { cost, createUsage, limitsFromEnv, ratesFor } from "./usage";
import { createVoices } from "./voices";
import { createWords } from "./words";

const PageNumber = z.number().int().positive().max(999_999);
const PdfFile = z.object({ hash: z.string().regex(/^[0-9a-f]{64}$/), pages: PageNumber, lost: z.array(PageNumber).max(5000).optional() }).optional();
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;

// A note not changed for this long is no longer being edited, whatever its page said.
const SETTLED_MS = 10 * 60 * 1000;
const UPKEEP_NOTES = 5;
const TERMS_MS = 1_000;

// A folder-relative file path as imported, e.g. "Maths/Primes.md".
function sourcePath(value: unknown) {
  const path =
    typeof value === "string" ? value.replace(/\\/g, "/").replace(/^(\.\/)+/, "").trim() : "";
  if (
    !path ||
    path.length > 500 ||
    path.startsWith("/") ||
    /\p{Cc}/u.test(path) ||
    path.split("/").some((part) => !part.trim() || part === "." || part === "..")
  )
    throw new Invalid("path must be a relative file path such as Maths/Primes.md.");
  return path;
}
const fileName = (path: string) => {
  const file = path.split("/").pop()!;
  return file.replace(/\.[^.]+$/, "") || file;
};

function build(clients: Clients) {
  const { s3, vectors, ai: client, enqueue } = clients;
  const bucket = process.env.VAULT_BUCKET!;
  const vectorBucket = process.env.VECTOR_BUCKET;
  const limits = limitsFromEnv();
  const store = createStore({ s3, sign: clients.sign, bucket, maxBytes: limits.storageBytes });
  const usage = createUsage({ s3, bucket, limits, unpaid: clients.unpaid });
  const search = createSearch({ s3, vectors, bucket, vectorBucket, store });
  const graph = createGraph({ s3, bucket, vectors, vectorBucket });
  const chats = createChats({ s3, bucket });
  const drawings = createDrawings({ s3, bucket });
  const synced = async (account: string) => Object.values((await store.loadManifest(account)).manifest.files).reduce((n, f) => n + f.s, 0);
  const attachments = createAttachments({ s3, bucket, maxBytes: limits.storageBytes, used: synced });
  const memory = createMemory({ s3, bucket });
  const checks = createChecks({ s3, bucket });
  const knowledge = createKnowledge({ graph, memory, checks });
  const model = process.env.EXTRACT_MODEL || "claude-sonnet-5-6";
  const extraction = createExtraction({
    client,
    model,
    graph,
    chats,
    drawings,
    memory,
    usage,
    s3,
    bucket,
  });
  const notes = withOldFiles({ notes: createNotes({ s3, bucket }), graph, checks, extraction });
  const pictures = createPictures({ s3, bucket });
  const databases = createDatabases({ s3, bucket });
  const tags = createTags({ notes, graph, checks, extraction });
  const reader = createNoteReader({ client, model, graph, notes, checks, extraction, usage });
  const checker = createFactChecker({ client, model, graph, notes, checks, usage });
  const groups = createGroups({ s3, bucket, client, usage, graph });
  /** Creates a job and hands it to the worker. With reuse, a job already
      queued or running for the same target is returned instead. */
  async function startJob(
    account: string,
    kind: Job["kind"],
    target: string,
    { reuse = false }: { reuse?: boolean } = {},
  ): Promise<Job> {
    if (reuse) {
      const active = (await graph.jobs.list(account)).find((j) => j.kind === kind && j.target === target && atWork(j));
      if (active) return active;
    }
    const job: Job = await graph.jobs.add(account, { kind, target });
    try {
      await enqueue(account, job);
      return job;
    } catch (e: any) {
      console.error("enqueue", e?.name, e?.message);
      const failed = { state: "failed", error: "Extraction could not start. Try again." } as const;
      return (await graph.jobs.update(account, job.id, failed)) ?? job;
    }
  }
  /** Has what no group was asked about yet sorted into the groups, if there is anything. */
  async function startSorting(account: string, nodes?: Record<string, Proposition>) {
    if (!(await groups.waiting(account, nodes))) return;
    // One that is at work, also to find groups, goes on until nothing is left.
    const active = (await graph.jobs.list(account)).find((j) => j.kind === "groups" && atWork(j));
    return active ?? startJob(account, "groups", "sort");
  }
  /** Whether reading or checking a note is asked for by how it came here. */
  const readJob = (id: string): Job["kind"] => (isImported(id) ? "source" : "note");
  /**
   * Makes a file a note, or replaces the note it was before. `pdf`: which file
   * it is that the text was taken from, and how many pages it has. `replace`:
   * also when the note was edited here since.
   */
  async function importSource(account: string, rawPath: unknown, text: unknown, { pdf, replace }: { pdf?: unknown; replace?: unknown } = {}): Promise<{ source: Source; job: Job }> {
    const path = sourcePath(rawPath);
    if (typeof text !== "string") throw new Invalid("text must be a string.");
    if (Buffer.byteLength(text, "utf8") > MAX_SOURCE_BYTES)
      throw new Invalid("A source can be at most 2 MB of text.");
    const id = "src_" + createHash("sha256").update(path).digest("hex").slice(0, 16);
    const file = PdfFile.safeParse(pdf);
    if (!file.success) throw new Invalid("pdf must say the file’s hash and how many pages it has.");
    if (file.data && !pagesOf(text).length) throw new Invalid("The text of a PDF has to say where its pages begin.");
    const existing = await notes.get(account, id);
    if (existing && replace !== true && existing.text !== text && !asImported(existing)) throw new Conflict("This note was edited here since it was imported.", { edited: true });
    // One that was deleted is read again in full when imported again. Of one
    // that still exists only what changed is, and what couldn't be read before.
    if (!existing) await extraction.forget(account, { sourceId: id });
    const importedAt = new Date().toISOString();
    const [note] = await notes.importAll(account, [{ id, title: fileName(path).slice(0, titleLimit), text, file: { path, importedAt, hash: fingerprint(text), ...(file.data ? { pdf: file.data } : {}) } }]);
    if (await reader.open(account, id)) await checks.open(account, id);
    const job = await startJob(account, "source", id);
    const source: Source = {
      id,
      name: noteName(note),
      path,
      chars: text.length,
      importedAt,
      status: "queued",
      ...(file.data ? { pdf: file.data } : {}),
    };
    return { source: job.state === "failed" ? { ...source, status: "failed", error: job.error } : source, job };
  }
  /** Takes a deleted note's claims and results away with it, and the pictures no other note has. */
  async function forgetNote(account: string, id: string, files: string[] = []) {
    await reader.forget(account, id);
    await checks.forget(account, id);
    // The text it had before notes were of one kind.
    if (isImported(id)) await graph.deleteSource(account, id);
    if (files.length) await pictures.remove(account, files);
    // A database goes with the last note that has it, and its rows with it.
    for (const db of files.filter(isDatabaseId)) {
      const gone = await databases.remove(account, db);
      await deleteRows(account, gone?.rows.map((r) => r.id) ?? []);
    }
  }
  /** Deletes the notes of rows that are gone. */
  async function deleteRows(account: string, rows: string[]) {
    if (!rows.length) return;
    const written = new Set((await notes.index(account)).map((n) => n.id));
    for (const id of rows) if (written.has(id)) await deleteNote(account, id, { row: false });
  }
  /** Deletes a note and all that came only from it, also its row in a database. False when there is none. */
  async function deleteNote(account: string, id: unknown, { row = true } = {}) {
    const note = row ? await notes.get(account, id) : null;
    const files = await notes.remove(account, id);
    if (files) await forgetNote(account, id as string, files);
    if (note?.database) await databases.change(account, { database: note.database, id: letters(12), at: new Date().toISOString(), rev: 0, changes: [{ do: "remove", rows: [note.id] }] });
    return Boolean(files);
  }
  /** Changes a database, and the notes of its rows with it. Null when it is gone. */
  async function changeDatabase(account: string, input: unknown): Promise<{ rev: number; database?: Database } | null> {
    const done = await databases.change(account, input);
    if (!done) return null;
    const { before, after } = done;
    const now = new Map(after.rows.map((r) => [r.id, r]));
    await deleteRows(account, before?.rows.flatMap((r) => (now.has(r.id) ? [] : [r.id])) ?? []);
    const titles = new Map(before?.rows.flatMap((r) => (now.has(r.id) && now.get(r.id)!.title !== r.title ? [[r.id, now.get(r.id)!.title] as const] : [])));
    if (titles.size) await notes.retitle(account, titles);
    // The page has done the same itself, unless somebody else was faster.
    const known = (before?.rev ?? 0) === (input as Batch).rev && before !== after;
    return { rev: after.rev, ...(known ? {} : { database: after }) };
  }
  /** Saves a note. The first text of a row makes its document. */
  async function saveNote(account: string, input: Record<string, unknown>) {
    if (input.rev || !input.database) return notes.save(account, input);
    const db = await databases.read(account, input.database);
    // Its database is gone: the words stay, as a note of their own.
    if (!db) return notes.save(account, { ...input, database: undefined });
    const row = [...db.rows, ...(db.removed?.rows ?? [])].find((r) => r.id === input.id);
    if (!row) return notes.save(account, { ...input, database: undefined });
    const saved = await notes.save(account, { ...input, title: row.title }, { again: true });
    // Removed elsewhere while this was written, it comes back.
    if (!db.rows.includes(row)) await databases.change(account, { database: db.id, id: letters(12), at: new Date().toISOString(), rev: 0, changes: [{ do: "set", row: row.id }] });
    return saved;
  }
  /** A note, or a row without text, which has no document yet. */
  async function openNote(account: string, id: unknown): Promise<Note | null> {
    const note = await notes.get(account, id);
    if (note || !isNoteId(id) || isImported(id)) return note;
    const db = await databases.withRow(account, id);
    const row = db?.rows.find((r) => r.id === id);
    return row ? { id, title: row.title, text: "", createdAt: row.createdAt, updatedAt: row.updatedAt, rev: 0, database: db!.id } : null;
  }
  /** The graph with its notes: `sources` are the imported ones, `notes` those written here. */
  async function overview(account: string, today: Record<string, unknown> = {}) {
    const read = () => Promise.all([graph.read(account), notes.index(account), knowledge.read(account)]);
    let [{ sources }, index, { backfilled, ...known }] = await read();
    // An old instance may still import files the old way while a new one is deployed.
    if (Object.keys(sources).length) {
      await notes.moveFiles(account).catch((e) => console.error("move files", e?.name, e?.message));
      [, index, { backfilled, ...known }] = await read();
    }
    await upkeep(account, { written: index, backfilled }).catch((e) => console.error("upkeep", e?.name, e?.message));
    const snapshot = await graph.snapshot(account);
    const topics = await groups.view(account, Object.fromEntries(snapshot.nodes.map((n) => [n.id, n])));
    return {
      ...snapshot,
      sources: sourcesOf(index, { ...snapshot, waiting: snapshot.sources }, known.checks),
      notes: index.filter((n) => !n.file).map(publicSummary),
      groups: topics,
      ...known,
      // The graph is shown without it.
      review: today.day ? await review.today(account, today).catch((e) => void console.error("review", e?.name, e?.message)) : undefined,
    };
  }
  /** Every imported note, with how far reading it is. */
  async function sources(account: string) {
    const [index, known] = await Promise.all([notes.index(account), checks.overview(account)]);
    const snapshot = await graph.snapshot(account);
    return sourcesOf(index, { ...snapshot, waiting: snapshot.sources }, known.checks);
  }
  /**
   * Starts what should have started by itself: reading notes whose page closed
   * before it could say that editing was over, grading the answers in chats
   * from before answers were graded, and sorting propositions into groups. Runs when the graph is opened.
   */
  async function upkeep(account: string, { written, backfilled }: { written: Awaited<ReturnType<typeof notes.index>>; backfilled: boolean }) {
    const { notes: entries } = await checks.read(account);
    const month = new Date().toISOString().slice(0, 7);
    const waiting = written.filter((n) => {
      const read = entries[n.id]?.read;
      if (n.waiting || Date.now() - Date.parse(n.updatedAt) < SETTLED_MS) return false;
      if (!read || read.rev < n.rev) return true;
      if (read.state === "running") return Date.now() - Date.parse(read.at) > RUN_MS;
      return read.state === "budget" && read.at.slice(0, 7) < month;
    });
    for (const n of waiting.slice(0, UPKEEP_NOTES)) await startJob(account, readJob(n.id), n.id, { reuse: true });
    // One that fails would otherwise start again each time the graph is loaded.
    const jobs = await graph.jobs.list(account);
    const may = (kind: Job["kind"]) => {
      const last = jobs.find((j) => j.kind === kind);
      return last?.state !== "failed" || Date.now() - Date.parse(last.updatedAt) > DAY;
    };
    if (may("groups")) await startSorting(account);
    if (!backfilled && may("memory") && (await chats.list(account)).length) await startJob(account, "memory", "answers", { reuse: true });
  }
  // Tools for agents over MCP. The chat gets the ones that only read.
  const tools = graphTools({ graph, notes, databases, sources, knowledge: knowledge.read, claims: async (account, id) => (await checks.detail(account, id)).claims, importSource });
  const pathways = createPathways({ chats, graph, recall: async (account) => (await knowledge.recall(account)).recall });
  const chatModel = process.env.AI_MODEL || "claude-opus-5-6";
  const { verify } = clients;
  const interactives = createInteractives({
    store: createInteractiveStore(s3Files({ s3, bucket })),
    chats,
    build: createBuilder({
      client,
      model: chatModel,
      verify: verify ?? (() => Promise.reject(Error("No verifier"))),
      usage: { recordModel: usage.recordModel, cost, outputRate: (m) => ratesFor(m).output },
    }),
  });
  const review = createReview({ s3, bucket, graph, memory, checks, chats, notes });
  const voices = createVoices({ s3, bucket });
  const words = createWords({ s3, bucket });
  const spokenMaths = createSpokenMaths({ client, usage });
  const lookups = createLookups({ client, usage, graph, checks, available: clients.searches });
  // Remembered, so that what is in a file isn't sent out when something is looked up.
  const files = attachmentFeature(attachments);
  files.tools = files.tools!.map(lookups.watched);
  const readPage = createPageReader({ client, usage });
  const sounds = createSounds({ s3, bucket, read: clients.sounds, own: () => !!process.env.SPEECH_PYTHON || !!clients.soundsKept });
  // What the chat can do beyond that: see ChatFeature in ai.ts. The teacher shows
  // things with sketches, the whiteboard and the calculator. The diagrams and pages
  // it used to make can still be seen and used in the chats that have them.
  const features: ChatFeature[] = [spokenFeature, conversationFeature, pathways.feature, review.feature, drawingFeature(drawings), files, whiteboardFeature(), calculatorFeature(), timelineFeature, momentsFeature, knowledge.feature, addingFeature({ graph, memory }), lookups.feature, createSketches({ chats }).feature, sayFeature({ voices, sounds, judges: clients.sounds !== null }), lessonFeature({ voices, words })];
  return {
    store,
    search,
    usage,
    graph,
    groups,
    chats,
    drawings,
    attachments,
    notes,
    pictures,
    databases,
    changeDatabase,
    saveNote,
    openNote,
    tags,
    pathways,
    review,
    interactives,
    memory,
    checks,
    knowledge,
    reader,
    checker,
    voices,
    words,
    /** A phrase in its language's voice. */
    spoken: createSpeaking({ s3, bucket, voices, usage }),
    /** For hearing someone in a chat. None is better than late. */
    keyTerms: async (account: string, chatId: unknown, email: string): Promise<string[]> => {
      const make = async () => {
        const [chat, { nodes, chains }] = await Promise.all([chats.get(account, chatId), graph.read(account)]);
        return chat ? keyTerms(chat, { nodes, chains }, email) : [];
      };
      if (!isChatId(chatId)) return [];
      return Promise.race([make().catch(() => []), new Promise<string[]>((r) => setTimeout(() => r([]), TERMS_MS).unref?.())]);
    },
    spokenMaths,
    handwriting: createHandwriting({ client, usage, s3, bucket }),
    moments: createMoments({ s3, bucket }),
    readPage,
    sounds,
    overview,
    deleteNote,
    readJob,
    extraction,
    enqueue,
    startJob,
    startSorting,
    importSource,
    ai: createAi({
      client: clients.chat ?? withOtherModels(client),
      model: chatModel,
      chats,
      graph,
      about: async (account) => {
        const [{ nodes }, known] = await Promise.all([graph.read(account), knowledge.read(account)]);
        return (id) => (nodes[id] ? " (" + JSON.stringify(facts(nodes[id], known)) + ")" : "");
      },
      tools: tools.filter((t) => t.scope === "read").map(lookups.watched),
      features,
      usage,
      startJob,
      turnUsd: Number(process.env.AI_TURN_USD) || 1,
    }),
    mcp: createMcp({ tools, usage }),
    agents: createAgents({ s3, bucket }),
    s3,
    sign: clients.sign,
  };
}
export type Services = ReturnType<typeof build>;

// Kept on globalThis so every route shares it, also across hot reloads.
const held = globalThis as { learnbetterServices?: Services };
export const services = () => (held.learnbetterServices ??= build(productionClients()));
/** Tests and local dev bring their own clients. */
export const useClients = (clients: Partial<Clients>) => useServices(build({ ...productionClients(), ...clients }));
/** The desktop app has two: of the data on the computer, and of the account it is signed in to. */
export const useServices = (services: Services) => (held.learnbetterServices = services);
