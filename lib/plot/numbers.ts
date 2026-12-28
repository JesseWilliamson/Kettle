// Numbers as they are written on the plot and in its rows.
import type { Axis, Span } from "./state";

const RAISED: Record<string, string> = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

const raised = (power: number) => [...String(power)].map((c) => RAISED[c]).join("");

/** Rounded to this many digits, without zeros at the end: 0.5, −3, 1.2 × 10⁹. */
export function written(v: number, digits = 6): string {
  if (Number.isNaN(v)) return "undefined";
  if (Math.abs(v) === Infinity) return v > 0 ? "∞" : "−∞";
  if (!v) return "0";
  const size = Math.floor(Math.log10(Math.abs(v)));
  if (size >= Math.max(digits, 9) || size < -5) return inPowers(v, Math.min(digits, 6));
  return minus(String(Number(v.toPrecision(digits))));
}
function inPowers(v: number, digits: number) {
  const [times, power] = v.toExponential(digits - 1).split("e");
  return `${minus(String(Number(times)))} × 10${raised(Number(power))}`;
}
/** A number read off where a pixel is this wide: three digits more than a pixel tells, however far from 0 it is. So two places beside each other never read the same. */
export function readOff(v: number, pixel: number): string {
  if (!Number.isFinite(v) || !(pixel > 0 && pixel < Infinity)) return written(v);
  const decimals = 3 - Math.floor(Math.log10(pixel));
  const near = Number(v.toFixed(Math.min(100, Math.max(0, decimals))));
  const size = Math.floor(Math.log10(Math.abs(near)));
  // A tenth of a pixel where the plot is as near as it goes. More digits than this are the computer's, not the number's.
  const most = 14;
  if (near && (size < -5 || size >= most || (size >= 9 && decimals <= 0))) return inPowers(near, Math.min(most, Math.max(1, size + 1 + decimals)));
  return written(near, most);
}
export const minus = (text: string) => text.replace("-", "−");

/** As LaTeX, to be put in a row. */
export function latexOf(v: number, digits = 12): string {
  if (!v || !Number.isFinite(v)) return "0";
  const [times, power] = v.toExponential(digits - 1).split("e");
  if (Number(power) >= 12 || Number(power) < -7) return `${Number(times)}\\cdot10^{${Number(power)}}`;
  return Number(v.toPrecision(digits)).toLocaleString("en", { useGrouping: false, maximumFractionDigits: 20 });
}

/** The step between lines about `least` apart that reads well: 1, 2 or 5 times a power of ten. `minor` is the number of parts in it. */
export function niceStep(least: number): { step: number; minor: number } {
  const power = 10 ** Math.floor(Math.log10(least));
  const times = least / power;
  if (times <= 1) return { step: power, minor: 5 };
  if (times <= 2) return { step: 2 * power, minor: 4 };
  if (times <= 5) return { step: 5 * power, minor: 5 };
  return { step: 10 * power, minor: 5 };
}
/** Parts of π that read well, each with the number of parts in it. */
const PARTS: [number, number][] = [[1 / 12, 2], [1 / 6, 2], [1 / 4, 3], [1 / 2, 2], [1, 4]];
/** The same for an axis as it is set: with its own step, unless that is too small to be seen, or in parts of π. */
export function axisStep(least: number, axis: Axis = {}): { step: number; minor: number } {
  if (axis.step) {
    // An own step may be closer together than numbers fit; a grid has to be seen.
    const times = axis.step >= least / 9 ? 1 : niceStep(least / 9 / axis.step).step;
    return { step: axis.step * Math.max(1, times), minor: axis.pi ? 2 : String(axis.step).replace(/[0.]/g, "")[0] === "2" ? 4 : 5 };
  }
  if (!axis.pi) return niceStep(least);
  const times = least / Math.PI;
  if (times > 1) {
    const { step, minor } = niceStep(times);
    return { step: step * Math.PI, minor };
  }
  const part = PARTS.find(([p]) => p >= times)!;
  let [step, minor] = part;
  while (step / 2 >= times) [step, minor] = [step / 2, 2];
  return { step: step * Math.PI, minor };
}
/** What π is divided by in an answer. */
const PARTED = [1, 2, 3, 4, 6, 8, 12];
/** π/2 or −3π/4, if it is one: `off` by no more than this share. Nothing else that is worked out comes as close. */
export function partOfPi(v: number, unders: readonly number[] = PARTED, off = 1e-10): string | undefined {
  const times = v / Math.PI;
  for (const under of unders) {
    const n = Math.round(times * under);
    if (!(Math.abs(times * under - n) <= off * Math.max(1, Math.abs(n)))) continue;
    return n ? `${n < 0 ? "−" : ""}${Math.abs(n) === 1 ? "" : Math.abs(n)}π${under > 1 ? "/" + under : ""}` : "0";
  }
}
/** Enough digits to tell a number from the next one, or as a part of π: 3π/4. */
export function told(v: number, step: number, axis: Axis = {}) {
  const part = axis.pi && partOfPi(v, [...PARTED, 24, 48, 96], 1e-7);
  return part || written(v, Math.min(12, Math.max(1, Math.floor(Math.log10(Math.abs(v) || step) + 1e-9) - Math.floor(Math.log10(step) + 1e-9) + (axis.step ? 3 : 1))));
}
/** The lines and numbers of one axis of the flat plot: with `log`, `span` and all places are powers of ten. `least` is how far apart numbers should be. */
export type Marks = { bold: number[]; fine: number[]; named: { at: number; text: string; /** Which one it is, for leaving some out. */ n: number }[] };
export function marks([from, to]: Span, least: number, axis: Axis = {}): Marks {
  const every = (step: number, from_ = from, to_ = to) => {
    const first = Math.ceil(from_ / step - 1e-9);
    return Array.from({ length: Math.min(2000, Math.max(0, Math.floor(to_ / step + 1e-9) - first + 1)) }, (_, i) => first + i);
  };
  if (!axis.log) {
    const { step, minor } = axisStep(least, axis);
    const bold = every(step);
    return {
      bold: bold.map((k) => k * step),
      fine: every(step / minor).flatMap((k) => (k % minor ? [(k * step) / minor] : [])),
      named: bold.map((k) => ({ at: k * step, text: told(k * step, step, axis), n: k })),
    };
  }
  const ten = (power: number) => (Math.abs(power) > 4 ? `10${raised(power)}` : written(10 ** power));
  if (least > 0.6) {
    const step = Math.max(1, niceStep(least).step);
    const bold = every(step).map((k) => k * step);
    return { bold, fine: step > 1 ? every(1).filter((k) => k % step) : bold.flatMap((k) => between(k)), named: bold.map((k, i) => ({ at: k, text: ten(k), n: i })) };
  }
  if (least > 0.1) {
    const bold = every(1);
    const fine = every(1, from - 1).flatMap(between).filter((at) => at >= from && at <= to);
    const also = every(1, from - 1).flatMap((k) => [2, 5].map((m) => ({ at: k + Math.log10(m), text: k < -4 || k > 3 ? "" : written(m * 10 ** k), n: 0 }))).filter(({ at, text }) => text && at >= from && at <= to);
    return { bold, fine, named: [...bold.map((k) => ({ at: k, text: ten(k), n: 0 })), ...(least < 0.31 ? also : [])] };
  }
  // So near that the numbers are as good as evenly spaced.
  const [low, high] = [10 ** from, 10 ** to];
  const { step, minor } = niceStep(least * Math.LN10 * Math.sqrt(low * high));
  const all = every(step, low, high).filter((k) => k > 0);
  return {
    bold: all.map((k) => Math.log10(k * step)),
    fine: every(step / minor, low, high).flatMap((k) => (k > 0 && k % minor ? [Math.log10((k * step) / minor)] : [])),
    named: all.map((k) => ({ at: Math.log10(k * step), text: told(k * step, step), n: k })),
  };
}
/** 2, 3 … 9 times a power of ten. */
const between = (power: number) => [2, 3, 4, 5, 6, 7, 8, 9].map((m) => power + Math.log10(m));

/** A number moved to the nearest that reads well where a pixel is this wide: dragging gives 1.25, not 1.2487. */
export function snapped(v: number, pixel: number) {
  const step = 10 ** Math.floor(Math.log10(Math.max(pixel, 1e-300) * 4));
  return Number((Math.round(v / step) * step).toPrecision(12));
}
/** The roundest number at most half a pixel away: 2, 2.3 or 2.31, never 2.3148. What is dragged or followed stays under the pointer then. */
export function roundest(v: number, pixel: number) {
  const half = pixel / 2;
  if (!Number.isFinite(v) || !(half > 0 && half < Infinity)) return v;
  const first = Math.floor(Math.log10(Math.max(Math.abs(v), half))) + 1;
  // A number has 17 digits at most: where a pixel is less than its last one, it stays as it is.
  for (let power = first; power > first - 18; power--) {
    const step = 10 ** power;
    const near = Math.round(v / step) * step;
    if (Math.abs(near - v) <= half) return Number(near.toPrecision(15)) + 0;
  }
  return v;
}
/** The same on an axis of powers of ten, where `u` is one and a pixel is this much of one. */
export function roundestOn(log: boolean, u: number, pixel: number, [times, plus]: Line = [1, 0]) {
  const v = log ? 10 ** u : u;
  const at = times * roundest((v - plus) / times, (log ? v * Math.LN10 * pixel : pixel) / Math.abs(times)) + plus;
  const near = log ? Math.log10(at) : at;
  return Number.isFinite(near) ? near : u;
}
/** So many times a slider, plus so much. */
export type Line = [times: number, plus: number];
/** What somebody writes as the step of an axis: 0.5, π/4, 2pi. */
export function stepFrom(text: string): Pick<Axis, "step" | "pi"> | undefined {
  const plain = text.replace(/\s|\*/g, "").replace(/[−–]/g, "-").replace(",", ".").replace(/pi/i, "π");
  const [, times, pi, under] = /^([\d.]*)(π?)(?:\/([\d.]+))?$/.exec(plain) ?? [];
  if (times === undefined || (!times && !pi)) return;
  const step = ((times ? Number(times) : 1) * (pi ? Math.PI : 1)) / (under ? Number(under) : 1);
  return Number.isFinite(step) && step > 0 ? { step, ...(pi ? { pi: true } : {}) } : undefined;
}
