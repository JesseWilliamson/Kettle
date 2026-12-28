import { expect, test } from "vitest";
import { heightAt, hertz, hum, HUM_RATE, LEVEL_SEMITONES } from "./hum";
import { ownCurve, pitchOf } from "./pitch";
import { type DrawnTone, joined, tone } from "./tones";

const RATE = 16_000;
const GAP_S = 0.12;
/** A voice to test with: the hum itself, as a recording of it would be, higher or lower. */
function voice(tones: DrawnTone[], { higher = 0, loud = 0.3, noise = 0 } = {}): Float32Array {
  const all = tones.flatMap(({ curve }) => [...hum({ curve: { ...curve, points: curve.points.map(([at, level]) => [at, level + higher / LEVEL_SEMITONES] as const) }, vowels: ["a"] }), ...new Float32Array(HUM_RATE * GAP_S)]);
  let seed = 7;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  return Float32Array.from({ length: Math.floor((all.length * RATE) / HUM_RATE) }, (_, i) => {
    const at = (i * HUM_RATE) / RATE;
    const [a, b] = [all[Math.floor(at)], all[Math.floor(at) + 1] ?? 0];
    return (a + (b - a) * (at % 1)) * loud + random() * noise;
  });
}
const vi = (key: string) => tone(key, "vi", { accent: "Hanoi" }) as DrawnTone;
/** Where each word is in such a voice. */
function said(tones: DrawnTone[]) {
  let at = 0;
  return tones.map((t) => {
    const start = at;
    at += t.curve.seconds + GAP_S;
    return { start, end: start + t.curve.seconds, curve: joined([t]) };
  });
}
/** How far off four fifths of them are at most. */
const mostly = (off: number[]) => off.map(Math.abs).toSorted((a, b) => a - b)[Math.floor(off.length * 0.8)];

test("the hum is as high as its curve says", () => {
  for (const key of ["ngang", "huyền", "sắc", "hỏi"]) {
    const { curve } = vi(key);
    const found = pitchOf(voice([vi(key)])).filter((p) => p.hz);
    expect(found.length, key).toBeGreaterThan(30);
    expect(mostly(found.map((p) => 12 * Math.log2(p.hz! / hertz(heightAt(curve.points, p.at / curve.seconds))))), key).toBeLessThan(0.7);
  }
});

test("it is the same sound every time, never too loud, and ends quietly", () => {
  const [a, b] = [0, 1].map(() => hum({ curve: vi("ngã").curve, vowels: ["a"] }));
  expect(a).toEqual(b);
  expect(a.reduce((most, v) => Math.max(most, Math.abs(v)), 0)).toBeCloseTo(0.7, 2);
  expect(Math.abs(a.at(-1)!)).toBeLessThan(0.02);
  expect(hum({ curve: vi("ngang").curve, vowels: ["i", "?"] }).every(Number.isFinite), "a vowel it doesn't know").toBe(true);
});

test("low and high voices draw the same line, where their tones say it lies", () => {
  const tones = [vi("ngang"), vi("huyền"), vi("sắc")];
  for (const higher of [-7, 0, 9]) {
    const pitch = pitchOf(voice(tones, { higher }));
    tones.forEach(({ key, curve }, i) => {
      const line = ownCurve(pitch, said(tones), i)!.lines.flat();
      expect(line.length, key).toBeGreaterThan(20);
      expect(mostly(line.map(([at, level]) => level - heightAt(curve.points, at))), `${key} ${higher}`).toBeLessThan(0.45);
    });
  }
});

test("a tone said wrongly looks wrong", () => {
  // The third word should rise, and was said on one level.
  const spoken = [vi("ngang"), vi("huyền"), vi("ngang")];
  const words = said(spoken).map((w, i) => (i === 2 ? { ...w, curve: vi("sắc").curve } : w));
  const line = ownCurve(pitchOf(voice(spoken)), words, 2)!.lines.flat();
  expect(line.at(-1)![1] - line[0][1]).toBeLessThan(0.4);
  expect(heightAt(vi("sắc").curve.points, 1) - line.at(-1)![1]).toBeGreaterThan(0.9);
});

test("a single word lies on its curve, so only its shape says something", () => {
  const line = ownCurve(pitchOf(voice([vi("sắc")], { higher: 8 })), said([vi("sắc")]), 0)!.lines.flat();
  expect(line.at(-1)![1] - line[0][1]).toBeGreaterThan(1.4);
  expect(Math.abs(line[Math.floor(line.length / 2)][1] - heightAt(vi("sắc").curve.points, 0.5))).toBeLessThan(0.5);
});

test("nothing is drawn where there's no voice to follow", () => {
  const words = [{ start: 0, end: 0.6, curve: vi("sắc").curve }];
  const own = (samples: Float32Array) => ownCurve(pitchOf(samples), words, 0);
  expect(own(voice([vi("ngang")], { loud: 0, noise: 0.2 })), "noise, as a whisper is").toBeUndefined();
  expect(own(new Float32Array(RATE)), "silence").toBeUndefined();
  expect(own(new Float32Array(0)), "nothing recorded").toBeUndefined();
  expect(own(new Float32Array(200))).toBeUndefined();
  const pitch = pitchOf(voice([vi("ngang")]));
  expect(ownCurve(pitch, [{ start: 0.2, end: 0.2, curve: vi("ngang").curve }], 0), "far too short a word").toBeUndefined();
  expect(ownCurve(pitch, words, 3), "a word that isn't there").toBeUndefined();
});

test("where the voice catches, the line is broken", () => {
  const own = ownCurve(pitchOf(voice([vi("ngã")])), said([vi("ngã")]), 0)!;
  expect(own.lines.length).toBeGreaterThan(1);
  expect(own.lines.at(-1)!.at(-1)![1]).toBeGreaterThan(own.lines[0][0][1]);
});
