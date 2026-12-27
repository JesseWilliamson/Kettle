// The order of a round of cards. Every word leaves it only after a right answer,
// however many tries that takes, and not again on the same day: the next one
// comes after a night (memory.ts). Between two showings of a word lie others, so
// the answer has to be remembered and isn't still in the ear.
import type { Grade, Word } from "../types";
import { chance, type Known } from "./memory";
import { clash, isDue } from "./pace";

/** meet: shown with its meaning. */
export type Step = { word: Word; do: "meet" | "recognise" | "recall"; again?: true };
/** Cards between two showings of one word, where there are enough. */
export const GAP = 3;
export const MOST_REVIEWS = 30;

const insert = (queue: Step[], step: Step, at = GAP) => queue.toSpliced(Math.min(at, queue.length), 0, step);

/** The words that are due, the likeliest to be forgotten first, and apart from
    those that look or mean alike; new words spread between them. */
export function plan(words: Word[], known: (w: Word) => Known, fresh: Word[], now: number): Step[] {
  const due = words.flatMap((word): (Step & { chance: number })[] => {
    const k = known(word);
    if (k.stage === "unmet") return [];
    const recall = k.recall && k.recall.due <= now;
    const recognise = k.recognise && k.recognise.due <= now;
    // Asked both ways in one round, the first would give the second away.
    if (recall) return [{ word, do: "recall", chance: chance(k.recall!, now) }];
    if (recognise) return [{ word, do: "recognise", chance: chance(k.recognise!, now) }];
    return !k.recall && k.recognise!.grade > 1 ? [{ word, do: "recall", chance: 0.5 }] : [];
  });
  const waiting = due.sort((a, b) => a.chance - b.chance).slice(0, MOST_REVIEWS).map(({ word, do: what }): Step => ({ word, do: what }));
  const out: Step[] = [];
  while (waiting.length) {
    const before = out.slice(-2);
    const i = waiting.findIndex((s) => !before.some((b) => clash(b.word, s.word)));
    out.push(...waiting.splice(Math.max(0, i), 1));
  }
  const every = Math.max(1, Math.floor(out.length / (fresh.length + 1)));
  fresh.forEach((word, i) => out.splice(Math.min(out.length, i * (every + 1) + Math.min(1, out.length)), 0, { word, do: "meet" }));
  return out;
}

/** The queue after its first card was answered. */
export function next(queue: Step[], grade: Grade, known: (w: Word) => Known): Step[] {
  const [step, ...rest] = queue;
  const { word } = step;
  if (step.do === "meet") return insert(rest, { word, do: "recognise" });
  // A right answer always comes last.
  if (grade === 1) return insert(rest, { word, do: step.do, again: true });
  // A word that was just recognised for the first time is then asked for the other way round.
  if (step.do === "recognise" && !known(word).recall) return insert(rest, { word, do: "recall" });
  return rest;
}
export const anythingDue = (words: Word[], known: (w: Word) => Known, now: number) => words.filter((w) => isDue(known(w), now)).length;
