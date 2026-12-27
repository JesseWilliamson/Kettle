// Lists of numbers as pictures: how often they fall between two others, one dot
// for each of them, and where their quarters end.
import { quantile } from "./compile";
import type { Law } from "./chance";
import { niceStep, written } from "./numbers";
import { Mistake } from "./read";

const MOST_BARS = 1000;
/** Between the last point of one part of a shape and the first of the next. */
const UP = [NaN, NaN];
const bar = (from: number, to: number, high: number) => [[from, 0], [from, high], [to, high], [to, 0], [from, 0], UP];
const some = (list: number[]) => {
  const all = list.filter(Number.isFinite);
  if (!all.length) throw new Mistake("The list is empty.");
  return all;
};

/** The parts of the line that the numbers are counted in, from a whole number of widths on. */
function bins(list: number[], width?: number) {
  const all = some(list);
  const [low, high] = [quantile(all, 0), quantile(all, 1)];
  if (width !== undefined && !(width > 0)) throw new Mistake("The width of a bar must be above 0.");
  const by = width ?? (high > low ? (all.every(Number.isInteger) && high - low <= 40 ? 1 : niceStep(((high - low) / Math.max(4, Math.min(30, 1.5 * Math.sqrt(all.length)))) * 0.8).step) : 1);
  const first = Math.floor(low / by + 1e-9);
  const count = Math.floor(high / by + 1e-9) - first + 1;
  if (count > MOST_BARS) throw new Mistake(`That would be ${count} bars. Make them wider: histogram(L, ${written(((high - low) / 20) || 1, 2)}).`);
  const counts = new Array<number>(count).fill(0);
  for (const v of all) counts[Math.min(count - 1, Math.floor(v / by + 1e-9) - first)]++;
  return { by, counts, from: (i: number) => (first + i) * by };
}
export type Chart = { lines?: number[][]; /** Shaded inside. */ bars?: number[][]; points?: number[][]; says: string };

export function histogram(list: number[], width?: number): Chart {
  const { by, counts, from } = bins(list, width);
  return {
    bars: counts.flatMap((n, i) => (n ? bar(from(i), from(i) + by, n) : [])),
    says: `bars ${written(by)} wide, how many from where: ${counts.map((n, i) => `${written(from(i))}: ${n}`).slice(0, 60).join(", ")}`,
  };
}
/** One above the other. */
export function dotplot(list: number[], width?: number): Chart {
  if (width === undefined) {
    const seen = new Map<number, number>();
    return { points: some(list).map((v) => (seen.set(v, (seen.get(v) ?? 0) + 1), [v, seen.get(v)!])), says: `${some(list).length} dots, one for each number` };
  }
  const { by, counts, from } = bins(list, width);
  return { points: counts.flatMap((n, i) => Array.from({ length: n }, (_, k) => [from(i) + by / 2, k + 1])), says: `${some(list).length} dots, put together over ${written(by)}` };
}
/** Around the height `at`. */
export function boxplot(list: number[], at: number): Chart {
  const all = some(list);
  const [least, low, middle, high, most] = [0, 0.25, 0.5, 0.75, 1].map((share) => quantile(all, share));
  const [down, up, end] = [at - 0.35, at + 0.35, 0.18];
  return {
    bars: [[low, down], [low, up], [high, up], [high, down], [low, down]],
    lines: [[middle, down], [middle, up], UP, [least, at], [low, at], UP, [high, at], [most, at], UP, [least, at - end], [least, at + end], UP, [most, at - end], [most, at + end]],
    says: `least ${written(least)}, quarters end at ${written(low)}, ${written(middle)} and ${written(high)}, greatest ${written(most)}`,
  };
}
/** How likely each whole number between two is, as a bar around it. */
export function likely(law: Law, from = -Infinity, to = Infinity): number[][] {
  const [first, last] = [Math.max(Math.ceil(from), law.at(1e-6)), Math.min(Math.floor(to), law.at(1 - 1e-6))];
  if (last - first > MOST_BARS) throw new Mistake("This spreads too wide to draw a bar for each number.");
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i).flatMap((k) => bar(k - 0.5, k + 0.5, law.density(k)));
}
