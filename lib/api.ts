// Client for the knowledge-graph API in cloud/GRAPH.md. Every route is a
// same-origin POST with a JSON body, signed in with the session cookie: a call
// here and a file in app/v2/ belong together.
import { accountFetch } from "./account";
import type { Attached, Chat, ChatGrant, ChatMessage, ChatSummary, Totals } from "./schema/chat";
import type { Chain, GraphSnapshot, Job, NodeDetail, Proposition, Source } from "./schema/graph";
import type { Topic, TopicEdit } from "./schema/groups";
import type { PageState, PublicInteractive, Reason, Vote } from "./schema/interactive";
import type { CheckSettings, NoteChecks } from "./schema/knowledge";
import type { Fidelity } from "./schema/moments";
import type { Mark, Pathway } from "./schema/pathway";
import type { Review, Today } from "./schema/review";
import type { Agent } from "./schema/agents";
import type { Batch, Database, DatabaseSummary } from "./schema/database";
import type { Computer } from "./schema/desktop-link";
import type { Note, NoteDrawing, NoteSave, NoteSummary } from "./schema/notes";
import type { Usage } from "./schema/usage";
import type { Learning, Phrase } from "./schema/speech";
import type { LearningChange, LibraryPage, LibraryQuery, VoicePass, VoiceSettings, VoiceUsed } from "./schema/voice";
import type { WordList, WordsChange } from "./schema/words";
import type { SpeechFiles, Target } from "./speech/judged";

export type * from "./schema/agents";
export type * from "./schema/chat";
export type { Computer } from "./schema/desktop-link";
export type * from "./schema/graph";
export type * from "./schema/groups";
export type * from "./schema/knowledge";
export type * from "./schema/notes";
export type * from "./schema/usage";
export type * from "./schema/voice";
export type * from "./schema/words";

/** The longest text one import accepts (cloud/GRAPH.md: ≤ 2 MB). */
export const importLimit = 2 * 1024 * 1024;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** The whole answer, for errors that carry more than a message. */
    readonly data?: any,
  ) {
    super(message);
  }
}

/** An error as a sentence for the person. */
export const failure = (e: unknown, fallback = "That didn’t work. Try again.") =>
  e instanceof Error && e.message ? e.message : fallback;

const fallback = (status: number) =>
  status === 401
    ? "Your session ended. Reload the page to sign in again."
    : status === 404
      ? "That item no longer exists."
      : status === 413
        ? "That’s too large to send. Try a smaller file."
        : status === 429
          ? "You’ve reached a usage limit. Check Settings → Usage & limits."
          : status >= 500
            ? "Learnbetter had a problem. Try again in a moment."
            : "That didn’t work. Try again.";

export async function call<T>(path: string, body: object = {}, timeout = 20000, signal?: AbortSignal): Promise<T> {
  const unreachable = (e: unknown) => {
    if (signal?.aborted) return e;
    const late = e instanceof DOMException && e.name === "TimeoutError";
    return new ApiError(late ? "Learnbetter took too long to respond. Try again." : "Couldn’t reach Learnbetter. Check your connection.", 0);
  };
  let r: Response;
  try {
    r = await accountFetch(path, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout),
    });
  } catch (e) {
    throw unreachable(e);
  }
  // An answer that breaks off halfway is none, or whoever reads it finds nothing in it.
  const data = await r.json().catch((e) => {
    if (r.ok) throw unreachable(e);
    return {};
  });
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("learnbetter:signed-out"));
    throw new ApiError(typeof data?.error === "string" && data.error ? data.error : fallback(r.status), r.status, data);
  }
  return data as T;
}

// The graph core returns arrays; accept id-keyed records too.
const list = <T>(value: unknown): T[] =>
  Array.isArray(value) ? value : value && typeof value === "object" ? (Object.values(value) as T[]) : [];

type GroupChange = { save: TopicEdit } | { remove: string } | { take: { query: string; color: string }[] } | { find?: boolean; sort?: boolean };
async function notePicture(id: string, scene?: boolean) {
  const r = await accountFetch("/v2/notes/picture", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, ...(scene ? { scene } : {}) }),
    signal: AbortSignal.timeout(30000),
  });
  if (!r.ok) throw new ApiError(fallback(r.status), r.status);
  return r;
}

/** What the browser has read of a file. Pictures are JPEG, in base64. */
type Attaching = { name: string } & ({ kind: "picture"; picture: string } | { kind: "text"; text: string } | { kind: "pdf"; text: string; pdf: Source["pdf"] });
/** One version of an interactive page. */
type PageRef = { id: string; version: number };

export const api = {
  /** `/v2/chats` — summaries, newest first. */
  chats: () => call<{ chats: ChatSummary[]; totals?: Totals }>("/v2/chats").then((r) => ({ chats: list<ChatSummary>(r.chats), totals: r.totals })),
  /** `/v2/chats/get` */
  chat: (id: string) =>
    call<Chat>("/v2/chats/get", { id }).then((c) => ({ ...c, messages: list<ChatMessage>(c.messages) })),
  /** `/v2/chats/drawing` — a picture by its position, or the drawing itself, gzipped. */
  drawing: async (chatId: string, drawing: string, part: number | "scene") => {
    const r = await accountFetch("/v2/chats/drawing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: chatId, drawing, part }),
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw new ApiError(fallback(r.status), r.status);
    return r.blob();
  },
  /** `/v2/chats/attach` — a file for a message that isn't sent yet, or a page of it as a picture; `drop` takes one off. */
  attach: (file: Attaching, signal?: AbortSignal) => call<Attached>("/v2/chats/attach", file, 60000, signal),
  attachPage: (to: string, page: number, picture: string, signal?: AbortSignal) => call<{ ok: true }>("/v2/chats/attach", { to, page, picture }, 60000, signal),
  dropAttached: (drop: string) => call<{ ok: true }>("/v2/chats/attach", { drop }),
  /** `/v2/chats/attachment` — what is in a file that was sent: its picture, its text, or a page by its number. */
  attachment: async (chatId: string, file: string, part: "picture" | "text" | number) => {
    const r = await accountFetch("/v2/chats/attachment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: chatId, file, part }),
      signal: AbortSignal.timeout(30000),
    });
    if (!r.ok) throw new ApiError(fallback(r.status), r.status);
    return r.blob();
  },
  /** `/v2/chats/rename` */
  renameChat: (id: string, title: string) => call<{ ok: true }>("/v2/chats/rename", { id, title }),
  /** `/v2/chats/delete` — the graph keeps what came from the chat. */
  deleteChat: (id: string, keepalive = false) =>
    keepalive
      ? accountFetch("/v2/chats/delete", {
          method: "POST",
          keepalive: true,
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id }),
        }).then(() => ({ ok: true as const }))
      : call<{ ok: true }>("/v2/chats/delete", { id }),
  /** `/v2/pathway/mark` — null takes the mark back. */
  markPiece: (chatId: string, piece: string, mark: Mark | null) =>
    call<{ pathway: Pathway }>("/v2/pathway/mark", { chatId, piece, mark }).then((r) => r.pathway),
  /** `/v2/interactives/get` — a page as it was left. */
  interactive: (page: PageRef) => call<PublicInteractive>("/v2/interactives/get", page),
  /** `/v2/interactives/state` — how the page's controls are now. */
  saveInteractive: (page: PageRef, state: PageState) => call<{ ok: true }>("/v2/interactives/state", { ...page, state }),
  /** `/v2/interactives/feedback` */
  rateInteractive: (page: PageRef, vote: Vote, reason?: Reason) => call<{ ok: true }>("/v2/interactives/feedback", { ...page, vote, reason }),
  /** `/v2/graph` — the whole graph with sources, recent jobs, and what is known about it all. */
  graph: (today: Today) =>
    call<GraphSnapshot>("/v2/graph", today, 30000).then(
      (g): GraphSnapshot => ({
        nodes: list<Proposition>(g.nodes),
        chains: list<Chain>(g.chains),
        sources: list<Source>(g.sources),
        jobs: list<Job>(g.jobs),
        notes: list<NoteSummary>(g.notes),
        groups: list<Topic>(g.groups),
        recall: g.recall ?? {},
        disputes: g.disputes ?? {},
        checks: g.checks ?? {},
        review: g.review,
      }),
    ),
  /** `/v2/graph/jobs` — the background jobs at work and those that ended lately, newest first. */
  jobs: () => call<{ jobs: Job[] }>("/v2/graph/jobs").then((r) => list<Job>(r.jobs)),
  /** `/v2/graph/node` — null when the proposition no longer exists. */
  node: (id: string) =>
    call<NodeDetail | { node: null }>("/v2/graph/node", { id }).then(
      (d): NodeDetail | null =>
        d.node
          ? {
              node: d.node,
              supports: list<Chain>((d as NodeDetail).supports),
              supportedBy: list<Chain>((d as NodeDetail).supportedBy),
            }
          : null,
      (e) => {
        // 400 means the id can't exist (e.g. a malformed citation).
        if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
        throw e;
      },
    ),
  /** `/v2/graph/groups` — saves or removes a group, takes over those of old settings, finds
      topics, or goes on sorting. The job sorts what this left unsorted. */
  groups: (change: GroupChange) => call<{ groups: Topic[]; job: Job | null }>("/v2/graph/groups", change),
  /** `/v2/graph/search` */
  search: (query: string, limit = 8) =>
    call<{ nodes: Proposition[] }>("/v2/graph/search", { query, limit }).then((r) => list<Proposition>(r.nodes)),
  /** `/v2/graph/import` — makes the file a note, which is read later in the
      worker. When that note was edited here since it was imported, this is a
      409 with `data.edited`, until `replace` says that the file wins. The old
      text is kept as a version. */
  importSource: (path: string, text: string, signal?: AbortSignal, pdf?: Source["pdf"], replace?: boolean) =>
    call<{ source: Source; job: Job }>("/v2/graph/import", { path, text, ...(pdf ? { pdf } : {}), ...(replace ? { replace } : {}) }, 120000, signal),
  /** `/v2/pdf/page` — a page of a PDF, written down from its picture (JPEG in
      base64). `letters` is what the file says about it. Until `done`, ask again
      with what is `written`. */
  readPage: (page: { picture: string; letters?: string; written?: string }, signal?: AbortSignal) =>
    call<{ text: string; done: boolean }>("/v2/pdf/page", page, 30000, signal),
  /** `/v2/graph/extract` — job is null when the chat has no new answers to check. */
  extractChat: (chatId: string) => call<{ job: Job | null }>("/v2/graph/extract", { chatId }),
  /** `/v2/graph/delete` with a proposition id; chains that use it go too. */
  deleteNode: (nodeId: string) => call<{ ok: true }>("/v2/graph/delete", { nodeId }),
  /** `/v2/graph/delete` with a source id; what only it supports goes too. */
  /** `/v2/graph/source` — the text of an imported file. */
  sourceText: (id: string) => call<{ text: string }>("/v2/graph/source", { id }, 60000).then((r) => r.text),
  /** `/v2/notes` — summaries of all notes, written and imported, newest first. */
  notes: () => call<{ notes: NoteSummary[] }>("/v2/notes").then((r) => list<NoteSummary>(r.notes)),
  /** `/v2/notes/get` — with the versions that are kept, but not their text. */
  note: (id: string) => call<Note>("/v2/notes/get", { id }, 60000),
  /** `/v2/notes/save` — a 409's `data.note` is the note as it is now. */
  saveNote: (note: NoteSave) => call<Note>("/v2/notes/save", note, 60000),
  /** `/v2/notes/delete` */
  deleteNote: (id: string) => call<{ ok: true }>("/v2/notes/delete", { id }),
  /** `/v2/notes/version` — how a note was. To go back to it, save it with `keep`. */
  noteVersion: (id: string, rev: number) => call<{ title: string; text: string }>("/v2/notes/version", { id, rev }, 60000),
  /** `/v2/notes/tag` — calls a tag something else in all notes, or with null
      takes it out of them. Resolves to the notes that changed. */
  renameTag: (from: string, to: string | null) => call<{ notes: NoteSummary[] }>("/v2/notes/tag", { from, to }, 60000).then((r) => list<NoteSummary>(r.notes)),
  /** `/v2/notes/picture` — keeps a picture (`pic_` and 12 letters or digits, then
      .png, .jpg, .webp or .gif) or a drawing (`draw_…`, with its picture as PNG)
      under an id made here. `data` is base64, at most 3.5 MB of file. What is
      stored under an id never changes. */
  savePicture: (id: string, data: string, drawing?: NoteDrawing) => call<{ ok: true }>("/v2/notes/picture", { id, data, ...(drawing ? { drawing } : {}) }, 60000),
  /** `/v2/notes/picture` — a picture, or that of a drawing. */
  picture: (id: string) => notePicture(id).then((r) => r.blob()),
  /** `/v2/notes/picture` — what the whiteboard needs to go on with a drawing. */
  noteDrawing: (id: string) => notePicture(id, true).then((r) => r.json() as Promise<NoteDrawing>),
  /** `/v2/databases` — last changed first. */
  databases: () => call<{ databases: DatabaseSummary[] }>("/v2/databases").then((r) => list<DatabaseSummary>(r.databases)),
  /** `/v2/databases/get` */
  database: (id: string) => call<Database>("/v2/databases/get", { id }, 60000),
  /** `/v2/databases/change` — resolves to the version it is now, with the whole of it when somebody else changed it, too. */
  changeDatabase: (batch: Batch) => call<{ rev: number; database?: Database }>("/v2/databases/change", batch, 60000),
  /** `/v2/notes/read` — editing is over: reads the note's changes into the graph
      and checks them. `all`: also what was left when it was imported
      (`NoteChecks.left`), because the person asks for it. */
  readNote: (id: string, all?: boolean) => call<{ job: Job }>("/v2/notes/read", { id, ...(all ? { all } : {}) }),
  /** `/v2/notes/checks` — what reading and checking a note found. */
  noteChecks: (id: string) => call<NoteChecks>("/v2/notes/checks", { id }),
  /** `/v2/notes/dismiss` — keeps the note's words for a disputed claim, or takes that back. */
  dismissClaim: (id: string, claim: string, dismissed: boolean) =>
    call<{ ok: true }>("/v2/notes/dismiss", { id, claim, dismissed }),
  /** `/v2/notes/settings` — reads them, after changing any that are given. */
  noteSettings: (change: Partial<CheckSettings> = {}) => call<CheckSettings>("/v2/notes/settings", change),
  /** Sent while the page closes. Browsers allow 64 KB for these. */
  leaving: (path: "/v2/notes/save" | "/v2/notes/delete" | "/v2/notes/read" | "/v2/databases/change" | "/v2/graph/groups" | "/v2/voice/used", body: object) =>
    void accountFetch(path, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => {}),
  /** `/v2/review` — how far today's review is, and the days with answers. It comes with the graph too. */
  review: (today: Today) => call<Review>("/v2/review", today, 30000),
  /** `/v2/review/start` — the chat it is done in, or a new one about one proposition. */
  startReview: (start: Today & { node?: string }) => call<{ chat: Chat }>("/v2/review/start", start, 30000).then((r) => r.chat),
  /** `/v2/usage` */
  usage: () => call<Usage>("/v2/usage"),
  /** Opens one connection to the speech service: to hear someone (in a chat), or to read a reply. */
  voicePass: (use: "hear" | "speak", used: VoiceUsed[], chat?: string) => call<VoicePass>("/v2/voice", { use, used, chat }),
  /** `/v2/voice/used` — what was used of passes from before. `leaving`: the page may be closing. */
  voiceUsed: async (used: VoiceUsed[], leaving?: boolean) => void (leaving ? api.leaving("/v2/voice/used", { used }) : await call("/v2/voice/used", { used })),
  /** `/v2/voice/settings` — the voices of the account at ElevenLabs, after choosing one when it is given. One of the library is added there first. */
  voiceSettings: (voice?: string) => call<VoiceSettings>("/v2/voice/settings", { voice }, 30_000),
  /** `/v2/voice/remove` — takes one out of the account there. */
  removeVoice: (voice: string) => call<VoiceSettings>("/v2/voice/remove", { voice }, 30_000),
  /** `/v2/voice/library` — a page of ElevenLabs' library. */
  voiceLibrary: (query: LibraryQuery, signal?: AbortSignal) => call<LibraryPage>("/v2/voice/library", query, 20_000, signal),
  /** `/v2/voice/sample` — a few seconds of a voice (MP3). */
  async voiceSample(voice: string) {
    const r = await accountFetch("/v2/voice/sample", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voice }), signal: AbortSignal.timeout(15_000) });
    if (!r.ok) throw new ApiError(fallback(r.status), r.status);
    return r.arrayBuffer();
  },
  /** `/v2/voice/learning` — the languages being learnt, after a change when one is given. */
  learning: (change?: LearningChange) => call<{ learning: Learning[] }>("/v2/voice/learning", { change }, 30_000),
  /** `/v2/voice/say` — a phrase in its language's voice (MP3). */
  async say({ lang, text }: Phrase) {
    const r = await accountFetch("/v2/voice/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lang, text }), signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error || fallback(r.status), r.status);
    return r.arrayBuffer();
  },
  /** `/v2/voice/say` — what an open question has them listen to (MP3). The page never gets its words. */
  async sayQuestion(chatId: string, questionId: string) {
    const r = await accountFetch("/v2/voice/say", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chatId, questionId }), signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error || fallback(r.status), r.status);
    return r.arrayBuffer();
  },
  /** `/v2/words` — the words somebody has met of a language, after a change when one is given. */
  words: (lang: string, change?: WordsChange) => call<WordList>("/v2/words", { lang, change }, 30_000),
  /** `/v2/speech/sounds` — the sounds a phrase should have. */
  phraseSounds: ({ lang, text }: Phrase, accent?: string) => call<{ target: Target }>("/v2/speech/sounds", { lang, text, accent }).then((r) => r.target),
  /** `/v2/speech/files` — where to get what judges a language. */
  speechFiles: (lang: string) => call<SpeechFiles>("/v2/speech/files", { lang }),
  /** `/v2/voice/maths` — a sentence with maths as it is said, or null. */
  spokenMaths: (text: string) => call<{ said: string | null }>("/v2/voice/maths", { text }, 6_000),
  /** `/v2/handwriting` — what was just written by hand on the whiteboard, or null when that isn't certain. Pictures are PNGs in base64. */
  readHandwriting: (part: { before?: string; after: string; changes: string; last?: string }) => call<{ text: string | null; off?: true }>("/v2/handwriting", part, 10_000),
  /** `/v2/handwriting/settings` — whether that is done, after changing it when `on` is given. */
  handwritingSettings: (on?: boolean) => call<{ on: boolean }>("/v2/handwriting/settings", { on }),
  /** `/v2/moments` — how much of what stood on the whiteboard and the calculator goes with what is said, after changing it when `level` is given. */
  moments: (level?: Fidelity) => call<{ level: Fidelity }>("/v2/moments", { level }),
  /** `/v2/agents` */
  agents: () => call<{ agents: Agent[] }>("/v2/agents", { action: "list" }).then((r) => list<Agent>(r.agents)),
  /** `/v2/agents` — the token is only ever sent here. */
  createAgent: (name: string, scope: Agent["scope"]) =>
    call<{ agent: Agent; token: string }>("/v2/agents", { action: "create", name, scope }),
  /** `/v2/agents` */
  revokeAgent: (id: string) => call<{ revoked: boolean }>("/v2/agents", { action: "revoke", id }),
  /** `/v2/desktop-link` — the computers connected to the account. */
  computers: () => call<{ computers: Computer[] }>("/v2/desktop-link", { action: "list" }).then((r) => list<Computer>(r.computers)),
  /** `/v2/desktop-link` */
  removeComputer: (id: string) => call<{ removed: boolean }>("/v2/desktop-link", { action: "remove", id }),
  /** `/v2/ai` — a short-lived grant for the chat stream. */
  chatGrant: () => call<ChatGrant>("/v2/ai"),
};

/** `chat:<id>` → chat; `note:<id>` → a note written here; `src:<id>` → an imported one. */
export function parseOrigin(source: string): { kind: "chat" | "note" | "source"; id: string } | null {
  const m = /^(chat|note|src):(.+)$/.exec(source);
  return m ? { kind: m[1] === "src" ? "source" : (m[1] as "chat" | "note"), id: m[2] } : null;
}
