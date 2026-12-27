import type { SentenceScore, WordScore } from "pronunciada";
import { expect, test } from "vitest";
import { Reading } from "@/lib/speech/schema";
import { lasting, readingOf, vietnameseTone } from "./reading";

const word = (text: string, more: Partial<WordScore> = {}) => ({ text, prob: 0.91234567, start: 0.1, end: 0.4, phones: [{ ipa: "a", prob: 0.5, start: 0.1, end: 0.4 }], ...more }) as WordScore;
const of = (words: WordScore[], more: Partial<SentenceScore> = {}, lang = "vi") => readingOf({ prob: 0.8, words, warnings: [], ...more } as SentenceScore, { seconds: 1.23456, judge: "pronunciada 1.6.0 · " + lang, lang });

test("a score becomes a Reading the server accepts, without numbers nobody needs", () => {
  const reading = of([word("chào")]);
  expect(reading).toEqual({ prob: 0.8, seconds: 1.235, judge: "pronunciada 1.6.0 · vi", words: [{ text: "chào", prob: 0.9123, start: 0.1, end: 0.4, sounds: [{ ipa: "a", prob: 0.5, start: 0.1, end: 0.4 }] }] });
  expect(Reading.parse(reading)).toEqual(reading);
});

test("a word that wasn't said has no time, and says so", () => {
  const reading = of([word("chào", { omitted: true, prob: 0, start: null as any, end: -1, phones: [{ ipa: "a", prob: NaN, start: null, end: null } as any] })]);
  expect(reading.words[0]).toEqual({ text: "chào", omitted: true, prob: 0, start: 0, end: 0, sounds: [{ ipa: "a", prob: 0, start: 0, end: 0 }] });
  Reading.parse(reading);
});

test("however much comes, it fits", () => {
  const long = word("á".repeat(90), { prob: 1.2, start: 5, end: 3, phones: Array.from({ length: 90 }, () => ({ ipa: "ʈʂʰ".repeat(9), prob: 1, start: 0, end: 1 })) as any });
  const reading = readingOf({ prob: 1.01, words: Array(90).fill(long), warnings: Array(20).fill("the text is " + "long ".repeat(90)) } as any, { seconds: 60, judge: "j".repeat(200), lang: "vi" });
  Reading.parse(reading);
  expect(reading.words[0]).toMatchObject({ prob: 1, start: 5, end: 5 });
});

test("only warnings for people are passed on", () => {
  expect(of([word("a")], { warnings: ["no_pron:Клара", "ipa_dropped:x", "the recording does not seem to be a reading of this text"] }).warnings).toEqual(["the recording does not seem to be a reading of this text"]);
  expect(of([word("a")], { warnings: ["no_pron:x"] })).not.toHaveProperty("warnings");
});

test("a tone is there only when the model judges tones", () => {
  expect(of([word("chào")]).words[0]).not.toHaveProperty("tone");
  expect(of([word("chào", { tone_prob: 0.41239 } as any)]).words[0].tone).toEqual({ prob: 0.4124, expected: "huyền" });
  expect(of([word("你好", { tone_prob: 0.9, syllables: [{ tone_expected: 3 }, { tone_expected: 3 }] } as any)], {}, "zh").words[0].tone).toEqual({ prob: 0.9, expected: "3 3" });
});

test("Vietnamese tones are read from the spelling", () => {
  expect(["ma", "mà", "má", "mả", "mã", "mạ", "người", "Việt", "đường", "tôi"].map(vietnameseTone)).toEqual(["ngang", "huyền", "sắc", "hỏi", "ngã", "nặng", "huyền", "nặng", "huyền", "ngang"]);
});

test("a word lasts for as long as it is heard, and a sound until the next one", () => {
  const sound = (ipa: string, start: number, end: number) => ({ ipa, prob: 1, start, end });
  const said = (text: string, sounds: ReturnType<typeof sound>[]) => word(text, { start: sounds[0].start, end: sounds.at(-1)!.end, phones: sounds as any });
  const reading = readingOf({ prob: 1, warnings: [], words: [
    said("có", [sound("k", 0.5, 0.54), sound("ɔ", 0.6, 0.62)]),
    word("à", { omitted: true, start: -1, end: -1, phones: [] }),
    said("gì", [sound("z", 0.9, 0.94), sound("i", 1, 1.02)]),
    said("đó", [sound("ɗ", 1.4, 1.42), sound("ɔ", 1.5, 1.52)]),
  ] } as any, { seconds: 3, judge: "p", lang: "vi" });
  // Heard from 0.5 to 1.2 without a gap, and from 1.4 on without an end.
  const samples = Float32Array.from({ length: 48_000 }, (_, i) => ((i >= 8_000 && i < 19_200) || i >= 22_400 ? Math.sin(i / 8) * 0.3 : 0.001));
  const { words } = lasting(reading, samples);
  expect(words.map((w) => [w.text, w.start, w.end])).toEqual([["có", 0.5, 0.9], ["à", 0, 0], ["gì", 0.9, 1.2], ["đó", 1.4, 2.02]]);
  expect(words[0].sounds.map((s) => [s.start, s.end])).toEqual([[0.5, 0.6], [0.6, 0.9]]);
  expect(lasting(reading, new Float32Array(48_000)).words[0].end, "in silence nothing is added").toBe(0.62);
  Reading.parse({ ...reading, words });
});
