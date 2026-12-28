// When Pronunciada doubts that a recording is of its phrase at all.
//
// Outside its ten main languages it also writes down what it hears, and compares
// that with the one way its dictionary says the phrase. If too much differs it
// warns and lowers the number of every word, also for one in six of the short
// Vietnamese phrases that natives read. But for each sound it says how well the
// recording fits with it, which tells the right phrase from another one far
// better. The limits here are measured: cloud/SPEECH.md, "When the judge doubts".
// cloud/sounds/doubt.mjs measures again, and Node reads this file for it as it is.
import type { SentenceScore, WordScore } from "pronunciada";

const DOUBT = /reading of this text/i;
/** Whether one of these warnings says so. */
export const isDoubted = (warnings?: readonly string[]) => !!warnings?.some((w) => DOUBT.test(w));

/** From here on the recording is of the phrase. Another phrase has about -11. */
const PHRASE = -5.5;
/** Below this, a word of it was probably another one. */
const WORD = -7;

const within = (n: unknown, least: number, most: number) => (typeof n === "number" ? Math.min(most, Math.max(least, n)) : least);
/** How well a recording fits these sounds, as a mean of log-likelihood ratios.
    `llr_del` compares it with the same phrase without the sound, `llr_sub` with the
    best other sound in its place, so that one is never above 0. */
function fit(sounds: WordScore["phones"]) {
  const sum = sounds.reduce((sum, s) => sum + within(s.llr_del, -8, 8) + within(s.llr_sub, -10, 0), 0);
  return sounds.length ? sum / sounds.length : -Infinity;
}
/** The least clear sound of a word says how clear it is. Where the recording doesn't fit the word, its low number stays. */
const numberOf = (w: WordScore) => {
  const least = Math.min(...w.phones.map((s) => s.prob));
  return w.omitted || !w.phones.length ? w.prob : fit(w.phones) < WORD ? Math.min(least, w.prob) : least;
};

/** The score without the doubt, if the recording fits the phrase after all: the
    warning is gone, and the numbers come from the sounds, which are never lowered. */
export function settle(score: SentenceScore): SentenceScore {
  if (!isDoubted(score.warnings) || fit(score.words.flatMap((w) => w.phones)) < PHRASE) return score;
  const words = score.words.map((w) => ({ ...w, prob: numberOf(w) }));
  // The geometric mean, as Pronunciada has it for short phrases.
  const prob = Math.exp(words.reduce((sum, w) => sum + Math.log(Math.max(w.prob, 1e-4)), 0) / words.length);
  return { ...score, prob, words, warnings: score.warnings.filter((w) => !DOUBT.test(w)) };
}
