// Choosing pages of a long PDF, and what reading them costs.
import type { Chapter } from "./text";

/** Up to here a document is read without asking. */
export const ASK_FROM = 40;
/** The most pages read in one go. */
export const MOST_PAGES = 400;

/** USD, about. The graph builder takes 7 cents for 15 pages of 3,000 letters
    and the fact checker 6 more; writing down a page from its picture is a tenth
    of a cent (cloud/GRAPH.md, "PDFs"). */
export const readingCost = ({ chars, pictures, facts }: { chars: number; pictures: number; facts: boolean }) => (chars * (facts ? 0.13 : 0.07)) / 45_000 + pictures * 0.001;
/** "about 40¢", "about $2.60". Nobody knows it to the cent. */
export function about(usd: number) {
  if (usd < 0.01) return "less than 1¢";
  if (usd < 0.1) return `about ${Math.round(usd * 100)}¢`;
  if (usd < 0.95) return `about ${Math.round(usd * 20) * 5}¢`;
  return "about $" + (Math.round(usd * 10) / 10).toFixed(2);
}

/** Pages as people write them: "1-20, 35". Null when it can't be read. */
export function parsePages(text: string, last: number): number[] | null {
  const out = new Set<number>();
  for (const part of text.replace(/\s*[-–—]\s*/g, "-").split(/[,;\s]+/).filter(Boolean)) {
    const [, from, dash, to] = /^(\d*)(-?)(\d*)$/.exec(part) ?? [];
    if (from === undefined || (!from && !to)) return null;
    const [a, b] = [from ? Number(from) : 1, dash ? (to ? Number(to) : last) : Number(from)];
    if (a < 1 || a > b || a > last) return null;
    for (let n = a; n <= Math.min(b, last); n++) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}
export function writePages(pages: number[]): string {
  const runs: [number, number][] = [];
  for (const n of [...pages].sort((a, b) => a - b)) {
    if (runs.length && runs.at(-1)![1] === n - 1) runs.at(-1)![1] = n;
    else runs.push([n, n]);
  }
  return runs.map(([a, b]) => (a === b ? String(a) : a + "–" + b)).join(", ");
}

export type Part = { title: string; from: number; to: number };
/** The chapters of the file's own table of contents, each up to the next one. */
export function partsOf(outline: Chapter[], last: number): Part[] {
  let tops: Chapter[] = [];
  for (let level = 1; level <= 3; level++) {
    tops = outline.filter((c) => c.level === level);
    if (tops.length >= 2) break;
  }
  tops = tops.filter((c) => c.page <= last).sort((a, b) => a.page - b.page);
  if (tops.length < 2) return [];
  const parts = tops.map((c, i) => ({ title: c.title, from: c.page, to: Math.max(c.page, (tops[i + 1]?.page ?? last + 1) - 1) }));
  return tops[0].page > 1 ? [{ title: "Before the first chapter", from: 1, to: tops[0].page - 1 }, ...parts] : parts;
}
