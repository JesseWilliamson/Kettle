import { expect, test } from "vitest";
import type { Reading, SpokenWord } from "@/lib/schema/speech";
import { barsOf, percent, verdict, voiced, weakest, weakSounds } from "./scores";

const word = (text: string, prob: number, more: Partial<SpokenWord> = {}): SpokenWord => ({
  text,
  prob,
  start: 0,
  end: 1,
  sounds: [
    { ipa: "a", prob: prob + 0.1, start: 0, end: 0.1 },
    { ipa: "b", prob: Math.min(1, prob + 0.2), start: 0.1, end: 0.2 },
  ],
  ...more,
});
const reading = (words: SpokenWord[], more: Partial<Reading> = {}): Reading => ({ prob: 0.7, seconds: 2, words, judge: "test", ...more });
const says = (lang: string, words: SpokenWord[], more?: Partial<Reading>, before?: Reading) => verdict(lang, reading(words, more), before);

test("a number is never rounded across the line that decides", () => {
  expect([0.496, 0.5, 0.004, 0.999, 1].map(percent)).toEqual(["49 %", "50 %", "0 %", "100 %", "100 %"]);
});

test("the weakest word is the one to work on; one that wasn't said comes after those", () => {
  const missing = word("c", 0, { omitted: true, sounds: [] });
  expect(weakest(reading([word("a", 0.9), word("b", 0.3), missing]))).toBe(1);
  expect(weakest(reading([word("a", 0.9), word("b", 0.6), missing]))).toBe(2);
  expect(weakest(reading([word("a", 0.9), word("b", 0.6)]))).toBe(1);
  expect(weakest(reading([word("a", 0.9), word("b", 0.95, { tone: { prob: 0.2 } })]))).toBe(1);
});

test("a word that isn't clear points at its lowest sound, also when each sound passes", () => {
  expect(weakSounds(word("a", 0.45)).map((s) => s.ipa)).toEqual(["a"]);
  expect(weakSounds(word("a", 0.3)).map((s) => s.ipa)).toEqual(["a"]);
  expect(weakSounds(word("a", 0.8))).toEqual([]);
  expect(weakSounds(word("a", 0.8, { tone: { prob: 0.2 } })), "the tone is what is wrong").toEqual([]);
});

test("the result in one sentence", () => {
  const [a, b, c, d, e] = ["un", "deux", "trois", "quatre", "cinq"].map((t) => word(t, 0.9));
  const weak = (text: string) => word(text, 0.2);
  expect(says("fr", [a, weak("deux")])).toBe("“deux” isn’t clear yet.");
  expect(says("fr", [weak("un"), weak("deux")])).toBe("“un” and “deux” aren’t clear yet.");
  expect(says("fr", [weak("un"), weak("deux"), weak("trois")])).toBe("3 words aren’t clear yet.");
  expect(says("fr", [a, word("deux", 0, { omitted: true })])).toBe("“deux” wasn’t heard.");
  expect(says("fr", [word("un", 0, { omitted: true })])).toBe("None of it was heard.");
  expect(says("fr", [a, b])).toBe("Every word is clear.");
  expect(says("fr", [a])).toBe("That’s clear.");
  expect(says("fr", [a, b], { prob: 0.3 }), "in a short phrase the words decide").toBe("Every word is clear.");
  expect(says("fr", [a, b, c, d, e], { prob: 0.3 })).toBe("Each word is clear, but the phrase as a whole isn’t yet.");
  expect(says("fr", [a, b], { warnings: ["the recording does not seem to be a reading of this text"] })).toBe("It couldn’t be matched to the phrase, so there’s no score.");
});

test("only a word that has become clear is progress, and nothing is claimed about tones", () => {
  const [a, b] = [word("xin", 0.9), word("chào", 0.6)];
  expect(says("fr", [a, b], {}, reading([a, word("chào", 0.45)]))).toBe("“chào” is clear now.");
  expect(says("fr", [a, b], {}, reading([a, word("chào", 0.55)])), "a small rise is nothing").toBe("Every word is clear.");
  expect(says("vi", [a, b])).toBe("Every word is clear, tones aside.");
  expect(says("vi", [a, { ...b, tone: { prob: 0.9 } }])).toBe("Every word is clear.");
  expect(says("vi", [a, { ...b, tone: { prob: 0.1 } }])).toBe("“chào” isn’t clear yet.");
});

test("the picture of a recording leaves out the quiet around it", () => {
  const samples = new Float32Array(16_000 * 3).map((_, i) => (i > 16_000 && i < 32_000 ? Math.sin(i / 8) * 0.4 : 0.001));
  const part = voiced(samples);
  expect(part.from).toBeCloseTo(0.75, 1);
  expect(part.to).toBeCloseTo(2.35, 1);
  const bars = barsOf(samples, part, 40);
  expect(bars).toHaveLength(40);
  expect(Math.max(...bars)).toBe(1);
  expect(bars[0]).toBeLessThan(0.1);
  expect(voiced(new Float32Array(16_000))).toEqual({ from: 0, to: 1 });
});
