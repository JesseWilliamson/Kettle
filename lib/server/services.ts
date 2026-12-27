// Puts the server together: one object holding the stores, the model loops and
// the tools, built on the clients for this process. Route handlers reach
// everything through `services()`.
import { createHash } from "node:crypto";
import { addingFeature } from "./adding";
import { createAgents } from "./agents";
import { createChecks } from "./checks";
import { createExtraction } from "./extract";
import { createFactChecker } from "./fact-check";
import { createGraph } from "./graph";
import { createMcp, graphTools } from "./graph-tools";
import { createGroups } from "./groups";
import { createKnowledge, facts } from "./knowledge";
import { createMemory } from "./memory";
import { createNoteReader } from "./note-reader";
import { createNotes } from "./notes";
import { withOtherModels } from "./openrouter";
import { sayFeature } from "./say-feature";
import { createSearch } from "./search";
import { spokenFeature } from "./spoken";
import { createSketches } from "./sketches";
import { createSounds } from "./sounds";
import { conversationFeature } from "./conversation";
import { createStore } from "./store";
import { pagesOf } from "@/lib/pdf/pages";
import { atWork, Source as SourceShape, type Job, type Proposition, type Source } from "@/lib/schema/graph";
import { createAi, type ChatFeature } from "./ai";
import { calculatorFeature } from "./calculator";
import { createChats, isChatId } from "./chats";
import { productionClients, type Clients } from "./clients";
import { createDiagrams } from "./diagrams";
import { drawingFeature } from "./drawing-feature";
import { createDrawings } from "./drawings";
import { Invalid } from "./errors";
import { createBuilder } from "./interactive/build";
import { createInteractives } from "./interactive/feature";
import { s3Files } from "./interactive/s3";
import { createStore as createInteractiveStore } from "./interactive/store";
import { DAY, RUN_MS } from "./jobs";
import { createPageReader } from "./page-reader";
import { createPathways } from "./pathway-feature";
import { createPractice } from "./practice";
import { interactiveUrl } from "./site";
import { createLookups } from "./lookups";
import { keyTerms } from "./key-terms";
import { createSpeaking } from "./speaking";
import { createSpokenMaths } from "./spoken-maths";
import { cost, createUsage, limitsFromEnv, ratesFor } from "./usage";
import { createVoices } from "./voices";

const PdfFile = SourceShape.shape.pdf;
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
  const usage = createUsage({ s3, bucket, limits });
  const search = createSearch({ s3, vectors, bucket, vectorBucket, store });
  const graph = createGraph({ s3, bucket, vectors, vectorBucket });
  const chats = createChats({ s3, bucket });
  const drawings = createDrawings({ s3, bucket });
  const notes = createNotes({ s3, bucket });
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
  /** `pdf`: which file it is that the text was taken from, and how many pages it has. */
  async function importSource(account: string, rawPath: unknown, text: unknown, pdf?: unknown): Promise<{ source: Source; job: Job }> {
    const path = sourcePath(rawPath);
    if (typeof text !== "string") throw new Invalid("text must be a string.");
    if (Buffer.byteLength(text, "utf8") > MAX_SOURCE_BYTES)
      throw new Invalid("A source can be at most 2 MB of text.");
    const id = "src_" + createHash("sha256").update(path).digest("hex").slice(0, 16);
    const file = PdfFile.safeParse(pdf);
    if (!file.success) throw new Invalid("pdf must say the file’s hash and how many pages it has.");
    if (file.data && !pagesOf(text).length) throw new Invalid("The text of a PDF has to say where its pages begin.");
    const existing = (await graph.read(account)).sources[id];
    // A source that was deleted is read again in full when imported again;
    // re-importing a source that still exists reads only its changed parts.
    if (!existing) await extraction.forget(account, { sourceId: id });
    await graph.putSourceText(account, id, text);
    const source: Source = await graph.upsertSource(account, {
      id,
      name: fileName(path),
      path,
      chars: text.length,
      importedAt: new Date().toISOString(),
      status: "queued",
      ...(existing?.stats ? { stats: existing.stats } : {}),
      ...(file.data ? { pdf: file.data } : {}),
    });
    const job = await startJob(account, "source", id);
    if (job.state !== "failed") return { source, job };
    return { source: await graph.upsertSource(account, { ...source, status: "failed", error: job.error }), job };
  }
  /** Takes a deleted note's claims and results away with it. */
  async function forgetNote(account: string, id: string) {
    await reader.forget(account, id);
    await checks.forget(account, id);
  }
  /**
   * Starts what should have started by itself: reading notes whose page closed
   * before it could say that editing was over, grading the answers in chats
   * from before answers were graded, and sorting propositions into groups. Runs when the graph is opened.
   */
  async function upkeep(account: string, { backfilled }: { backfilled: boolean }) {
    const [written, { notes: entries }] = await Promise.all([notes.index(account), checks.read(account)]);
    const month = new Date().toISOString().slice(0, 7);
    const waiting = written.filter((n) => {
      const read = entries[n.id]?.read;
      if (Date.now() - Date.parse(n.updatedAt) < SETTLED_MS) return false;
      if (!read || read.rev < n.rev) return true;
      if (read.state === "running") return Date.now() - Date.parse(read.at) > RUN_MS;
      return read.state === "budget" && read.at.slice(0, 7) < month;
    });
    for (const n of waiting.slice(0, UPKEEP_NOTES)) await startJob(account, "note", n.id, { reuse: true });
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
  const tools = graphTools({ graph, notes, knowledge: knowledge.read, claims: async (account, id) => (await checks.detail(account, id)).claims, importSource });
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
  const practice = createPractice({ client: withOtherModels(client), model: chatModel, s3, bucket, graph, memory, checks, chats, notes, drawings, usage });
  const voices = createVoices({ s3, bucket });
  const spokenMaths = createSpokenMaths({ client, usage });
  const lookups = createLookups({ client, usage, graph, checks });
  const readPage = createPageReader({ client, usage });
  const sounds = createSounds({ s3, bucket, read: clients.sounds, own: () => !!process.env.SPEECH_PYTHON });
  // What the chat can do beyond that: see ChatFeature in ai.ts. No page is made
  // without a domain to show it on and something to check it with.
  const features: ChatFeature[] = [spokenFeature, conversationFeature, pathways.feature, drawingFeature(drawings), calculatorFeature(), knowledge.feature, addingFeature({ graph, memory }), lookups.feature, createDiagrams({ chats }).feature, createSketches({ chats }).feature, ...(interactiveUrl() && verify ? [interactives.feature] : []), sayFeature({ voices, sounds })];
  return {
    store,
    search,
    usage,
    graph,
    groups,
    chats,
    drawings,
    notes,
    pathways,
    practice,
    interactives,
    memory,
    checks,
    knowledge,
    reader,
    checker,
    voices,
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
    readPage,
    sounds,
    upkeep,
    forgetNote,
    extraction,
    enqueue,
    startJob,
    startSorting,
    importSource,
    ai: createAi({
      client: withOtherModels(client),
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
const held = globalThis as { fillamentServices?: Services };
export const services = () => (held.fillamentServices ??= build(productionClients()));
/** Tests and local dev bring their own clients. */
export const useClients = (clients: Partial<Clients>) =>
  (held.fillamentServices = build({ ...productionClients(), ...clients }));
