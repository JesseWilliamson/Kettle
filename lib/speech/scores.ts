// What a reading of a phrase says, in words and numbers for people. A score is
// the chance that a listener would accept a sound, a word or the phrase. Which
// wrong sound was said is never known, so nothing here claims to.
import type { Reading, Sound, SpokenWord } from "@/lib/schema/speech";
import { isDoubted } from "./doubt";
import { hasTones } from "./languages";

/** From here on a listener would rather accept it. */
export const CLEAR = 0.5;
/** Up to this many words, the words say more than the number for the phrase. */
export const SHORT = 4;
/** Never rounded across the line between clear and unclear. */
export const percent = (chance: number) => (chance < CLEAR ? Math.min(49, Math.round(chance * 100)) : Math.round(chance * 100)) + " %";

/** The tone counts where a model judges it. */
export const isWeak = (word: SpokenWord) => !!word.omitted || Math.min(word.prob, word.tone?.prob ?? 1) < CLEAR;
/** The sounds to look at: those that aren't clear, or the lowest one of a word that isn't. */
export function weakSounds(word: SpokenWord): Sound[] {
  const weak = word.sounds.filter((s) => s.prob < CLEAR);
  if (weak.length || !isWeak(word) || (word.tone && word.tone.prob < CLEAR)) return weak;
  return word.sounds.toSorted((a, b) => a.prob - b.prob).slice(0, 1);
}
/** The word to work on first. One that wasn't said has nothing to hear, so it comes after those that aren't clear. */
export function weakest({ words }: Reading): number {
  const rank = (w: SpokenWord) => (w.omitted ? CLEAR - 1e-6 : Math.min(w.prob, w.tone?.prob ?? 1));
  return words.reduce((least, w, i) => (rank(w) < rank(words[least]) ? i : least), 0);
}

/** The language has tones, and nothing judged them. */
export const tonesOpen = (lang: string, { words }: Reading) => hasTones(lang) && !words.some((w) => w.tone);
/** Pronunciada couldn't match the recording to the phrase, and lowered every number
    because of it; its sounds didn't fit either (doubt.ts). That can still be a
    mistake, so nobody is told a number or that it was wrong. */
export const isOther = ({ warnings }: Reading) => isDoubted(warnings);

const quoted = (words: SpokenWord[]) => words.map((w) => "“" + w.text + "”").join(" and ");
/** The result in one sentence. `before`: the reading before it, as only a word that has become clear is progress. */
export function verdict(lang: string, reading: Reading, before?: Reading): string {
  const { words, prob } = reading;
  if (isOther(reading)) return "It couldn’t be matched to the phrase, so there’s no score.";
  const missing = words.filter((w) => w.omitted);
  if (missing.length === words.length) return "None of it was heard.";
  const weak = words.filter((w) => !w.omitted && isWeak(w));
  if (weak.length) return weak.length > 2 ? weak.length + " words aren’t clear yet." : quoted(weak) + (weak.length > 1 ? " aren’t clear yet." : " isn’t clear yet.");
  if (missing.length) return missing.length > 2 ? missing.length + " words weren’t heard." : quoted(missing) + (missing.length > 1 ? " weren’t heard." : " wasn’t heard.");
  if (words.length > SHORT && prob < CLEAR) return "Each word is clear, but the phrase as a whole isn’t yet.";
  const aside = tonesOpen(lang, reading) ? ", tones aside." : ".";
  const now = before?.words.length === words.length ? words.filter((_, i) => isWeak(before.words[i])) : [];
  if (now.length === 1 && words.length > 1) return quoted(now) + " is clear now" + aside;
  return (words.length > 1 ? "Every word is clear" : "That’s clear") + (now.length ? " now" : "") + aside;
}

/** Kept before the first sound and after the last. */
const BEFORE = 0.25;
const AFTER = 0.35;
/** Whether something is heard, for each fiftieth of a second. */
export function heard(samples: Float32Array, rate = 16_000): boolean[] {
  const piece = rate / 50;
  const loud: number[] = [];
  for (let at = 0; at < samples.length; at += piece) {
    let sum = 0;
    const end = Math.min(samples.length, at + piece);
    for (let i = at; i < end; i++) sum += samples[i] ** 2;
    loud.push(Math.sqrt(sum / (end - at)));
  }
  const line = Math.max(...loud, 0) * 0.08;
  return loud.map((l) => l > line);
}
/** The part of a recording worth showing, in seconds: without the quiet around it. */
export function voiced(samples: Float32Array, rate = 16_000): { from: number; to: number } {
  const sound = heard(samples, rate);
  const first = sound.indexOf(true);
  const last = sound.lastIndexOf(true);
  const seconds = samples.length / rate;
  if (first < 0) return { from: 0, to: seconds };
  return { from: Math.max(0, first / 50 - BEFORE), to: Math.min(seconds, (last + 1) / 50 + AFTER) };
}
/** How tall each of `count` bars of its picture is, 0 to 1. */
export function barsOf(samples: Float32Array, { from, to }: { from: number; to: number }, count: number, rate = 16_000): number[] {
  const start = from * rate;
  const step = ((to - from) * rate) / count;
  const loud = Array.from({ length: count }, (_, i) => {
    let sum = 0;
    const a = Math.floor(start + i * step);
    const b = Math.max(a + 1, Math.min(samples.length, Math.floor(start + (i + 1) * step)));
    for (let k = a; k < b; k++) sum += (samples[k] ?? 0) ** 2;
    return Math.sqrt(sum / (b - a));
  });
  const most = Math.max(...loud, 1e-4);
  return loud.map((l) => (l / most) ** 0.75);
}
