// Surfaces and curves in 3D as triangles and lines, in the box they are shown
// in: its middle is 0 and its faces are at −1 and 1.
import { remaining, spend, type Run, type Scope } from "./compile";
import { niceStep } from "./numbers";
import { refine, type Fineness } from "./refine";
import { PLACE, type Solid } from "./sheet";
import type { Span } from "./state";

/** `steps` are those of the numbers along its sides, if they aren't what suits their length. */
export type Box = { x: Span; y: Span; z: Span; steps?: number[] };
export type Mesh = {
  at: Float32Array;
  normal: Float32Array;
  /** Where a point is between the lines drawn on the surface: on one at every whole number. */
  lines: Float32Array;
  index: Uint32Array;
};
export type Trail = { at: Float32Array; starts: Uint32Array };

const { x: X, y: Y, z: Z } = PLACE;
/** No line is drawn on a surface at this. */
const BETWEEN = 0.5;

/** To and from the box: −1 to 1 along each side. */
const fitting = (box: Box) => {
  const sides = [box.x, box.y, box.z].map(([a, b]) => ({ middle: (a + b) / 2, half: (b - a) / 2 }));
  return {
    sides,
    into: (v: number, k: number) => (v - sides[k].middle) / sides[k].half,
    out: (v: number, k: number) => sides[k].middle + v * sides[k].half,
  };
};
/** The step of the numbers along each side, which is also that of the lines on a surface. */
export const boxSteps = (box: Box) => box.steps ?? [box.x, box.y, box.z].map(([a, b]) => niceStep((b - a) / 7).step);

class Net {
  readonly at: number[] = [];
  readonly normal: number[] = [];
  readonly lines: number[] = [];
  readonly index: number[] = [];
  add(p: readonly number[], n: readonly number[], l: readonly number[]) {
    this.at.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.lines.push(l[0], l[1], l[2]);
    return this.at.length / 3 - 1;
  }
  mesh(index: readonly number[] = this.index): Mesh {
    return { at: Float32Array.from(this.at), normal: Float32Array.from(this.normal), lines: Float32Array.from(this.lines), index: Uint32Array.from(index) };
  }
}
const unit = (v: number[]) => {
  const size = Math.hypot(...v);
  return size > 0 && Number.isFinite(size) ? v.map((c) => c / size) : undefined;
};

/** How finely a surface is drawn: quickly while things change, and then as finely as it is seen. */
const FINENESS: { [k in "rough" | "quick" | "fine"]: Fineness } = {
  rough: { cells: 28, finest: 4, off: 0.006, most: 6000 },
  quick: { cells: 32, finest: 8, off: 0.004, most: 14_000 },
  fine: { cells: 64, finest: 16, off: 0.0012, most: 60_000 },
};
/** `parts` is how many surfaces the row has, which share what it may take. */
function finenessOf(detail: number, parts: number): Fineness {
  const own = FINENESS[detail > 0.4 ? "fine" : detail > 0 ? "quick" : "rough"];
  const share = Math.sqrt(Math.max(1, parts / 2));
  return parts < 3 ? own : { ...own, cells: Math.max(8, Math.round(own.cells / share / 2) * 2), most: own.most / share ** 2 };
}
const minus = (a: readonly number[], b: readonly number[]) => a.map((c, k) => c - b[k]);
const cross = (a: readonly number[], b: readonly number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const finite = (p: readonly number[]) => p.every(Number.isFinite);

/**
 * A lattice of `cells` from −1 to 1 that has a line at 0 of the axis, since that is where many things
 * have their middle. Just beside it, and beside the other round numbers: there 1/x has no value.
 */
function lattice(zero: number, cells: number) {
  const k = Math.round(((zero + 1) / 2) * cells);
  const at = k > 0 && k < cells ? zero : (2 * k) / cells - 1;
  const [line, to] = k > 0 && k < cells ? [k / cells, at + 2e-4 / cells] : [0.5, 2e-4 / cells];
  return (s: number) => (s <= 0 ? -1 : s >= 1 ? 1 : s < line ? -1 + (s / line) * (to + 1) : to + ((s - line) / (1 - line)) * (1 - to));
}

/** z = f(x, y) over the floor of the box. */
export function surface(f: Run, box: Box, scope: Scope, detail: number, parts = 1): Mesh {
  const { into, out, sides } = fitting(box);
  const steps = boxSteps(box);
  const z = (u: number, v: number) => {
    spend(1);
    scope[X] = out(u, 0);
    scope[Y] = out(v, 1);
    const w = f(scope);
    return Number.isFinite(w) ? into(w, 2) : NaN;
  };
  const h = 2e-4;
  /** Its slopes along x and y. */
  const slopes = (u: number, v: number, w: number) => {
    const slope = (du: number, dv: number) => {
      const [up, down] = [z(u + du, v + dv), z(u - du, v - dv)];
      return Number.isNaN(up) ? (w - down) / h : Number.isNaN(down) ? (up - w) / h : (up - down) / (2 * h);
    };
    return [slope(h, 0), slope(0, h)];
  };
  const fineness = finenessOf(detail, parts);
  const [across, up] = [0, 1].map((k) => lattice(into(0, k), fineness.cells));
  const { corners, index } = refine(
    {
      at: (a, b) => {
        const [u, v] = [across(a), up(b)];
        return [u, v, z(u, v)];
      },
      slopes: (_a, _b, [u, v, w]) => {
        const [x, y] = slopes(u, v, w);
        return [[2, 0, 2 * x], [0, 2, 2 * y]];
      },
      inside: (p) => p[2] >= -1 && p[2] <= 1,
    },
    fineness,
  );
  const net = new Net();
  for (const { p } of corners) {
    const [x, y] = slopes(p[0], p[1], p[2]);
    net.add(p, unit([-x, -y, 1]) ?? [0, 0, 1], [(p[0] * sides[0].half + sides[0].middle) / steps[0], (p[1] * sides[1].half + sides[1].middle) / steps[1], BETWEEN]);
  }
  return net.mesh(index);
}

/** (x, y, z) of u and v. */
export function sheet({ at, u, v }: Solid & { as: "sheet" }, box: Box, scope: Scope, detail: number, parts = 1): Mesh {
  const { into } = fitting(box);
  const point = (a: number, b: number) => {
    spend(3);
    scope[PLACE.u] = u[0] + (u[1] - u[0]) * a;
    scope[PLACE.v] = v[0] + (v[1] - v[0]) * b;
    return at.map((f, k) => into(f(scope), k));
  };
  const h = 1e-4;
  const slopes = (a: number, b: number, p: readonly number[]) => {
    const along = (da: number, db: number) => {
      const [on, back] = [[Math.min(1, a + da), Math.min(1, b + db)], [Math.max(0, a - da), Math.max(0, b - db)]];
      const [q, r] = [point(on[0], on[1]), point(back[0], back[1])];
      const [there, before] = [finite(q), finite(r)];
      const long = Math.max(there ? on[0] - a + on[1] - b : 0, 0) + Math.max(before ? a - back[0] + b - back[1] : 0, 0);
      return minus(there ? q : p, before ? r : p).map((c) => c / long);
    };
    return [along(h, 0), along(0, h)] as const;
  };
  const { corners, index } = refine({ at: point, slopes, inside: () => true }, finenessOf(detail, parts));
  const net = new Net();
  for (const { a, b, p } of corners) {
    let normal: number[] | undefined;
    // At a pole there is no "across": just beside it there is.
    for (const off of [0, 1e-3, 1e-2]) {
      const [s, t] = [a < 0.5 ? a + off : a - off, b < 0.5 ? b + off : b - off];
      if ((normal = unit(cross(...slopes(s, t, off ? point(s, t) : p))))) break;
    }
    net.add(p, normal ?? [0, 0, 1], [a * 16, b * 16, BETWEEN]);
  }
  return net.mesh(index);
}

/** Of a surface that is nearly everywhere, no more cells than this are drawn, larger ones then: turning it must not stutter. */
const MOST_CELLS = 24_000;
const FEWEST = 10;
/** Cells along each side of the box to look for a surface in, what each may be cut into, and about how many of those it may take. */
const CELLS = { rough: { n: 20, finest: 1, most: 0 }, quick: { n: 28, finest: 16, most: 7000 }, fine: { n: 48, finest: 16, most: 25_000 } };
const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
const EDGES = CORNERS.flatMap((_, a) => [1, 2, 4].flatMap((by) => (a & by ? [] : [[a, a | by]])));

/**
 * Where f(x, y, z) is 0. The box is cut into cells; each that the surface
 * passes through gets one point, moved onto the surface, and the points of
 * neighbours are joined (a "surface net"). Large cells say about where it is.
 * Only those it passes through are cut into small ones, all alike, and from
 * each it is followed into the next. So the less of the box it takes, the finer it is.
 */
export function level(f: Run, box: Box, scope: Scope, detail: number, parts = 1, coarser = 1, /** How many large cells it is known to be in, from before. */ seen = 0): Mesh {
  const { into, out, sides } = fitting(box);
  const steps = boxSteps(box);
  const net = new Net();
  const value = (p: readonly number[]) => {
    spend(1);
    scope[X] = out(p[0], 0);
    scope[Y] = out(p[1], 1);
    scope[Z] = out(p[2], 2);
    return f(scope);
  };
  const own = CELLS[detail > 0.4 ? "fine" : detail > 0 ? "quick" : "rough"];
  const n = Math.max(FEWEST, Math.round(own.n * coarser));
  const [finest, most, room] = [own.finest, own.most / parts, Math.max(1500, (detail > 0.4 ? MOST_CELLS : MOST_CELLS / 3) / parts)];
  // One cell more on each side, so that the faces of the box cut it off cleanly.
  const side = n + 3;
  const lines = [0, 1, 2].map((k) => lattice(into(0, k), n));
  /** Of the large cells' corners, and of the places between them. A little beside 0, which would be neither above nor below. */
  const place = (i: number, k: number) => {
    const s = (i - 1) / n;
    return s < 0 ? -1 + 2 * s : s > 1 ? 1 + 2 * (s - 1) : lines[k](s + 0.0137 / n / 16);
  };
  const values = new Float64Array(side ** 3);
  const at = (i: number, j: number, k: number) => (k * side + j) * side + i;
  for (let k = 0; k < side; k++) for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) values[at(i, j, k)] = value([place(i, 0), place(j, 1), place(k, 2)]);

  // The large cells it is in ------------------------------------------------------------
  const blocks = n + 2;
  const block = (i: number, j: number, k: number) => (k * blocks + j) * blocks + i;
  const found = new Uint8Array(blocks ** 3);
  const queue: number[] = [];
  const visit = (i: number, j: number, k: number) => {
    if (i < 0 || j < 0 || k < 0 || i >= blocks || j >= blocks || k >= blocks || found[block(i, j, k)]) return;
    found[block(i, j, k)] = 1;
    queue.push(i, j, k);
  };
  const near = CORNERS.map(([a, b, c]) => at(a, b, c));
  for (let k = 0; k < blocks; k++)
    for (let j = 0; j < blocks; j++)
      for (let i = 0; i < blocks; i++) {
        let up = 0;
        for (let c = 0; c < 8; c++) if (values[at(i, j, k) + near[c]] > 0) up++;
        if (up && up < 8) visit(i, j, k);
      }
  const cells = queue.length / 3;
  if (cells > room && n > FEWEST) return level(f, box, scope, detail, parts, coarser * Math.min(0.85, Math.cbrt(room / cells)));
  // And small things between all the corners: from where f comes nearest to 0, downhill to see whether it gets there.
  const dips: [number, number[]][] = [];
  for (let k = 1; k < side - 1; k++)
    for (let j = 1; j < side - 1; j++)
      for (let i = 1; i < side - 1; i++) {
        const v = values[at(i, j, k)];
        const lower = (w: number) => w > 0 === v > 0 && Math.abs(w) >= Math.abs(v);
        if (lower(values[at(i - 1, j, k)]) && lower(values[at(i + 1, j, k)]) && lower(values[at(i, j - 1, k)]) && lower(values[at(i, j + 1, k)]) && lower(values[at(i, j, k - 1)]) && lower(values[at(i, j, k + 1)])) dips.push([Math.abs(v), [i, j, k]]);
      }
  const small: number[][] = [];
  for (const [, from] of finest > 1 ? dips.sort((a, b) => a[0] - b[0]).slice(0, 24) : []) {
    let p = from;
    const worth = (q: number[]) => value(q.map(place));
    let v = worth(p);
    const above = v > 0;
    for (let by = 0.5; by > 0.02 && v > 0 === above; ) {
      let better: number[] | undefined;
      // Once it is through, nothing nearer to 0 on this side takes it back.
      search: for (const k of [0, 1, 2])
        for (const d of [-by, by]) {
          const q = p.map((c, m) => (m === k ? c + d : c));
          const w = worth(q);
          if (w > 0 === above ? Math.abs(w) < Math.abs(v) : !Number.isNaN(w)) [better, v] = [q, w];
          if (v > 0 !== above) break search;
        }
      if (better) p = better;
      else by /= 2;
    }
    if (v > 0 !== above && !Number.isNaN(v)) small.push(p);
  }

  // As finely as there is room for. It passes through about as many small cells as large ones times the square of this.
  let fine = Math.min(finest, Math.max(1, Math.floor(Math.sqrt(most / Math.max(1, queue.length / 3, seen)))));
  // A cell takes about 30 steps, or more if f is long.
  const before = remaining();
  value([0, 0, 0]);
  const cost = Math.max(1, Number.isFinite(before) ? before - remaining() : 1);
  while (fine > 1 && (queue.length / 3) * fine * fine * 45 * cost > remaining() * 0.7) fine--;
  for (const p of small) {
    const [i, j, k] = p.map(Math.floor);
    visit(i, j, k);
  }

  // The small cells -----------------------------------------------------------------------
  const wide = blocks * fine;
  const long = wide + 1;
  const spot = (i: number, k: number) => place(i / fine, k);
  const name = (i: number, j: number, k: number) => (k * long + j) * long + i;
  const made = new Map<number, number>();
  /** The sides of cells that it cuts: where they begin, their axis, and which way it goes there. */
  const crossed: [number, number, number, number, boolean][] = [];
  const local = fine + 1;
  const mine = new Float64Array(local ** 3);
  const inner = CORNERS.map(([a, b, c]) => (c * local + b) * local + a);
  const cell = 2 / n / fine;
  const h = cell * 0.02;
  const slope = (p: number[]) => [0, 1, 2].map((k) => (value(p.map((c, i) => (i === k ? c + h : c))) - value(p.map((c, i) => (i === k ? c - h : c)))) / (2 * h));
  const follow = (i: number, j: number, k: number) => visit(Math.floor(i / fine), Math.floor(j / fine), Math.floor(k / fine));
  /** Beyond the box, but for what its faces need to cut it off. */
  const outside = (i: number) => i < fine - 1 || i > wide - fine;
  for (let next = 0; next < queue.length; next += 3) {
    // The large cells were far too large to see it all, and it goes on into others: again, with small ones that aren't as small.
    if (fine > 1 && queue.length / 3 > 3 * Math.max(cells, seen) + 60) return level(f, box, scope, detail, parts, coarser, (2 * queue.length) / 3);
    const [bi, bj, bk] = [queue[next] * fine, queue[next + 1] * fine, queue[next + 2] * fine];
    for (let c = 0; c < local; c++) for (let b = 0; b < local; b++) for (let a = 0; a < local; a++) mine[(c * local + b) * local + a] = fine === 1 ? values[at(bi + a, bj + b, bk + c)] : value([spot(bi + a, 0), spot(bj + b, 1), spot(bk + c, 2)]);
    for (let c = 0; c < fine; c++)
      for (let b = 0; b < fine; b++)
        for (let a = 0; a < fine; a++) {
          const here = (c * local + b) * local + a;
          let up = 0;
          for (let q = 0; q < 8; q++) if (mine[here + inner[q]] > 0) up++;
          if (!up || up === 8) continue;
          const [i, j, k] = [bi + a, bj + b, bk + c];
          if (outside(i) || outside(j) || outside(k)) continue;
          const vs = inner.map((q) => mine[here + q]);
          const v = vs[0] > 0;
          [1, 2, 4].forEach((q, axis) => vs[q] > 0 !== v && crossed.push([i, j, k, axis, v]));
          for (const [p, q] of EDGES) {
            if (vs[p] > 0 === vs[q] > 0) continue;
            // The four cells around that side.
            const axis = Math.log2(q - p);
            const [s, t] = [0, 1, 2].filter((m) => m !== axis);
            for (const [ds, dt] of [[CORNERS[p][s] ? 1 : -1, 0], [0, CORNERS[p][t] ? 1 : -1], [CORNERS[p][s] ? 1 : -1, CORNERS[p][t] ? 1 : -1]]) {
              const to = [i, j, k];
              to[s] += ds;
              to[t] += dt;
              follow(to[0], to[1], to[2]);
            }
          }
          if (vs.some(Number.isNaN)) continue;
          let sum = [0, 0, 0];
          let count = 0;
          for (const [p, q] of EDGES) {
            if (vs[p] > 0 === vs[q] > 0) continue;
            const t = Number.isFinite(vs[p] - vs[q]) ? vs[p] / (vs[p] - vs[q]) : 0.5;
            CORNERS[p].forEach((d, m) => (sum[m] += d + (CORNERS[q][m] - d) * t));
            count++;
          }
          const middle = [i, j, k].map((d, m) => spot(d, m) + (sum[m] / count) * (spot(d + 1, m) - spot(d, m)));
          let p = middle;
          // Onto the surface, against the slope of f.
          let g = slope(p);
          let away = Infinity;
          for (let turn = 0; turn < 6; turn++) {
            const [w, gg] = [value(p), g.reduce((all, d) => all + d * d, 0)];
            away = Math.abs(w) / Math.sqrt(gg);
            if (!(away > cell * 1e-3) || !(gg > 0)) break;
            const to = p.map((d, m) => d - (w * g[m]) / gg);
            if (to.some((d, m) => !(Math.abs(d - middle[m]) <= cell))) break;
            p = to;
            g = slope(p);
          }
          // Where f jumps from below 0 to above it, as at a pole, it never gets there.
          if (!(away < cell * 0.15)) continue;
          made.set(name(i, j, k), net.add(p, unit(g) ?? [0, 0, 1], p.map((d, m) => (sides[m].middle + d * sides[m].half) / steps[m])));
        }
  }
  // Around every side of a cell that the surface cuts, four cells meet.
  for (const [i, j, k, axis, v] of crossed) {
    const [s, t] = axis === 0 ? [[0, 1, 0], [0, 0, 1]] : axis === 1 ? [[0, 0, 1], [1, 0, 0]] : [[1, 0, 0], [0, 1, 0]];
    const all = [[1, 1], [0, 1], [0, 0], [1, 0]].map(([a, b]) => made.get(name(i - a * s[0] - b * t[0], j - a * s[1] - b * t[1], k - a * s[2] - b * t[2])));
    if (all.some((q) => q === undefined)) continue;
    const [a, b, c, d] = (v ? all : all.reverse()) as number[];
    net.index.push(a, b, c, a, c, d);
  }
  return net.mesh();
}

/** Where all of them are above 0: the surface round that, and where the faces of the box cut through it. */
export function body(all: readonly Run[], box: Box, scope: Scope, detail: number, parts = 1): Mesh {
  const f: Run = (s) => {
    let least = Infinity;
    for (const one of all) {
      const v = one(s);
      if (Number.isNaN(v)) return v;
      least = Math.min(least, v);
    }
    return least;
  };
  const skin = level(f, box, scope, detail, parts);
  const { out, sides } = fitting(box);
  const steps = boxSteps(box);
  const net = new Net();
  const n = Math.max(8, Math.round((detail > 0.4 ? 64 : 28) / Math.sqrt(Math.max(1, parts / 2))));
  for (const axis of [0, 1, 2])
    for (const face of [-1, 1]) {
      const [s, t] = [(axis + 1) % 3, (axis + 2) % 3];
      const normal = [0, 0, 0];
      normal[axis] = face;
      const lines = [s, t].map((k) => lattice(fitting(box).into(0, k), n));
      const corner = (i: number, j: number) => {
        const p = [0, 0, 0];
        [p[axis], p[s], p[t]] = [face, lines[0](i / n), lines[1](j / n)];
        spend(1);
        // Just inside, where a face of what it is may lie on that of the box.
        [scope[X], scope[Y], scope[Z]] = p.map((c, k) => out(c * (1 - 1e-6), k));
        const v = f(scope);
        return { p, v: Number.isNaN(v) ? -Infinity : v };
      };
      type Corner = ReturnType<typeof corner>;
      const rows = Array.from({ length: n + 1 }, (_, j) => Array.from({ length: n + 1 }, (_, i) => corner(i, j)));
      const known = new Map<Corner, number>();
      const put = (c: Corner) => {
        let at = known.get(c);
        if (at === undefined) known.set(c, (at = net.add(c.p, normal, c.p.map((d, k) => (k === axis ? BETWEEN : (sides[k].middle + d * sides[k].half) / steps[k])))));
        return at;
      };
      const cut = (a: Corner, b: Corner): Corner => {
        const share = Number.isFinite(a.v - b.v) ? a.v / (a.v - b.v) : 0.5;
        return { p: a.p.map((c, k) => c + (b.p[k] - c) * share), v: 0 };
      };
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const round = [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]];
          if (round.every((c) => c.v <= 0)) continue;
          const kept = round.flatMap((c, k) => {
            const next = round[(k + 1) % 4];
            return [...(c.v > 0 ? [c] : []), ...(c.v > 0 !== next.v > 0 ? [cut(c, next)] : [])];
          }).map(put);
          for (let k = 2; k < kept.length; k++) net.index.push(kept[0], ...(face > 0 ? [kept[k - 1], kept[k]] : [kept[k], kept[k - 1]]));
        }
    }
  const caps = net.mesh();
  const join = (a: Float32Array, b: Float32Array) => {
    const both = new Float32Array(a.length + b.length);
    both.set(a);
    both.set(b, a.length);
    return both;
  };
  const index = new Uint32Array(skin.index.length + caps.index.length);
  index.set(skin.index);
  index.set(caps.index.map((i) => i + skin.at.length / 3), skin.index.length);
  return { at: join(skin.at, caps.at), normal: join(skin.normal, caps.normal), lines: join(skin.lines, caps.lines), index };
}

/** (x(t), y(t), z(t)). */
export function trail({ at, over, from, to }: Solid & { as: "path" }, box: Box, scope: Scope): Trail {
  const { into } = fitting(box);
  const out: number[] = [];
  const starts: number[] = [];
  let down = false;
  type P = { t: number; p: number[]; there: boolean };
  const point = (t: number): P => {
    spend(3);
    scope[over] = t;
    const p = at.map((f, k) => into(f(scope), k));
    return { t, p, there: p.every(Number.isFinite) };
  };
  const put = ({ p, there }: P) => {
    if (!there) return void (down = false);
    if (!down) starts.push(out.length / 3);
    down = true;
    out.push(...p.map((c) => Math.min(50, Math.max(-50, c))));
  };
  const apart = (a: P, b: P) => Math.hypot(...a.p.map((c, k) => c - b.p[k]));
  const join = (a: P, b: P, depth: number) => {
    if (depth < 8 && a.there && b.there && out.length < 60_000) {
      const m = point((a.t + b.t) / 2);
      if (!m.there || apart(a, b) > 0.03 || Math.hypot(...a.p.map((c, k) => c + b.p[k] - 2 * m.p[k])) > 0.002) {
        join(a, m, depth + 1);
        return join(m, b, depth + 1);
      }
    }
    // Still far apart after all that: it jumps.
    if (depth === 8 && apart(a, b) > 0.5) down = false;
    put(b);
  };
  const n = Math.min(3000, Math.max(200, Math.ceil(((to - from) / (2 * Math.PI)) * 64)));
  let before = point(from);
  put(before);
  for (let i = 1; i <= n; i++) {
    const next = point(from + ((to - from) * i) / n);
    if (before.there && next.there) join(before, next, 0);
    else put(next);
    before = next;
  }
  return { at: Float32Array.from(out), starts: Uint32Array.from(starts) };
}

/** Points as they are in the box. */
export function placed(at: readonly number[][], box: Box, closed = false): Trail {
  const { into } = fitting(box);
  const all = closed && at.length > 2 ? [...at, at[0]] : at;
  return { at: Float32Array.from(all.flatMap((p) => p.map(into))), starts: Uint32Array.of(0) };
}
