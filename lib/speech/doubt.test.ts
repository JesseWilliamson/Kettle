import type { SentenceScore, WordScore } from "pronunciada";
import { expect, test } from "vitest";
import { settle } from "./doubt";
import { isWeak, verdict } from "./scores";
import { readingOf } from "./reading";

const DOUBT = "the recording does not seem to be a reading of this text";
type Heard = [text: string, prob: number, ...sounds: [ipa: string, prob: number, llr_sub?: number, llr_del?: number][]];
const score = (words: Heard[], more: Partial<SentenceScore> = {}) =>
  ({
    prob: 0.01,
    warnings: ["no_pron:x", DOUBT],
    words: words.map(([text, prob, ...sounds]) => ({ text, prob, start: 0, end: 1, phones: sounds.map(([ipa, prob, llr_sub, llr_del]) => ({ ipa, prob, start: 0, end: 1, llr_sub, llr_del })) }) as unknown as WordScore),
    ...more,
  }) as SentenceScore;
const said = (s: SentenceScore) => readingOf(s, { seconds: 2, judge: "pronunciada 1.6.0 · vi", lang: "vi" });

// What Pronunciada said of real recordings (cloud/SPEECH.md, "When the judge doubts").
const NATIVE = score([
  ["tráng", 0.251, ["ʈ", 1, -3.9, 2], ["aː", 0.97, -6, 0.6], ["ŋ", 0.99, -5, 4.3]],
  ["trộn", 0.142, ["ʈ", 0.95, -8.1, 0.9], ["o", 0.99, -1.2, 5.2], ["ŋ", 0.97, -5.1, 1.9]],
]);

test("a phrase that Pronunciada doubts, but whose sounds fit, gets the numbers of its sounds", () => {
  const reading = said(NATIVE);
  expect(reading.words.map((w) => w.prob)).toEqual([0.97, 0.95]);
  expect(reading.prob).toBeCloseTo(0.96, 2);
  expect(reading).not.toHaveProperty("warnings");
  expect(verdict("vi", reading)).toBe("Every word is clear, tones aside.");
});

test("a word exchanged for another one is the one that isn’t clear", () => {
  // “Các bài hát” was said, and “trong những đội”.
  const last = said(score([
    ["các", 0.984, ["k", 1, -0.6, 4.3], ["aː", 0.99, -6.6, 1.4], ["k̚", 1, -4.4, 1.9]],
    ["bài", 0.99, ["ɓ", 1, -1, 4.9], ["aː", 1, -4.4, 4.3], ["j", 1, -4.8, 0.2]],
    ["luận", 0.0001, ["l", 0.01, -9.9, -3.2], ["w", 0.83, -6.1, -0.7], ["ə", 0.55, -8.5, -1], ["n", 0.84, -4.4, 0.3]],
  ]));
  expect(last.words.map(isWeak)).toEqual([false, false, true]);
  // Each of its sounds passes alone, but together they fit another word better: then Pronunciada's own number stays.
  const first = said(score([
    ["tháng", 0.208, ["tʰ", 0.63, -8.2, 0.2], ["aː", 0.94, -8, -0.8], ["ŋ", 0.81, -6.7, 1.3]],
    ["những", 0.994, ["ɲ", 1, -4.1, 3.6], ["ɯ", 1, -3.7, 1.7], ["ŋ", 1, -0.5, 8]],
    ["đội", 0.095, ["ɗ", 0.99, -1.2, 3.4], ["o", 0.24, -4.7, -0.8], ["j", 0.85, -7.4, -2.1]],
  ]));
  expect(first.words.map((w) => w.prob)).toEqual([0.208, 1, 0.24]);
});

test("another phrase, a hum, and sounds without these numbers stay unmatched", () => {
  const other = score([
    ["hơn", 0.005, ["h", 0.19, -20.8, -0.3], ["əː", 0.89, -25.8, 2], ["n", 0.21, -16.1, -0.2]],
    ["vì", 0.001, ["v", 0.03, -15, -4.2], ["i", 0.14, -18.9, -0.9]],
  ]);
  const hum = score([["nói", 0.001, ["n", 0.75, -76, 0.5], ["ɔ", 0.61, -78.2, -1.1], ["j", 0.88, -76, 1.7]]]);
  const without = score([["tráng", 0.251, ["ʈ", 1], ["aː", 0.97], ["ŋ", 0.99]], ["trộn", 0.142]]);
  for (const one of [other, hum, without, score([["trộn", 0.142]]), score([])]) expect(settle(one)).toBe(one);
  expect(said(other).warnings).toEqual([DOUBT]);
});

test("without a doubt nothing changes, however well the sounds fit", () => {
  const sure = { ...NATIVE, warnings: ["no_pron:x"] };
  expect(settle(sure)).toBe(sure);
});

test("a word that was left out stays left out", () => {
  const { words } = NATIVE;
  const reading = said({ ...NATIVE, words: [words[0], { ...words[0], text: "bánh" }, { ...words[1], omitted: true, prob: 0.02 }, words[1]] });
  expect(reading.words[2]).toMatchObject({ omitted: true, prob: 0.02 });
});
