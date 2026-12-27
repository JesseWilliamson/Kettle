// How many new words, which, and when. New words are what makes the work of the
// days after, so the pace gives way as soon as reviews pile up.
import type { Review, Word } from "../types";
import { dayOf, type Known } from "./memory";
import { bare } from "./text";

export const PACES = [4, 8, 12, 20];
export const USUAL_PACE = 8;
/** Reviews waiting, in days' worth of new words, at which the pace halves and stops. */
const SLOWER = 4;
const STOP = 8;

export const isDue = (k: Known, now: number) => (!!k.recognise && k.recognise.due <= now) || (!!k.recall && k.recall.due <= now);

export type Room = { left: number; metToday: number; due: number; why?: "enough" | "backlog" };
/** How many words may still be met today. */
export function roomToday({ pace, known, reviews, now }: { pace: number; known: Iterable<Known>; reviews: Iterable<Review[]>; now: number }): Room {
  let metToday = 0;
  for (const log of reviews) if (log.length && dayOf(log[0].at) === dayOf(now)) metToday++;
  // What was met today comes back today and is no backlog.
  let due = 0;
  for (const k of known) if (k.stage !== "unmet" && isDue(k, now) && dayOf((k.recognise ?? k.recall)!.last) !== dayOf(now)) due++;
  const most = due >= pace * STOP ? 0 : due >= pace * SLOWER ? Math.ceil(pace / 2) : pace;
  const left = Math.max(0, most - metToday);
  return { left, metToday, due, ...(left ? {} : { why: metToday >= pace ? "enough" : "backlog" }) };
}

/** Whether two words get in each other's way when both are new: words of one kind
    and theme (red, blue, green), and words that differ only in their marks. */
export const clash = (a: Word, b: Word) => a.id !== b.id && ((a.theme === b.theme && a.type === b.type) || bare(a.text) === bare(b.text));

/** The next words to meet, in the deck's order, without any that clash with each
    other or with words that aren't firm yet. When nothing else is left, they come anyway. */
export function nextNew(words: Word[], known: (word: Word) => Known, count: number): Word[] {
  if (count <= 0) return [];
  const unmet = words.filter((w) => known(w).stage === "unmet").sort((a, b) => a.rank - b.rank);
  const unsure = words.filter((w) => known(w).stage === "new");
  const chosen: Word[] = [];
  for (const w of unmet) if (chosen.length < count && ![...unsure, ...chosen].some((o) => clash(w, o))) chosen.push(w);
  for (const w of unmet) if (chosen.length < count && !chosen.includes(w) && !chosen.some((o) => clash(w, o))) chosen.push(w);
  return chosen;
}

/** Whether a conversation may bring in another word: the one before has to have
    come up again first, or to have been used. */
export function settled(turns: { role: string; fresh?: string[]; lines?: { words: { base: string }[] }[]; used?: { text: string; right: boolean }[] }[], same: (a: string, b: string) => boolean): boolean {
  const at = turns.findLastIndex((t) => !!t.fresh?.length);
  if (at < 0) return true;
  const after = turns.slice(at + 1).filter((t) => t.role === "tutor");
  return turns[at].fresh!.every((word) => {
    const again = after.filter((t) => t.lines?.some((l) => l.words.some((w) => same(w.base, word)))).length;
    return again >= 2 || after.some((t) => t.used?.some((u) => u.right && same(u.text, word)));
  });
}
