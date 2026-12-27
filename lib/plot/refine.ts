// A surface over a square as triangles: large where it is flat, and halved again
// and again where it bends or comes into the box, down to about a pixel. A side
// that is halved is halved for both triangles that share it, so there are no
// cracks where small ones meet large ones.
//
// The corners are on a lattice of `cells` times `finest` steps along each side.
// Each triangle is half a square, and is halved at the middle of its long side.
import { remaining } from "./compile";

/** A place of the surface in the box, or somewhere outside it. Not finite where there is none. */
type P = readonly number[];
export type Patch = {
  /** From 0 to 1 along both sides. */
  at(a: number, b: number): P;
  /** How it goes on from there, along a and along b. Not finite where that can't be said. */
  slopes(a: number, b: number, p: P): readonly [P, P];
  /** What isn't drawn is cut off exactly there. */
  inside(p: P): boolean;
};
export type Fineness = { cells: number; /** A power of 2. */ finest: number; /** How far it may be from the real surface, in the box. */ off: number; most: number };
export type Corner = { a: number; b: number; p: P };

const there = (p: P) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);
/** Where the box ends on the side that all of these are beyond: the axis, and 1 or −1. */
function beyond(all: readonly P[]) {
  for (let k = 0; k < 3; k++) {
    if (all.every((p) => p[k] > 1)) return [k, 1] as const;
    if (all.every((p) => p[k] < -1)) return [k, -1] as const;
  }
}

/** The corners and triangles, turned the same way round as a and b. */
export function refine(patch: Patch, { cells, finest, off, most }: Fineness): { corners: Corner[]; index: number[] } {
  const n = cells * finest;
  const wide = n + 1;
  const corners: Corner[] = [];
  const slopes: (readonly [P, P] | undefined)[] = [];
  /** The number of a place on the lattice, from 1. */
  const known = new Int32Array(wide * wide);
  const corner = (x: number, y: number) => {
    const at = y * wide + x;
    if (!known[at]) known[at] = corners.push({ a: x / n, b: y / n, p: patch.at(x / n, y / n) });
    return known[at] - 1;
  };
  const slope = (i: number) => (slopes[i] ??= patch.slopes(corners[i].a, corners[i].b, corners[i].p));

  // Which sides are halved --------------------------------------------------------------
  const halved = new Uint8Array(wide * wide);
  /** The two triangles at the side whose middle this is have to be there first, and those are halves of larger ones. */
  function halve(x: number, y: number) {
    if (x < 0 || y < 0 || x > n || y > n) return;
    const s = (x | y) & -(x | y);
    if (s >= finest || !s || halved[y * wide + x]) return;
    halved[y * wide + x] = 1;
    if (x & s && y & s) {
      const turn = ((x + s) / (2 * s) + (y + s) / (2 * s)) % 2 ? 1 : -1;
      halve(x + s, y + s * turn);
      halve(x - s, y - s * turn);
    } else if (x & s) {
      halve(x, y - s);
      halve(x, y + s);
    } else {
      halve(x - s, y);
      halve(x + s, y);
    }
  }
  type Leaf = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => void;
  /** All triangles as they are now. Their long side is from a to b. */
  function walk(leaf: Leaf) {
    const down: Leaf = (ax, ay, bx, by, cx, cy) => {
      const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
      if (!Number.isInteger(x) || !Number.isInteger(y) || !halved[y * wide + x]) return leaf(ax, ay, bx, by, cx, cy);
      down(cx, cy, ax, ay, x, y);
      down(bx, by, cx, cy, x, y);
    };
    for (let j = 0; j < cells; j++)
      for (let i = 0; i < cells; i++) {
        const [l, r, u, o] = [i * finest, (i + 1) * finest, j * finest, (j + 1) * finest];
        if ((i + j) % 2) {
          down(r, u, l, o, l, u);
          down(l, o, r, u, r, o);
        } else {
          down(r, o, l, u, r, u);
          down(l, u, r, o, l, o);
        }
      }
  }

  /** How far the middle of a side is from the surface, going by the slopes at its ends, squarely to the side. */
  function bend(i: number, j: number) {
    const [{ a, b, p }, { a: a2, b: b2, p: q }] = [corners[i], corners[j]];
    const [[pa, pb], [qa, qb]] = [slope(i), slope(j)];
    const [da, db] = [a2 - a, b2 - b];
    return away([0, 1, 2].map((k) => ((pa[k] - qa[k]) * da + (pb[k] - qb[k]) * db) / 8), p, q);
  }
  function away(d: number[], p: P, q: P) {
    const c = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const long = c[0] * c[0] + c[1] * c[1] + c[2] * c[2];
    const along = long > 0 ? (d[0] * c[0] + d[1] * c[1] + d[2] * c[2]) / long : 0;
    return Math.hypot(d[0] - along * c[0], d[1] - along * c[1], d[2] - along * c[2]);
  }
  /** Both ends of a side are beyond the box, but from both it goes towards it, and may get there in between. */
  function dips(i: number, j: number, k: number, side: number) {
    const [{ a, b, p }, { a: a2, b: b2, p: q }] = [corners[i], corners[j]];
    const [[pa, pb], [qa, qb]] = [slope(i), slope(j)];
    const [da, db] = [a2 - a, b2 - b];
    const [on, back] = [side * (pa[k] * da + pb[k] * db), -side * (qa[k] * da + qb[k] * db)];
    if (!(on < 0 && back < 0)) return false;
    const t = (side * q[k] + back - side * p[k]) / (on + back);
    return side * p[k] + on * t < 1;
  }

  // Round after round, so that whatever there is a limit to is the same everywhere.
  const settled = new Set<number>();
  const least = remaining() * 0.35;
  /** At the edge of where it is defined, and to look for a little that is defined, there is no need for more than this. */
  const coarse = Math.max(1, finest >> 2);
  for (let round = 0; round < 2 * Math.log2(finest); round++) {
    const next: number[] = [];
    let count = 0;
    walk((ax, ay, bx, by, cx, cy) => {
      count++;
      const [x, y] = [(ax + bx) / 2, (ay + by) / 2];
      if (!Number.isInteger(x) || !Number.isInteger(y)) return;
      const key = (y * wide + x) * 4 + (cx < x ? 0 : cx > x ? 1 : cy < y ? 2 : 3);
      if (settled.has(key) || remaining() < least) return;
      const all = [corner(ax, ay), corner(bx, by), corner(cx, cy)];
      const split = () => {
        const ps = all.map((i) => corners[i].p);
        const size = Math.max(Math.abs(ax - bx), Math.abs(ay - by));
        const fine = ps.filter(there).length;
        if (fine === 3) {
          const out = beyond(ps);
          const sides = [[all[0], all[1]], [all[1], all[2]], [all[2], all[0]]];
          if (out) return sides.some(([i, j]) => dips(i, j, out[0], out[1]));
          if (sides.some(([i, j]) => bend(i, j) > off)) return true;
          const { p } = corners[corner(x, y)];
          if (!there(p)) return size > coarse;
          return away([0, 1, 2].map((k) => p[k] - (ps[0][k] + ps[1][k]) / 2), ps[0], ps[1]) > off;
        }
        return size > coarse && (fine > 0 || there(corners[corner(x, y)].p));
      };
      if (split()) next.push(x, y);
      else settled.add(key);
    });
    if (!next.length || count + next.length / 2 > most) break;
    for (let i = 0; i < next.length; i += 2) halve(next[i], next[i + 1]);
  }

  // Cut off at the edges ------------------------------------------------------------------
  const index: number[] = [];
  const cuts = new Map<number, number>();
  const between = (i: Corner, j: Corner): Corner => {
    const [a, b] = [(i.a + j.a) / 2, (i.b + j.b) / 2];
    return { a, b, p: patch.at(a, b) };
  };
  /** The last corner on the way from one that is inside to one that isn't. */
  function cut(from: number, to: number) {
    const key = from * 2 ** 26 + to;
    const was = cuts.get(key);
    if (was !== undefined) return was;
    let [i, o] = [corners[from], corners[to]];
    for (let turn = 0; turn < 26; turn++) {
      const m = between(i, o);
      if (there(m.p) && patch.inside(m.p)) i = m;
      else o = m;
    }
    const made = i === corners[from] ? from : corners.push(i) - 1;
    cuts.set(key, made);
    return made;
  }
  /** What is inside of a side that goes from below the box to above it, unless it jumps. */
  function through(from: number, to: number): number[] {
    const [low, high] = [Math.min(from, to), Math.max(from, to)];
    const key = -(low * 2 ** 26 + high) - 1;
    let middle = cuts.get(key);
    if (middle === undefined) {
      const out = beyond([corners[low].p]);
      const back = beyond([corners[high].p]);
      let [i, o] = [corners[low], corners[high]];
      middle = -1;
      for (let turn = 0; out && back && out[0] === back[0] && out[1] !== back[1] && turn < 40; turn++) {
        const m = between(i, o);
        if (!there(m.p)) break;
        if (patch.inside(m.p)) {
          middle = corners.push(m) - 1;
          break;
        }
        if (m.p[out[0]] * out[1] > 1) i = m;
        else o = m;
      }
      cuts.set(key, middle);
    }
    return middle < 0 ? [] : [cut(middle, from), cut(middle, to)];
  }
  const inside = (i: number) => there(corners[i].p) && patch.inside(corners[i].p);
  walk((ax, ay, bx, by, cx, cy) => {
    const all = [corner(ax, ay), corner(bx, by), corner(cx, cy)];
    const ins = all.map(inside);
    if (ins.every(Boolean)) return void index.push(...all);
    if (!ins.some(Boolean) && beyond(all.map((i) => corners[i].p))) return;
    const shape: number[] = [];
    all.forEach((i, k) => {
      const j = all[(k + 1) % 3];
      const [here, then] = [ins[k], ins[(k + 1) % 3]];
      if (here) shape.push(i);
      if (here && !then) shape.push(cut(i, j));
      else if (!here && then) shape.push(cut(j, i));
      else if (!here && there(corners[i].p) && there(corners[j].p)) shape.push(...through(i, j));
    });
    const kept = shape.filter((v, k) => v !== shape[(k + 1) % shape.length]);
    for (let k = 2; k < kept.length; k++) index.push(kept[k - 1], kept[k], kept[0]);
  });
  // Two triangles one after the other that begin alike are taken for a square whose diagonal may be the other one.
  for (let i = 3; i < index.length; i += 3) if (index[i] === index[i - 3] && index[i + 1] === index[i - 1]) [index[i], index[i + 1], index[i + 2]] = [index[i + 1], index[i + 2], index[i]];

  // Only what is used is handed on.
  const place = new Map<number, number>();
  const used: Corner[] = [];
  const names = index.map((i) => {
    let to = place.get(i);
    if (to === undefined) place.set(i, (to = used.push(corners[i]) - 1));
    return to;
  });
  return { corners: used, index: names };
}
