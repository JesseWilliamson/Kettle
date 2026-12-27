// How well the person knows each proposition (cloud/GRAPH.md): a log of every
// answer that tested one, and the memory state FSRS works out from it. The log
// is the record; the state can always be worked out again. What is shown, the
// chance that they would recall it now, falls with time, so it is never stored.
// Until an answer has shown that they understand a proposition there is nothing
// to recall: it is a gap, at 0, or was explained to them, which counts for little.
// Answers in practice say in what form they were asked for, and count for as
// much as that form proves (cloud/PRACTICE.md).
import { DefaultScheduler } from "ts-fsrs";
import { afterRight, afterWrong, ceiling, shownIn, stronger, testOf, type Part } from "@/lib/practice/evidence";
import type { Demand, FormId, Place } from "@/lib/practice/forms";
import type { Proposition } from "@/lib/schema/graph";
import { fromAnswers, type Grade, type Recall } from "../schema/knowledge";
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
  /** Practice only, all of the rest. What was asked for. Answers in chats have none and count in full. */
  form?: FormId;
  demand?: Demand;
  /** How this proposition came out of it, when that isn't what the grade says. */
  as?: Part;
  /** What it was answered on. */
  on?: Place;
};
/** FSRS's own numbers after the latest answer. */
type State = { stability: number; stabilityFast: number; difficulty: number };
type Entry = { reviews: Review[]; state: State };
export type MemoryDoc = {
  version: 1;
  nodes: Record<string, Entry>;
  /** When the answers of chats from before this existed were added. */
  backfilled?: string;
  /** Answers about propositions that were deleted since: they were given all the same. */
  gone?: Pick<Review, "chat" | "message" | "at">[];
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
 * question was written to test, and any answer for a gap it showed. `missed`
 * adds what a wrong open answer missed, by question, which takes reading it.
 */
export function testedIn(
  chat: Pick<StoredChat, "id" | "messages">,
  nodes: Record<string, Pick<Proposition, "provenance">>,
  missed: { node: string; message: string }[] = [],
): Tested[] {
  const shown = new Map<string, string[]>();
  const gaps = new Map<string, string[]>();
  const add = (to: typeof shown, key: string, node: string) => to.set(key, [...(to.get(key) ?? []), node]);
  for (const [node, { provenance }] of Object.entries(nodes))
    for (const p of provenance) {
      if (p.source !== "chat:" + chat.id || !p.messageId) continue;
      if (!p.how) add(shown, p.messageId, node);
      else if (p.how === "gap") add(gaps, p.messageId + " " + p.at, node);
    }
  const out: Tested[] = [];
  for (const x of answeredExchanges(chat.messages)) {
    const { answer, asked } = x;
    const right = failed(x) ? [] : (shown.get(asked.id) ?? []);
    const { at } = chat.messages[chat.messages.indexOf(asked) + 1];
    const wrong = [
      ...(failed(x) ? (asked.tests ?? []) : []),
      ...missed.filter((m) => m.message === asked.id).map((m) => m.node),
      // By time too: the reply that asked may have noted a gap of its own.
      ...(gaps.get(asked.id + " " + at) ?? []),
    ];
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
export const scheduler = () => (fsrs ??= load());
export type Scheduler = Awaited<ReturnType<typeof load>>;

const DAY = 24 * 60 * 60 * 1000;
const daysTo = (now: number, { at }: Pick<Review, "at">) => Math.max(0, now - Date.parse(at)) / DAY;

/** Between two states, `weight` of the way to the second. FSRS multiplies stability, so its mean is geometric. */
function between(a: State, b: State, weight: number): State {
  const mean = (x: number, y: number) => Math.exp((1 - weight) * Math.log(x) + weight * Math.log(y));
  return {
    stability: mean(a.stability, b.stability),
    stabilityFast: mean(a.stabilityFast, b.stabilityFast),
    difficulty: (1 - weight) * a.difficulty + weight * b.difficulty,
  };
}
/** Where someone stood right after their latest answer. */
export type Standing = {
  /** How fast they forget it from there. */
  state: State;
  /** The chance that they had it then. */
  chance: number;
  /** What that rests on; "chat" for answers without a form. */
  basis?: FormId | "chat";
};
/**
 * Reads the log from its start. FSRS takes a wrong answer for the start of
 * learning it again, with the right one just seen, so its curve is back at the
 * top. But they have only shown that they couldn't do it: each wrong answer in
 * a chat halves what the chance was just before the first of them, and a right
 * one ends that. An answer in practice moves the chance by what its form
 * proves, and FSRS's state as far as the answer is believed.
 */
export function standingAfter(reviews: Review[], fsrs: Scheduler): Standing {
  let at: Standing | undefined;
  reviews.forEach((review, i) => {
    const before = reviews[i - 1];
    const days = before ? daysTo(Date.parse(review.at), before) : 0;
    const step = (rating: Grade): State => fsrs.model.step({ memoryState: at?.state ?? null, elapsedDays: days, rating });
    const now = at ? at.chance * fsrs.model.forgettingCurve(at.state, days) : undefined;
    const wrong = review.grade === AGAIN;
    if (!review.form) {
      const was = now === undefined ? 1 : before.grade === AGAIN ? at!.chance : now;
      at = { state: step(review.grade), chance: wrong ? was / 2 : 1, ...(wrong ? {} : { basis: "chat" }) };
      return;
    }
    const { form, as } = review;
    const test = testOf(form, as);
    const right = (): Standing => {
      // Whoever missed it was told the answer since.
      const q = afterRight(Math.max(now ?? 0, TOLD), test);
      return { state: between(at?.state ?? step(AGAIN), step(wrong ? HARD : review.grade), q), chance: Math.max(now ?? 0, Math.min(ceiling(test), q)) };
    };
    const missed = (): Standing => {
      const q = afterWrong(now ?? TOLD, test);
      return { state: at ? between(at.state, step(AGAIN), 1 - q) : step(AGAIN), chance: q };
    };
    if (as === "half") {
      const [a, b] = [missed(), right()];
      at = { state: between(a.state, b.state, 0.5), chance: (a.chance + b.chance) / 2, basis: at?.basis };
    } else if (wrong) at = { ...missed(), ...(as === "reason" || form !== "solve" ? {} : { basis: at?.basis }) };
    else at = { ...right(), basis: at?.basis === "chat" ? "chat" : stronger(at?.basis, shownIn(form, as)) };
  });
  return at!;
}
/** What a log says about someone at a point in time. */
export function recallOf({ reviews }: Pick<Entry, "reviews">, now: number, fsrs: Scheduler): Recall {
  const last = reviews.at(-1)!;
  const { state, chance, basis } = standingAfter(reviews, fsrs);
  const would = fsrs.model.forgettingCurve(state, daysTo(now, last)) * chance;
  return { now: Math.min(0.99, Math.max(0.01, would)), testedAt: last.at, last: last.grade, answers: reviews.length, ...(basis && basis !== "chat" ? { basis } : {}) };
}
/** When someone's memory will have faded to 90 %, in ms: the time to ask again. */
export const fadesAt = (reviews: Review[], fsrs: Scheduler) =>
  Date.parse(reviews.at(-1)!.at) + fsrs.model.nextInterval(standingAfter(reviews, fsrs).state, 0.9) * DAY;

/** When each answer that tested something was given, once each, wherever that was. What was only said in a chat isn't an answer. */
export function answersIn({ nodes, gone = [] }: Pick<MemoryDoc, "nodes" | "gone">) {
  const at = new Map<string, string>();
  for (const r of [...gone, ...Object.values(nodes).flatMap((n) => n.reviews)]) if (!r.message.startsWith("said:")) at.set(r.chat + " " + r.message, r.at);
  return [...at.values()].sort();
}

/** What following an explanation is worth: a guess, so it doesn't fall with time. */
const TOLD = 0.3;
/** Whether an answer has ever shown that they understand it. */
export const demonstrated = (node?: Pick<Proposition, "provenance">, reviews: Review[] = []) =>
  reviews.some((r) => r.grade !== AGAIN) || !!node?.provenance.some(fromAnswers);
/** Where someone stands on what they haven't shown: the latest of what happened counts. */
function unshown(node: Pick<Proposition, "provenance"> | undefined, reviews: Review[]): Recall["unshown"] {
  if (demonstrated(node, reviews)) return;
  return [
    ...reviews.map(({ at }) => ({ how: "gap" as const, at })),
    ...(node?.provenance ?? []).flatMap(({ how, at = "" }) => (how ? [{ how, at }] : [])),
  ]
    .sort((a, b) => a.at.localeCompare(b.at))
    .at(-1)?.how;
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
        nodes[id] = { reviews, state: standingAfter(reviews, fsrs).state };
      }
      return { ...doc, nodes, ...(backfilled ? { backfilled } : {}) };
    });
  }
  /** What the person would recall now, by proposition. One that nothing is known about isn't there. */
  async function recall(
    account: string,
    propositions: Record<string, Pick<Proposition, "provenance">> = {},
  ): Promise<{ recall: Record<string, Recall>; backfilled: boolean }> {
    const [doc, fsrs] = await Promise.all([document.read(account), scheduler()]);
    const at = new Date(now()).getTime();
    const known = Object.fromEntries(Object.entries(doc.nodes).map(([id, entry]) => [id, recallOf(entry, at, fsrs)]));
    for (const id of new Set([...Object.keys(doc.nodes), ...Object.keys(propositions)])) {
      const how = unshown(propositions[id], doc.nodes[id]?.reviews ?? []);
      if (how) known[id] = { ...(known[id] ?? { answers: 0 }), now: how === "gap" ? 0 : TOLD, unshown: how };
    }
    return {
      recall: known,
      backfilled: Boolean(doc.backfilled),
    };
  }
  const forget = (account: string, node: string) =>
    document.update(account, (doc) => {
      if (!Object.hasOwn(doc.nodes, node)) return doc;
      const { [node]: entry, ...nodes } = doc.nodes;
      return { ...doc, nodes, gone: [...(doc.gone ?? []), ...entry.reviews.map(({ chat, message, at }) => ({ chat, message, at }))] };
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
