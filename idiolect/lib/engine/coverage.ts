// How much of a text its reader has met before. Claude is asked to keep to the
// words someone knows; this counts whether it did.
import type { Coverage, Line } from "../types";
import { keyOf } from "./text";

/** Reading and listening go well from about here (docs/METHOD.md). */
export const TARGET = 0.95;

/** Whether a word is met, or is made of nothing but words that are: "cà phê đen". */
export function covers(lang: string, met: Set<string>, text: string): boolean {
  const key = keyOf(lang, text);
  if (!key || /^[\p{N}\p{P}\s]+$/u.test(key) || met.has(key)) return true;
  const parts = key.split(" ");
  const from = (at: number): boolean => at === parts.length || parts.some((_, i) => i >= at && met.has(parts.slice(at, i + 1).join(" ")) && from(i + 1));
  return parts.length > 1 && from(0);
}
export const metSet = (lang: string, words: string[]) => new Set(words.map((w) => keyOf(lang, w)));

export function coverageOf(lang: string, met: Set<string>, lines: Line[]): Coverage {
  const words = lines.flatMap((l) => l.words).filter((w) => !w.name && /\p{L}/u.test(w.t));
  const unmet = words.filter((w) => !covers(lang, met, w.base) && !covers(lang, met, w.t));
  return { words: words.length, met: words.length - unmet.length, unmet: [...new Map(unmet.map((w) => [keyOf(lang, w.base), w.base])).values()] };
}
/** `allowed`: how many different new words were asked for. Beginners' sentences
    are so short that one new word is already a third of them, so what counts
    there is how many there are, not their share. */
export const tooHard = (c: Coverage, allowed: number) => c.unmet.length > allowed && (c.unmet.length > allowed + 1 || c.met / Math.max(1, c.words) < TARGET);
