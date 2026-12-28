// How high a voice is, from its samples alone (the YIN method, de Cheveigné and
// Kawahara 2002), and one's own word as a line beside the curve of its tone. It
// judges nothing: it only shows.
import { heightAt, LEVEL_SEMITONES } from "./hum";
import type { Curve } from "./tones";

const EVERY_S = 0.01;
const LOW_HZ = 65;
const HIGH_HZ = 450;
/** How unlike itself one wave may be to the next. More is noise or a whisper. */
const STRICT = 0.15;

/** The pitch every hundredth of a second. No `hz` where there's no voice. */
export type Pitch = { at: number; hz?: number }[];
export function pitchOf(samples: Float32Array, rate = 16_000): Pitch {
  const longest = Math.floor(rate / LOW_HZ);
  const shortest = Math.floor(rate / HIGH_HZ);
  const size = Math.floor(rate * 0.025);
  const step = Math.round(rate * EVERY_S);
  const power = (at: number) => {
    let sum = 0;
    for (let i = at; i < at + size; i++) sum += samples[i] ** 2;
    return sum / size;
  };
  const last = samples.length - size - longest;
  let loudest = 0;
  for (let at = 0; at < last; at += step) loudest = Math.max(loudest, power(at));
  const found: Pitch = [];
  const unlike = new Float64Array(longest + 1);
  for (let at = 0; at < last; at += step) {
    const now = (at + (size + longest) / 2) / rate;
    const lag = power(at) > loudest * 0.003 && loudest > 1e-7 ? wave(at) : undefined;
    found.push(lag ? { at: now, hz: rate / lag } : { at: now });
  }
  return found;

  /** How many samples one wave takes, or none. */
  function wave(at: number): number | undefined {
    let sum = 0;
    unlike[0] = 1;
    for (let lag = 1; lag <= longest; lag++) {
      let off = 0;
      for (let i = 0; i < size; i++) off += (samples[at + i] - samples[at + i + lag]) ** 2;
      sum += off;
      unlike[lag] = sum ? (off * lag) / sum : 1;
    }
    for (let lag = shortest; lag < longest; lag++) {
      if (unlike[lag] >= STRICT) continue;
      while (lag + 1 < longest && unlike[lag + 1] < unlike[lag]) lag++;
      const [a, b, c] = [unlike[lag - 1], unlike[lag], unlike[lag + 1]];
      const curve = a + c - 2 * b;
      return lag + (curve ? (a - c) / (2 * curve) : 0);
    }
  }
}

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const semitones = (hz: number) => 12 * Math.log2(hz);

/** A word as it was said: where its voice is, and what its tone should be. */
export type Said = { start: number; end: number; curve?: Curve };
/** Its pitch as pieces of a line, on the scale of a curve. The voice stops between
    them. `from`, `to`: where its voice is in the recording, in seconds. */
export type OwnCurve = { from: number; to: number; lines: (readonly [at: number, level: number])[][] };

/** Shorter than this, or with less voice in it, there's nothing to go by. */
const LEAST_S = 0.08;
const LEAST_SHARE = 0.35;

/** The voice within one word, without single slips of the tracker. */
function within(pitch: Pitch, { start, end }: Said) {
  const mine = pitch.filter((p) => p.at >= start - 0.03 && p.at <= end + 0.03);
  const voiced = mine.filter((p) => p.hz !== undefined);
  if (voiced.length * EVERY_S < LEAST_S) return;
  const middle = median(voiced.map((p) => semitones(p.hz!)));
  // Twice or half the pitch is the usual slip: no word moves that far.
  const kept = voiced.filter((p) => Math.abs(semitones(p.hz!) - middle) < 10).map((p) => ({ at: p.at, tone: semitones(p.hz!) }));
  const [from, to] = [kept[0]?.at, kept.at(-1)?.at];
  if (from === undefined || to === undefined || to - from < LEAST_S || (kept.length * EVERY_S) / (to - from + EVERY_S) < LEAST_SHARE) return;
  const smooth = kept.map((p, i) => ({ at: p.at, tone: median(kept.slice(Math.max(0, i - 2), i + 3).map((q) => q.tone)) }));
  return { from, to, points: smooth };
}

/**
 * The word at `index` drawn like a tone's curve, or nothing where too little voice
 * was found. How high it lies is relative to the speaker's own middle, so that low
 * and high voices look alike. The middle is where all the words of the phrase fit
 * their tones best; with one word, that lays its line on the curve, and only its
 * shape says something.
 */
export function ownCurve(pitch: Pitch, words: Said[], index: number): OwnCurve | undefined {
  const mine = words[index] && within(pitch, words[index]);
  if (!mine) return;
  const off = words.flatMap((word) => {
    const said = word.curve && within(pitch, word);
    if (!said) return [];
    return said.points.map((p) => p.tone - (heightAt(word.curve!.points, (p.at - said.from) / (said.to - said.from)) - 3) * LEVEL_SEMITONES);
  });
  const middle = median(off.length ? off : mine.points.map((p) => p.tone));
  const lines: OwnCurve["lines"] = [];
  let before: number | undefined;
  for (const { at, tone } of mine.points) {
    // A gap is where the voice caught. It isn't joined up.
    if (before === undefined || at - before > 0.045) lines.push([]);
    before = at;
    lines.at(-1)!.push([(at - mine.from) / (mine.to - mine.from), 3 + (tone - middle) / LEVEL_SEMITONES]);
  }
  return { from: mine.from, to: mine.to, lines: lines.filter((line) => line.length > 1) };
}
