// App-wide state: chat summaries, the graph snapshot, usage and toasts.
// Views read it with useApp(selector); selectors must return stored values,
// not new objects, so React can compare them.
import { useSyncExternalStore } from "react";
import {
  api,
  type Chain,
  type ChatSummary,
  type GraphSnapshot,
  type Proposition,
  type Source,
  type Usage,
} from "./api";

export type Toast = {
  id: number;
  message: string;
  tone?: "error";
  action?: { label: string; run: () => void };
};
export type GraphIndex = {
  nodes: Map<string, Proposition>;
  sources: Map<string, Source>;
  /** Chains that conclude each proposition. */
  supportedBy: Map<string, Chain[]>;
  /** Chains each proposition is a premise of. */
  supports: Map<string, Chain[]>;
};
type State = {
  chats?: ChatSummary[];
  chatsError?: string;
  /** Chats waiting out their undo window before the delete is sent. */
  hidden: string[];
  /** Chats with a reply streaming in. */
  busy: string[];
  graph?: GraphSnapshot;
  index?: GraphIndex;
  graphError?: string;
  /** Propositions fetched one by one; null when they no longer exist. */
  cache: Map<string, Proposition | null>;
  cacheVersion: number;
  usage?: Usage;
  toasts: Toast[];
  signedOut: boolean;
};

let state: State = { hidden: [], busy: [], cache: new Map(), cacheVersion: 0, toasts: [], signedOut: false };
const listeners = new Set<() => void>();
export const getApp = () => state;
export function setApp(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) };
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
export function useApp<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state));
}

// Toasts --------------------------------------------------------------------
let toastId = 0;
export function toast(message: string, options: Omit<Toast, "id" | "message"> & { ms?: number } = {}) {
  const { ms = options.action ? 7000 : 4500, ...rest } = options;
  const id = ++toastId;
  setApp((s) => ({ toasts: [...s.toasts.slice(-2), { id, message, ...rest }] }));
  const timer = window.setTimeout(() => dismiss(id), ms);
  timers.set(id, timer);
  return id;
}
const timers = new Map<number, number>();
export function dismiss(id: number) {
  window.clearTimeout(timers.get(id));
  timers.delete(id);
  setApp((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}
export const failure = (e: unknown, fallback = "That didn’t work. Try again.") =>
  e instanceof Error && e.message ? e.message : fallback;

window.addEventListener("fillament:signed-out", () => setApp({ signedOut: true }));

// Chats ---------------------------------------------------------------------
let chatsRequest: Promise<void> | undefined;
export function loadChats() {
  chatsRequest ??= api
    .chats()
    .then(
      (chats) => setApp({ chats, chatsError: undefined }),
      (e) => setApp({ chatsError: failure(e, "Couldn’t load your chats.") }),
    )
    .finally(() => (chatsRequest = undefined));
  return chatsRequest;
}
const byUpdated = (a: ChatSummary, b: ChatSummary) => b.updatedAt.localeCompare(a.updatedAt);
/** Adds or updates a chat in the history list. */
export function upsertChat(chat: Partial<ChatSummary> & { id: string }) {
  setApp((s) => {
    const list = s.chats || [];
    const old = list.find((c) => c.id === chat.id);
    const now = new Date().toISOString();
    const next: ChatSummary = {
      title: "New chat",
      createdAt: now,
      updatedAt: now,
      messages: 0,
      ...old,
      ...chat,
    };
    return { chats: [next, ...list.filter((c) => c.id !== chat.id)].sort(byUpdated) };
  });
}
export function setBusy(id: string, busy: boolean) {
  setApp((s) => ({ busy: busy ? [...new Set([...s.busy, id])] : s.busy.filter((b) => b !== id) }));
}
export async function renameChat(id: string, title: string) {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 120);
  const old = state.chats?.find((c) => c.id === id);
  if (!clean || !old || clean === old.title) return;
  upsertChat({ id, title: clean, updatedAt: old.updatedAt });
  window.dispatchEvent(new CustomEvent("fillament:chat-title", { detail: { id, title: clean } }));
  try {
    await api.renameChat(id, clean);
  } catch (e) {
    upsertChat({ id, title: old.title, updatedAt: old.updatedAt });
    window.dispatchEvent(new CustomEvent("fillament:chat-title", { detail: { id, title: old.title } }));
    toast("Couldn’t rename the chat. " + failure(e), { tone: "error" });
  }
}
// Deleting waits a few seconds so Undo can bring the chat back. Leaving the
// page sends any delete that is still waiting.
const pendingDeletes = new Map<string, number>();
export function deleteChat(id: string, onDeleted?: () => void) {
  if (pendingDeletes.has(id)) return;
  setApp((s) => ({ hidden: [...s.hidden, id] }));
  onDeleted?.();
  const send = () => {
    pendingDeletes.delete(id);
    api.deleteChat(id).then(
      () => {
        setApp((s) => ({ chats: s.chats?.filter((c) => c.id !== id), hidden: s.hidden.filter((h) => h !== id) }));
        window.dispatchEvent(new CustomEvent("fillament:chat-deleted", { detail: id }));
      },
      (e) => {
        setApp((s) => ({ hidden: s.hidden.filter((h) => h !== id) }));
        toast("Couldn’t delete the chat. " + failure(e), { tone: "error" });
      },
    );
  };
  pendingDeletes.set(id, window.setTimeout(send, 6000));
  const toastId = toast("Chat deleted. Its propositions stay in your graph.", {
    ms: 6000,
    action: {
      label: "Undo",
      run: () => {
        window.clearTimeout(pendingDeletes.get(id));
        pendingDeletes.delete(id);
        setApp((s) => ({ hidden: s.hidden.filter((h) => h !== id) }));
        dismiss(toastId);
      },
    },
  });
}
window.addEventListener("pagehide", () => {
  for (const [id, timer] of pendingDeletes) {
    window.clearTimeout(timer);
    void api.deleteChat(id, true).catch(() => {});
  }
  pendingDeletes.clear();
});

// Graph ---------------------------------------------------------------------
function buildIndex(g: GraphSnapshot): GraphIndex {
  const index: GraphIndex = {
    nodes: new Map(g.nodes.map((n) => [n.id, n])),
    sources: new Map(g.sources.map((s) => [s.id, s])),
    supportedBy: new Map(),
    supports: new Map(),
  };
  const add = (map: Map<string, Chain[]>, key: string, chain: Chain) => {
    const list = map.get(key);
    if (list) list.push(chain);
    else map.set(key, [chain]);
  };
  for (const chain of g.chains) {
    add(index.supportedBy, chain.conclusion, chain);
    for (const p of chain.premises) add(index.supports, p, chain);
  }
  return index;
}
export function setGraph(graph: GraphSnapshot) {
  setApp({ graph, index: buildIndex(graph), graphError: undefined });
  schedulePoll();
}
let graphRequest: Promise<void> | undefined;
let graphLoadedAt = 0;
export function loadGraph() {
  graphRequest ??= api
    .graph()
    .then(
      (g) => {
        graphLoadedAt = Date.now();
        setGraph(g);
      },
      (e) => {
        setApp({ graphError: failure(e, "Couldn’t load your graph.") });
        schedulePoll();
      },
    )
    .finally(() => (graphRequest = undefined));
  return graphRequest;
}
/** Loads the graph if it is missing or older than maxAge. */
export function ensureGraph(maxAge = 15000) {
  if (!state.graph || Date.now() - graphLoadedAt > maxAge) return loadGraph();
  return Promise.resolve();
}
/** True while imports or answers are still being read into the graph. */
export function working(g?: GraphSnapshot) {
  return (
    !!g &&
    (g.jobs.some((j) => j.state === "queued" || j.state === "running") ||
      g.sources.some((s) => s.status === "queued" || s.status === "extracting"))
  );
}
// Poll while extraction runs: often on Graph and Sources, slowly elsewhere,
// never in a hidden tab.
let pollTimer = 0;
let watching = false;
export function watchGraph(active: boolean) {
  watching = active;
  schedulePoll();
}
function schedulePoll() {
  window.clearTimeout(pollTimer);
  if (!working(state.graph) || document.hidden) return;
  pollTimer = window.setTimeout(() => void loadGraph(), watching ? 3000 : 10000);
}
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && working(state.graph)) void loadGraph();
  else schedulePoll();
});

/** A proposition by id, from the graph or from single lookups. */
export function lookup(id: string): Proposition | null | undefined {
  return state.index?.nodes.get(id) ?? state.cache.get(id);
}
const inflight = new Set<string>();
/** Fetches propositions the loaded graph doesn't have yet (e.g. new citations). */
export function requestNodes(ids: string[]) {
  const missing = ids.filter((id) => !state.index?.nodes.has(id) && !state.cache.has(id) && !inflight.has(id));
  if (!missing.length) return;
  for (const id of missing) {
    inflight.add(id);
    api.node(id).then(
      (d) => remember(id, d ? d.node : null),
      () => inflight.delete(id),
    );
  }
}
export function remember(id: string, node: Proposition | null) {
  inflight.delete(id);
  setApp((s) => {
    const cache = new Map(s.cache);
    cache.set(id, node);
    return { cache, cacheVersion: s.cacheVersion + 1 };
  });
}
export function rememberAll(nodes: Proposition[]) {
  if (!nodes.length) return;
  setApp((s) => {
    const cache = new Map(s.cache);
    for (const n of nodes) cache.set(n.id, n);
    return { cache, cacheVersion: s.cacheVersion + 1 };
  });
}

export async function deleteNode(id: string) {
  await api.deleteNode(id);
  const g = state.graph;
  if (g)
    setGraph({
      ...g,
      nodes: g.nodes.filter((n) => n.id !== id),
      chains: g.chains.filter((c) => c.conclusion !== id && !c.premises.includes(id)),
    });
  remember(id, null);
}
/** Propositions whose every mention comes from this source. */
export function onlyFrom(sourceId: string): Proposition[] {
  const origin = "src:" + sourceId;
  return (state.graph?.nodes || []).filter(
    (n) => n.provenance.length > 0 && n.provenance.every((p) => p.source === origin),
  );
}
export async function deleteSource(id: string) {
  await api.deleteSource(id);
  const g = state.graph;
  if (!g) return;
  // Mirror the server: drop this source's provenance, then anything left without any.
  const origin = "src:" + id;
  const strip = <T extends { provenance: { source: string }[] }>(item: T) => ({
    ...item,
    provenance: item.provenance.filter((p) => p.source !== origin),
  });
  const nodes = g.nodes.map(strip).filter((n) => n.provenance.length);
  const kept = new Set(nodes.map((n) => n.id));
  const chains = g.chains
    .map(strip)
    .filter((c) => c.provenance.length && kept.has(c.conclusion) && c.premises.every((p) => kept.has(p)));
  setGraph({ ...g, nodes, chains, sources: g.sources.filter((s) => s.id !== id) });
}

// Usage ---------------------------------------------------------------------
export function loadUsage() {
  return api.usage().then(
    (usage) => setApp({ usage }),
    () => {},
  );
}
