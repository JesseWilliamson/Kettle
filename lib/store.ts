// App-wide state: chat summaries, the graph snapshot and usage.
// Views read it with useApp(selector); selectors must return stored values,
// not new objects, so React can compare them.
import { create } from "zustand";
import { dismiss, toast } from "@/components/toaster";
import {
  api,
  failure,
  type Chain,
  type ChatSummary, type Totals,
  type GraphSnapshot,
  type Job,
  type Proposition,
  type Source,
  type Usage,
} from "./api";
import { startOfDay } from "./review/days";
import { atWork } from "./schema/graph";
import type { Review } from "./schema/review";
import { voice } from "./voice";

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
  totals?: Totals;
  chatsError?: string;
  /** Chats waiting out their undo window before the delete is sent. */
  hidden: string[];
  /** Chats with a reply streaming in. */
  busy: string[];
  graph?: GraphSnapshot;
  index?: GraphIndex;
  graphError?: string;
  /** How far today's review is, and the days with answers. */
  review?: Review;
  startingReview?: boolean;
  /** Background jobs, as last heard: those at work and those that ended lately. */
  jobs: Job[];
  /** Asking after them has failed for a while, so nobody knows how they are now. */
  jobsLost?: boolean;
  /** Propositions fetched one by one; null when they no longer exist. */
  cache: Map<string, Proposition | null>;
  cacheVersion: number;
  usage?: Usage;
  signedOut: boolean;
};

export const useApp = create<State>()(() => ({
  hidden: [],
  busy: [],
  jobs: [],
  cache: new Map(),
  cacheVersion: 0,
  signedOut: false,
}));
export const getApp = useApp.getState;
export const setApp = useApp.setState;

window.addEventListener("learnbetter:signed-out", () => {
  setApp({ signedOut: true });
  voice.stop();
});

// Chats ---------------------------------------------------------------------
let chatsRequest: Promise<void> | undefined;
export function loadChats() {
  chatsRequest ??= api
    .chats()
    .then(
      ({ chats, totals }) => setApp({ chats, totals, chatsError: undefined }),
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
/** A message was sent: the figures go up with it, until the server's come with the next list. */
export const countSent = (answered: boolean) =>
  setApp(({ totals }) => ({ totals: totals && { sent: totals.sent + 1, answered: totals.answered + (answered ? 1 : 0) } }));
export function setBusy(id: string, busy: boolean) {
  setApp((s) => ({ busy: busy ? [...new Set([...s.busy, id])] : s.busy.filter((b) => b !== id) }));
}
export async function renameChat(id: string, title: string) {
  const clean = title.replace(/\s+/g, " ").trim().slice(0, 120);
  const old = getApp().chats?.find((c) => c.id === id);
  if (!clean || !old || clean === old.title) return;
  upsertChat({ id, title: clean, updatedAt: old.updatedAt });
  window.dispatchEvent(new CustomEvent("learnbetter:chat-title", { detail: { id, title: clean } }));
  try {
    await api.renameChat(id, clean);
  } catch (e) {
    upsertChat({ id, title: old.title, updatedAt: old.updatedAt });
    window.dispatchEvent(new CustomEvent("learnbetter:chat-title", { detail: { id, title: old.title } }));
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
        window.dispatchEvent(new CustomEvent("learnbetter:chat-deleted", { detail: id }));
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
  follow();
}
let graphRequest: Promise<void> | undefined;
let graphLoadedAt = 0;
export function loadGraph() {
  if (graphRequest) return graphRequest;
  const turn = ++asked;
  const { groups } = getApp().graph ?? {};
  const looked = ++looks;
  let late = false;
  graphRequest = api
    .graph(startOfDay())
    .then(
      (g) => {
        graphLoadedAt = Date.now();
        graphMisses = 0;
        reached(true);
        hear(g.jobs, turn);
        if (g.review) sawReview(g.review, looked);
        // Groups that were changed here meanwhile are newer than these.
        const mine = getApp().graph?.groups;
        late = !!groups && mine !== groups;
        setGraph(late ? { ...g, groups: mine } : g);
      },
      (e) => {
        graphMisses++;
        reached(false);
        setApp({ graphError: failure(e, "Couldn’t load your graph.") });
        follow();
      },
    )
    .finally(() => {
      graphRequest = undefined;
      if (late) void loadGraph();
    });
  return graphRequest;
}
/** Loads the graph if it is missing or older than maxAge. */
export function ensureGraph(maxAge = 15000) {
  if (!getApp().graph || Date.now() - graphLoadedAt > maxAge) return loadGraph();
  return Promise.resolve();
}
/** True while imports or answers are still being read into the graph. */
export const working = (g?: GraphSnapshot) =>
  !!g && (getApp().jobs.some(atWork) || g.sources.some((s) => s.status === "queued" || s.status === "extracting"));

// Review --------------------------------------------------------------------
/** Looks that crossed on the way: an older one's news is dropped. */
let looks = 0;
let seen = 0;
let reviewLoadedAt = 0;
function sawReview(review: Review, look: number) {
  if (look < seen) return;
  seen = look;
  reviewLoadedAt = Date.now();
  setApp({ review });
}
/** Asks how far today's review is. It also comes with every look at the graph. */
export function loadReview() {
  const look = ++looks;
  return api.review(startOfDay()).then(
    (review) => sawReview(review, look),
    () => {},
  );
}
// A new day may have begun, or another device done some of it.
document.addEventListener("visibilitychange", () => {
  const { review, signedOut } = getApp();
  if (!document.hidden && review && !signedOut && (review.day < startOfDay().day || Date.now() - reviewLoadedAt > 300000)) void loadReview();
});

// Background jobs ------------------------------------------------------------
// While something is at work, a small request every few seconds asks how far the
// jobs are. The whole graph, which is large, is loaded again when one has ended,
// and now and then while someone watches it grow. Nothing is asked in a hidden tab.
const SOON = 1000;
const OFTEN = 3000;
const SELDOM = 10000;
let timer = 0;
/** When it goes off. */
let due = Infinity;
let watching = false;
/** Answers that crossed on the way: requests are counted, and an older one's news is dropped. */
let asked = 0;
let heard = 0;
/** Requests that failed in a row, and of those for the graph alone: it can fail while the small ones don't. */
let misses = 0;
let graphMisses = 0;
/** When each job at work was first heard of, by this computer's clock. */
let since = new Map<string, number>();
function hear(jobs: Job[], turn: number) {
  if (turn < heard) return;
  heard = turn;
  since = new Map(jobs.filter(atWork).map(({ id }) => [id, since.get(id) ?? Date.now()]));
  setApp({ jobs });
}
function reached(ok: boolean) {
  misses = ok ? 0 : misses + 1;
  setApp({ jobsLost: misses > 2 });
}
/** A job that was just started from here, so there is a connection again. */
export function startedJob(job: Job) {
  reached(true);
  hear([job, ...getApp().jobs.filter((j) => j.id !== job.id)], ++asked);
  follow();
}
/** Whether the graph is from before a job ended or, for someone watching it, before one got further. */
function behind({ graph, jobs } = getApp()) {
  if (!graph) return false;
  const known = new Map(graph.jobs.map((j) => [j.id, j]));
  const now = new Set(jobs.filter(atWork).map((j) => j.id));
  return (
    jobs.some((j) => known.get(j.id)?.state !== j.state && (watching || !atWork(j))) ||
    graph.jobs.some((j) => atWork(j) && !now.has(j.id))
  );
}
/** Asks how the background jobs are, and loads the graph again if one has ended. */
export async function checkJobs(): Promise<void> {
  rest();
  if (getApp().signedOut) return;
  const old = () => Date.now() - graphLoadedAt;
  const busy = () => getApp().jobs.some(atWork);
  // Of a large import only the newest jobs are kept: the graph says how the other files are.
  if ((watching || !busy()) && working(getApp().graph) && old() >= SELDOM) return loadGraph();
  const turn = ++asked;
  try {
    hear(await api.jobs(), turn);
    reached(true);
  } catch {
    reached(false);
  }
  // With more at work, another may end soon: load it once for some of them.
  if (behind() && (!busy() || old() >= (watching ? OFTEN : SELDOM))) return loadGraph();
  follow();
}
/** Whether there is anything to ask about. */
const going = ({ graph, jobs, signedOut } = getApp()) => !signedOut && (working(graph) || jobs.some(atWork) || behind());
function rest() {
  window.clearTimeout(timer);
  due = Infinity;
}
function follow() {
  if (document.hidden || !going()) return rest();
  const at = Date.now() + pause();
  // Files imported one after another would otherwise put it off until the last.
  if (at >= due) return;
  rest();
  due = at;
  timer = window.setTimeout(() => void checkJobs(), at - Date.now());
}
/** Most jobs start within a second and take less than a minute. */
function pause() {
  const { jobs } = getApp();
  const missed = jobs.some(atWork) ? misses : Math.max(misses, graphMisses);
  if (missed) return Math.min(60_000, OFTEN * 2 ** missed);
  if (behind() && !jobs.some(atWork)) return SOON;
  const age = Date.now() - Math.max(...jobs.map((j) => since.get(j.id) ?? 0));
  if (age < 2 * SOON && jobs.some((j) => j.state === "queued")) return SOON;
  return Math.min(SELDOM, Math.max(OFTEN, age / 8));
}
/** Someone looks at the graph, or at what is read into it. */
export function watchGraph(active: boolean) {
  watching = active;
  follow();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) rest();
  else if (going()) void checkJobs();
});

/** A proposition by id, from the graph or from single lookups. */
export function lookup(id: string): Proposition | null | undefined {
  return getApp().index?.nodes.get(id) ?? getApp().cache.get(id);
}
const inflight = new Set<string>();
/** Fetches propositions the loaded graph doesn't have yet (e.g. new citations). */
export function requestNodes(ids: string[]) {
  const missing = ids.filter((id) => !getApp().index?.nodes.has(id) && !getApp().cache.has(id) && !inflight.has(id));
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
  const g = getApp().graph;
  if (g)
    setGraph({
      ...g,
      nodes: g.nodes.filter((n) => n.id !== id),
      chains: g.chains.filter((c) => c.conclusion !== id && !c.premises.includes(id)),
    });
  remember(id, null);
}

// Usage ---------------------------------------------------------------------
let usageLoadedAt = 0;
export function loadUsage() {
  usageLoadedAt = Date.now();
  return api.usage().then(
    (usage) => setApp({ usage }),
    () => {},
  );
}
// Another device may have spent some of it, or a new month may have begun.
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && Date.now() - usageLoadedAt > 300000) void loadUsage();
});
