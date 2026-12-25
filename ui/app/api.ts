// Client for the knowledge-graph API in cloud/GRAPH.md. Every route is a
// same-origin POST with a JSON body, signed in with the session cookie.
import { accountFetch } from "../../account";
import type { Answer, Question } from "./teacher/types";
import { chatGrant, loadUsage, type ChatGrant, type Usage } from "../cloudAi";

export type Provenance = { source: string; messageId?: string };
export type Proposition = {
  id: string;
  name: string;
  statement: string;
  aliases: string[];
  createdAt: string;
  provenance: Provenance[];
};
export type Chain = {
  id: string;
  premises: string[];
  conclusion: string;
  createdAt: string;
  provenance: Provenance[];
};
export type SourceStatus = "queued" | "extracting" | "done" | "partial" | "failed";
export type Source = {
  id: string;
  name: string;
  path: string;
  chars: number;
  importedAt: string;
  status: SourceStatus;
  error?: string;
  stats?: { propositions: number; chains: number; linked: number };
};
export type JobState = "queued" | "running" | "done" | "failed";
export type Job = {
  id: string;
  kind: "source" | "chat";
  target: string;
  state: JobState;
  createdAt: string;
  updatedAt: string;
  error?: string;
};
export type Step = { tool: string; label: string; detail?: string };
export type ChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: string;
  steps?: Step[];
  usd?: number;
  /** User messages: ids of the propositions attached as context. */
  attachments?: string[];
  /** Assistant messages: the question the reply ended with (cloud/TEACHER.md). */
  question?: Question;
  /** User messages: the answer to the question before it. */
  answer?: Answer;
  /** Assistant messages: why the reply ended early. */
  error?: string;
};
export type Chat = { id: string; title: string; createdAt: string; updatedAt: string; messages: ChatMessage[] };
export type ChatSummary = { id: string; title: string; createdAt: string; updatedAt: string; messages: number };
export type GraphSnapshot = { nodes: Proposition[]; chains: Chain[]; sources: Source[]; jobs: Job[] };
export type NodeDetail = { node: Proposition; supports: Chain[]; supportedBy: Chain[] };
export type { ChatGrant, Usage };

/** The longest text one import accepts (cloud/GRAPH.md: ≤ 2 MB). */
export const importLimit = 2 * 1024 * 1024;

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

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
            ? "Fillament had a problem. Try again in a moment."
            : "That didn’t work. Try again.";

async function call<T>(path: string, body: object = {}, timeout = 20000, signal?: AbortSignal): Promise<T> {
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
    if (signal?.aborted) throw e;
    throw new ApiError(
      e instanceof DOMException && e.name === "TimeoutError"
        ? "Fillament took too long to respond. Try again."
        : "Couldn’t reach Fillament. Check your connection.",
      0,
    );
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (r.status === 401) window.dispatchEvent(new Event("fillament:signed-out"));
    throw new ApiError(typeof data?.error === "string" && data.error ? data.error : fallback(r.status), r.status);
  }
  return data as T;
}

// The graph core returns arrays; accept id-keyed records too.
const list = <T>(value: unknown): T[] =>
  Array.isArray(value) ? value : value && typeof value === "object" ? (Object.values(value) as T[]) : [];

export const api = {
  /** `/v2/chats` — summaries, newest first. */
  chats: () => call<{ chats: ChatSummary[] }>("/v2/chats").then((r) => list<ChatSummary>(r.chats)),
  /** `/v2/chats/get` */
  chat: (id: string) =>
    call<Chat>("/v2/chats/get", { id }).then((c) => ({ ...c, messages: list<ChatMessage>(c.messages) })),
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
  /** `/v2/graph` — the whole graph with sources and recent jobs. */
  graph: () =>
    call<GraphSnapshot>("/v2/graph", {}, 30000).then(
      (g): GraphSnapshot => ({
        nodes: list<Proposition>(g.nodes),
        chains: list<Chain>(g.chains),
        sources: list<Source>(g.sources),
        jobs: list<Job>(g.jobs),
      }),
    ),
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
  /** `/v2/graph/search` */
  search: (query: string, limit = 8) =>
    call<{ nodes: Proposition[] }>("/v2/graph/search", { query, limit }).then((r) => list<Proposition>(r.nodes)),
  /** `/v2/graph/import` — extraction runs later in the worker. */
  importSource: (path: string, text: string, signal?: AbortSignal) =>
    call<{ source: Source; job: Job }>("/v2/graph/import", { path, text }, 120000, signal),
  /** `/v2/graph/extract` — job is null when the chat has no new answers to check. */
  extractChat: (chatId: string) => call<{ job: Job | null }>("/v2/graph/extract", { chatId }),
  /** `/v2/graph/delete` with a proposition id; chains that use it go too. */
  deleteNode: (nodeId: string) => call<{ ok: true }>("/v2/graph/delete", { nodeId }),
  /** `/v2/graph/delete` with a source id; what only it supports goes too. */
  deleteSource: (sourceId: string) => call<{ ok: true }>("/v2/graph/delete", { sourceId }),
  /** `/v2/usage` */
  usage: (): Promise<Usage> => loadUsage(),
  /** `/v2/ai` — a short-lived grant for the chat stream. */
  chatGrant: (): Promise<ChatGrant> => chatGrant(),
};

/** `chat:<id>` → chat id, `src:<id>` → source id. */
export function parseOrigin(source: string): { kind: "chat" | "source"; id: string } | null {
  const m = /^(chat|src):(.+)$/.exec(source);
  return m ? { kind: m[1] === "chat" ? "chat" : "source", id: m[2] } : null;
}
