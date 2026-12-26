// How well the person knows each proposition (cloud/GRAPH.md): a log of every
// answer that tested one, and the memory state FSRS works out from it. The log
// is the record; the state can always be worked out again. What is shown, the
// chance that they would recall it now, falls with time, so it is never stored.
import { DefaultScheduler } from "ts-fsrs";
import type { Proposition } from "@/lib/schema/graph";
import type { Grade, Recall } from "@/lib/schema/knowledge";
import type { createChats, StoredChat } from "./chats";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { answeredExchanges, type Exchange, type Hidden } from "./teacher";

/** One answer that tested a proposition. `message` holds its question. */
export type Review = {
  chat: string;
  message: string;
  at: string;
  grade: Grade;
  /** What the person said, 0 to 100, kept so answers can be graded again. */
  confidence?: number;
  /** They showed their reasoning. */
  reasoned?: true;
};
/** FSRS's own numbers after the latest answer. */
type State = { stability: number; stabilityFast: number; difficulty: number };
type Entry = { reviews: Review[]; state: State };
type MemoryDoc = {
  version: 1;
  nodes: Record<string, Entry>;
  /** When the answers of chats from before this existed were added. */
  backfilled?: string;
};
export type Tested = { node: string; review: Review };

const AGAIN: Grade = 1;
const HARD: Grade = 2;
const GOOD: Grade = 3;
const EASY: Grade = 4;
/** Up to here the person said they were unsure. */
const UNSURE = 50;
/** Before this day the slider started at 50 %, so 50 % may never have been chosen. */
const SLIDER_UNSET = "2026-12-26";
const SURE = 90;

/** What the person said of their confidence, if they did. */
const stated = (confidence: number | undefined, at: string) => (confidence === UNSURE && at < SLIDER_UNSET ? undefined : confidence);

/** Wrong for certain, without anyone having to read the answer. */
export function failed({ asked, answer }: Exchange) {
  const { question } = asked;
  return question.kind === "choice" && !!answer && answer.choice !== (asked.hidden as Hidden | undefined)?.correct;
}
/**
 * The grade of an answer that showed the person understands: the extractor
 * found so, and it accepts neither a lucky guess nor a right answer for a wrong
 * reason (mayShow in extract.ts, and its prompt). What is left to tell is how
 * easily it came. Good is the ordinary case. Unsure means it was hard to
 * recall. Easy lengthens the memory a lot, so being sure isn't enough: they
 * must also have shown why, which an answer in their own words or a drawing does. What an
 * open microphone picked up is too loose to count as that.
 */
export function gradeShown({ asked, answer, drawing }: Exchange, at: string): Grade {
  const confidence = stated(answer?.confidence, at);
  if (!answer || confidence === undefined) return GOOD;
  if (confidence <= UNSURE) return HARD;
  return confidence >= SURE && (answer.thinking || drawing || asked.question.kind === "open") ? EASY : GOOD;
}

/**
 * Every answer in a chat that tested a proposition. A right one counts for what
 * the graph says it showed; a wrong pick or "I don't know" for what its
 * question was written to test. `missed` adds what a wrong open answer missed,
 * by question, which takes reading it.
 */
export function testedIn(
  chat: Pick<StoredChat, "id" | "messages">,
  nodes: Record<string, Pick<Proposition, "provenance">>,
  missed: { node: string; message: string }[] = [],
): Tested[] {
  const shown = new Map<string, string[]>();
  for (const [node, { provenance }] of Object.entries(nodes))
    for (const p of provenance)
      if (p.source === "chat:" + chat.id && p.messageId) shown.set(p.messageId, [...(shown.get(p.messageId) ?? []), node]);
  const out: Tested[] = [];
  for (const x of answeredExchanges(chat.messages)) {
    const { answer, asked } = x;
    const right = failed(x) ? [] : (shown.get(asked.id) ?? []);
    const wrong = [...(failed(x) ? (asked.tests ?? []) : []), ...missed.filter((m) => m.message === asked.id).map((m) => m.node)];
    const { at } = chat.messages[chat.messages.indexOf(asked) + 1];
    const confidence = stated(answer?.confidence, at);
    const review = (grade: Grade): Review => ({
      chat: chat.id,
      message: asked.id,
      at,
      grade,
      ...(confidence === undefined ? {} : { confidence }),
      ...(answer?.thinking || answer?.text || x.drawing ? { reasoned: true as const } : {}),
    });
    for (const node of right) out.push({ node, review: review(gradeShown(x, at)) });
    for (const node of new Set(wrong)) if (Object.hasOwn(nodes, node) && !right.includes(node)) out.push({ node, review: review(AGAIN) });
  }
  return out;
}

// The version is fixed: another one would read the same answers differently.
let fsrs: ReturnType<typeof load> | undefined;
const load = () => DefaultScheduler({ version: "FSRS-7", enableFuzz: false });
const scheduler = () => (fsrs ??= load());
type Scheduler = Awaited<ReturnType<typeof load>>;

function stateAfter(reviews: Review[], fsrs: Scheduler): State {
  let card = fsrs.newCard({ now: new Date(reviews[0].at) });
  for (const { at, grade } of reviews) ({ card } = fsrs.review({ card, grade, now: new Date(at) }));
  const { stability, stabilityFast, difficulty } = card;
  return { stability, stabilityFast, difficulty };
}
const DAY = 24 * 60 * 60 * 1000;
function recallOf({ reviews, state }: Entry, now: number, fsrs: Scheduler): Recall {
  const last = reviews.at(-1)!;
  const days = Math.max(0, now - Date.parse(last.at)) / DAY;
  const chance = fsrs.model.forgettingCurve(state, days);
  return { now: Math.min(0.99, Math.max(0.01, chance)), testedAt: last.at, last: last.grade, answers: reviews.length };
}

export function createMemory({ s3, bucket, now = () => new Date() }: { s3: Storage; bucket: string; now?: () => Date | number }) {
  const document = createDocument<MemoryDoc>({
    s3,
    bucket,
    path: "graph/memory.json",
    shape: (doc) => ({ ...doc, version: 1, nodes: doc?.nodes ?? {} }),
  });
  /** Adds answers to the log. One that is there already counts once. */
  async function record(account: string, tested: Tested[], { backfilled }: { backfilled?: string } = {}) {
    if (!tested.length && !backfilled) return;
    const fsrs = await scheduler();
    await document.update(account, (doc) => {
      const nodes = { ...doc.nodes };
      const touched = new Set<string>();
      for (const { node, review } of tested) {
        const reviews = nodes[node]?.reviews ?? [];
        // The first grading stands: a log is added to, never rewritten.
        if (reviews.some((r) => r.chat === review.chat && r.message === review.message)) continue;
        nodes[node] = { state: nodes[node]?.state, reviews: [...reviews, review] };
        touched.add(node);
      }
      if (!touched.size && !backfilled) return doc;
      for (const id of touched) {
        const reviews = nodes[id].reviews.toSorted((a, b) => a.at.localeCompare(b.at));
        nodes[id] = { reviews, state: stateAfter(reviews, fsrs) };
      }
      return { ...doc, nodes, ...(backfilled ? { backfilled } : {}) };
    });
  }
  /** What the person would recall now, by proposition. One that was never tested isn't there. */
  async function recall(account: string): Promise<{ recall: Record<string, Recall>; backfilled: boolean }> {
    const [doc, fsrs] = await Promise.all([document.read(account), scheduler()]);
    const at = new Date(now()).getTime();
    return {
      recall: Object.fromEntries(Object.entries(doc.nodes).map(([id, entry]) => [id, recallOf(entry, at, fsrs)])),
      backfilled: Boolean(doc.backfilled),
    };
  }
  const forget = (account: string, node: string) =>
    document.update(account, (doc) => {
      if (!Object.hasOwn(doc.nodes, node)) return doc;
      const { [node]: _, ...nodes } = doc.nodes;
      return { ...doc, nodes };
    });
  /**
   * Adds the answers in every stored chat, without asking Claude. Not
   * recovered: wrong answers, because nothing says which proposition they were
   * about, and propositions recorded before answers were linked.
   */
  async function backfill(
    account: string,
    { chats, nodes }: { chats: Pick<ReturnType<typeof createChats>, "list" | "get">; nodes: Record<string, Proposition> },
  ) {
    const ids = (await chats.list(account)).map((c) => c.id);
    const tested: Tested[] = [];
    while (ids.length)
      for (const chat of await Promise.all(ids.splice(0, 8).map((id) => chats.get(account, id)))) if (chat) tested.push(...testedIn(chat, nodes));
    await record(account, tested, { backfilled: new Date(now()).toISOString() });
    return tested.length;
  }
  return { record, recall, forget, backfill, read: document.read };
}
export type Memory = ReturnType<typeof createMemory>;
