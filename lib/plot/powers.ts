// Axes that go up by times ten: what is drawn, given in the powers of ten along
// them. All that works it out, paints it and finds things on it goes by those.
import type { Run } from "./compile";
import { PLACE, type Flat } from "./sheet";
import type { Logs } from "./view";

/** As far down as anything is drawn: 0 has no power. */
const LOWEST = -400;
/** A straight line isn't straight there, so it is drawn in so many parts. */
const PARTS = 48;

export function powered(flat: Flat, { x, y }: Logs): Flat {
  if (!x && !y) return flat;
  /** Read where the powers say. */
  const from = (f: Run): Run => (s) => {
    if (x) s[PLACE.x] = 10 ** s[PLACE.x];
    if (y) s[PLACE.y] = 10 ** s[PLACE.y];
    return f(s);
  };
  const into = (f: Run, log: boolean): Run => (log ? (s) => Math.log10(f(s)) : f);
  switch (flat.as) {
    case "graph": {
      const [own, other, at] = flat.across === "x" ? [x, y, PLACE.x] : [y, x, PLACE.y];
      return { ...flat, f: into(own ? (s) => ((s[at] = 10 ** s[at]), flat.f(s)) : flat.f, other) };
    }
    case "path":
      return { ...flat, x: into(flat.x, x), y: into(flat.y, y) };
    case "level":
      return { ...flat, f: from(flat.f) };
    case "region":
      return { ...flat, all: flat.all.map((a) => ({ ...a, f: from(a.f) })) };
    case "area":
      return { ...flat, from: x ? Math.log10(Math.max(0, flat.from)) : flat.from, to: x ? Math.log10(flat.to) : flat.to, f: into(x ? (s) => ((s[flat.at] = 10 ** s[flat.at]), flat.f(s)) : flat.f, y) };
    case "picture":
      return { ...flat, at: flat.at.map(([u, v]) => [x ? Math.log10(u) : u, y ? Math.log10(v) : v]) };
    case "points":
    case "lines": {
      const power = (log: boolean, v: number) => (!log ? v : v > 0 ? Math.log10(v) : flat.as === "lines" && flat.closed && v === 0 ? LOWEST : NaN);
      const all = flat.as === "points" ? flat.at : flat.at.flatMap((p, i) => {
        const next = flat.at[i + 1];
        return next && flat.at.length < 500 ? Array.from({ length: PARTS }, (_, k) => p.map((v, m) => v + ((next[m] - v) * k) / PARTS)) : [p];
      });
      const at = all.map(([u, v]) => [power(x, u), power(y, v)]);
      return { ...flat, at: flat.as === "points" ? at.map((p) => (p.every(Number.isFinite) ? p : [NaN, NaN])) : at };
    }
  }
}
