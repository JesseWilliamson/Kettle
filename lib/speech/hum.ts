// A voice made from numbers: pulses, as of vocal cords, through the resonances of
// a vowel. It hums what no recording has: a tone exactly as its curve is drawn,
// and the way from one vowel to another. One pure function, so a test can listen.
import type { Curve } from "./tones";

export const HUM_RATE = 24_000;
/** The resonances of a mouth in one position, in hertz. */
type Formants = [number, number, number];
export type Hum = {
  curve: Curve;
  /** The vowels it moves through, evenly. */
  vowels: string[];
};

/** Levels are 1 (low) to 5 (high), as linguists write tones: about three semitones apart. */
export const LEVEL_SEMITONES = 3;
/** Between most men's voices and most women's. */
const MIDDLE_HZ = 150;
export const hertz = (level: number) => MIDDLE_HZ * 2 ** (((level - 3) * LEVEL_SEMITONES) / 12);

/** The first two are Catford's (A Practical Introduction to Phonetics, 1988). */
const FORMANTS: Record<string, Formants> = {
  i: [240, 2400, 3200], y: [235, 2100, 2600], ɪ: [360, 2100, 2800], e: [390, 2300, 2900], ø: [370, 1900, 2500], ɛ: [610, 1900, 2650], œ: [585, 1710, 2450],
  æ: [750, 1750, 2600], a: [850, 1610, 2600], ɐ: [700, 1350, 2550], ɑ: [750, 940, 2550], ɒ: [700, 760, 2500], ʌ: [600, 1170, 2550], ə: [500, 1400, 2550],
  ɔ: [500, 700, 2500], ɤ: [460, 1310, 2550], o: [360, 640, 2600], ʊ: [380, 900, 2450], ɯ: [300, 1390, 2500], u: [250, 595, 2400],
};
const SAME: Record<string, string> = { j: "i", w: "u", ɥ: "y", ʏ: "y" };
export const formantsOf = (vowel: string): Formants | undefined => FORMANTS[SAME[vowel] ?? vowel];
const WIDTHS = [80, 100, 140, 200, 260];

/** The height of a line through `points` at x. It bends, but never beyond them. */
export function heightAt(points: readonly (readonly [number, number])[], x: number): number {
  const n = points.length;
  if (n === 1 || x <= points[0][0]) return points[0][1];
  if (x >= points[n - 1][0]) return points[n - 1][1];
  const slope = (i: number) => (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0]);
  const bend = (i: number) => {
    if (i === 0) return slope(0);
    if (i === n - 1) return slope(n - 2);
    const [a, b] = [slope(i - 1), slope(i)];
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  let i = 0;
  while (points[i + 1][0] < x) i++;
  const wide = points[i + 1][0] - points[i][0];
  const t = (x - points[i][0]) / wide;
  const [from, to] = [points[i][1], points[i + 1][1]];
  return (2 * t ** 3 - 3 * t ** 2 + 1) * from + (t ** 3 - 2 * t ** 2 + t) * bend(i) * wide + (-2 * t ** 3 + 3 * t ** 2) * to + (t ** 3 - t ** 2) * bend(i + 1) * wide;
}

export function hum({ curve: { points, seconds, squeezed, shut }, vowels }: Hum): Float32Array<ArrayBuffer> {
  const count = Math.round(seconds * HUM_RATE);
  const out = new Float32Array(count);
  const mouth = vowels.map((v) => formantsOf(v) ?? FORMANTS.a);
  // It rests on the first and the last vowel and moves in between.
  const moments = mouth.map((_, i) => (mouth.length === 1 ? 0 : 0.2 + (0.55 * i) / (mouth.length - 1)));
  const resonance = [0, 1, 2].map((k) => mouth.map((f, i) => [moments[i], f[k]] as const));
  const memory = WIDTHS.map(() => [0, 0]);
  let phase = 0;
  let before = 0;
  let loud = 1;
  let seed = 1;
  // Always the same, so that it's the same sound every time.
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const x = i / count;
    const t = i / HUM_RATE;
    // The voice nearly stops: it gets slow, weak and uneven.
    const catching = squeezed ? Math.max(0, 1 - Math.abs(x - (squeezed[0] + squeezed[1]) / 2) / ((squeezed[1] - squeezed[0]) / 2)) : 0;
    const closing = shut ? Math.max(0, (x - 0.72) / 0.28) : 0;
    const rough = Math.max(catching, closing);
    phase += (hertz(heightAt(points, x)) * (1 - 0.45 * rough)) / HUM_RATE;
    if (phase >= 1) {
      phase -= 1;
      loud = 1 - rough * 0.6 * random();
    }
    const flow = phase < 0.4 ? 0.5 * (1 - Math.cos((Math.PI * phase) / 0.4)) : phase < 0.56 ? Math.cos((Math.PI / 2) * ((phase - 0.4) / 0.16)) : 0;
    let sound = (flow - before) * loud * (1 - 0.92 * catching ** 0.7);
    before = flow;
    for (let k = 0; k < WIDTHS.length; k++) {
      const centre = k < 3 ? heightAt(resonance[k], x) : 1000 * k + 500;
      const r = Math.exp((-Math.PI * WIDTHS[k]) / HUM_RATE);
      const b = 2 * r * Math.cos((2 * Math.PI * centre) / HUM_RATE);
      const c = -r * r;
      const m = memory[k];
      sound = (1 - b - c) * sound + b * m[0] + c * m[1];
      m[1] = m[0];
      m[0] = sound;
    }
    const left = seconds - t;
    const fade = shut ? Math.min(1, left / 0.012) * (1 - 0.5 * closing) : Math.min(1, left / 0.09);
    out[i] = sound * Math.min(1, t / 0.03) * fade;
  }
  const peak = out.reduce((most, v) => Math.max(most, Math.abs(v)), 1e-9);
  return out.map((v) => (v * 0.7) / peak);
}
