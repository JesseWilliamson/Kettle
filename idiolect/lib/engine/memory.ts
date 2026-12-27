// What someone remembers, worked out from the log of their reviews with FSRS-7
// (ts-fsrs). Two memories for each word: knowing it when it is met (recognise)
// and finding it when it is needed (recall). They grow at different speeds, and
// conversation needs the second. Nothing here is stored: a better model can
// read the same log again.
import { FSRS7Model, FSRS7_DEFAULT_WEIGHTS } from "ts-fsrs/models/fsrs-7";
import type { Grade, Review, Skill } from "../types";

const model = FSRS7Model.create({ config: { weights: FSRS7_DEFAULT_WEIGHTS } });
type State = Parameters<typeof model.forgettingCurve>[0];

export const DAY = 86_400_000;
/** A word comes back when the chance to remember it has fallen to this. */
export const RETENTION = 0.9;
/** A day of learning ends at four in the morning, not at midnight. */
const DAY_ENDS_H = 4;
export function dayOf(at: number): number {
  const d = new Date(at);
  d.setHours(d.getHours() - DAY_ENDS_H);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), DAY_ENDS_H).getTime();
}
const dayAfter = (at: number) => {
  const d = new Date(dayOf(at));
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, DAY_ENDS_H).getTime();
};

/** One memory of one word. */
export type Memory = {
  state: State;
  last: number;
  grade: Grade;
  /** When it should come back. */
  due: number;
  /** In days: how long until the chance has fallen to RETENTION. */
  lasts: number;
  /** Days on which it was remembered, after the day it was met. */
  days: number;
};

/** A right recall shows the word is recognised too, so it counts for both. The
    other way round proves nothing. */
const countsFor = (skill: Skill) => (r: Review) => r.skill === skill || (skill === "recognise" && r.skill === "recall" && r.grade > 1);

/** `reviews`: of one word, in the order of time. */
export function memoryOf(reviews: Review[], skill: Skill): Memory | undefined {
  let state: State | null = null;
  let last: Review | undefined;
  let first = 0;
  const days = new Set<number>();
  for (const r of reviews) {
    if (!countsFor(skill)(r)) continue;
    state = model.step({ memoryState: state, elapsedDays: last ? Math.max(0, r.at - last.at) / DAY : 0, rating: r.grade });
    first ||= dayOf(r.at);
    if (r.grade > 1 && dayOf(r.at) !== first) days.add(dayOf(r.at));
    last = r;
  }
  if (!state || !last) return;
  const lasts = model.nextInterval(state, RETENTION);
  // Once it was right it rests until another day: a night between does more than an hour.
  return { state, last: last.at, grade: last.grade, lasts, days: days.size, due: last.grade === 1 ? last.at : Math.max(last.at + lasts * DAY, dayAfter(last.at)) };
}
/** The chance that it would be remembered now. */
export const chance = (m: Memory, now: number) => model.forgettingCurve(m.state, Math.max(0, now - m.last) / DAY);

/** unmet, then new until it was remembered on another day, then known, and
    lasting once it holds for three weeks. */
export type Stage = "unmet" | "new" | "known" | "lasting";
export type Known = { stage: Stage; recognise?: Memory; recall?: Memory };
export const LASTING_DAYS = 21;
export function knownOf(reviews: Review[] = []): Known {
  const recognise = memoryOf(reviews, "recognise");
  const recall = memoryOf(reviews, "recall");
  const stage = !recognise ? "unmet" : !recognise.days || recognise.grade === 1 ? "new" : recognise.lasts < LASTING_DAYS ? "known" : "lasting";
  return { stage, recognise, recall };
}

/** How well the forecasts held: each review on a later day than the one before
    it, with the chance FSRS gave it. Someone's own evidence that this works for them. */
export function calibration(logs: Iterable<Review[]>): { reviews: number; forecast: number; remembered: number } {
  let reviews = 0;
  let forecast = 0;
  let remembered = 0;
  for (const log of logs)
    for (const skill of ["recognise", "recall"] as const) {
      const mine = log.filter(countsFor(skill));
      mine.forEach((r, i) => {
        // Only those that tested this skill, from cards: a conversation chooses its words.
        if (!i || r.skill !== skill || r.from !== "cards" || dayOf(r.at) === dayOf(mine[i - 1].at)) return;
        reviews++;
        forecast += chance(memoryOf(mine.slice(0, i), skill)!, r.at);
        if (r.grade > 1) remembered++;
      });
    }
  return { reviews, forecast: reviews ? forecast / reviews : 0, remembered: reviews ? remembered / reviews : 0 };
}
