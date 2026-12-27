// Surfaces and curves in 3D as triangles and lines, in the box they are shown
// in: its middle is 0 and its faces are at −1 and 1.
import { spend, type Run, type Scope } from "./compile";
import { niceStep } from "./numbers";
import { PLACE, type Solid } from "./sheet";
import type { Span } from "./state";

export type Box = { x: Span; y: Span; z: Span };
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
export const boxSteps = (box: Box) => [box.x, box.y, box.z].map(([a, b]) => niceStep((b - a) / 7).step);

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
  mesh(): Mesh {
    return { at: Float32Array.from(this.at), normal: Float32Array.from(this.normal), lines: Float32Array.from(this.lines), index: Uint32Array.from(this.index) };
  }
}
const unit = (v: number[]) => {
  const size = Math.hypot(...v);
  return size > 0 && Number.isFinite(size) ? v.map((c) => c / size) : undefined;
};

/** z = f(x, y) over the floor of the box. */
export function surface(f: Run, box: Box, scope: Scope, n: number): Mesh {
  const { into, out, sides } = fitting(box);
  const steps = boxSteps(box);
  const net = new Net();
  const z = (u: number, v: number) => {
    spend(1);
    scope[X] = out(u, 0);
    scope[Y] = out(v, 1);
    const w = f(scope);
    return Number.isFinite(w) ? into(w, 2) : NaN;
  };
  // Just beside the round numbers, where things like 1/x have no value.
  const place = (i: number) => (i <= 0 ? -1 : i >= n ? 1 : -1 + (2 * (i + 1e-4)) / n);
  const h = 1e-3;
  /** Upright on the surface, from its slope there. */
  const normal = (u: number, v: number, w: number) => {
    const slope = (du: number, dv: number) => {
      const [up, down] = [z(u + du, v + dv), z(u - du, v - dv)];
      return Number.isNaN(up) ? (w - down) / h : Number.isNaN(down) ? (up - w) / h : (up - down) / (2 * h);
    };
    return unit([-slope(h, 0), -slope(0, h), 1]) ?? [0, 0, 1];
  };
  const corner = (u: number, v: number, w: number) => net.add([u, v, w], normal(u, v, w), [(u * sides[0].half + sides[0].middle) / steps[0], (v * sides[1].half + sides[1].middle) / steps[1], BETWEEN]);
  const heights: number[] = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) heights.push(z(place(i), place(j)));
  const made = new Int32Array(heights.length).fill(-1);
  const vertex = (i: number, j: number) => {
    const at = j * (n + 1) + i;
    if (made[at] < 0) made[at] = corner(place(i), place(j), heights[at]);
    return made[at];
  };
  /** Whether it goes on from one point to another, or jumps from below the box to above it. */
  const whole = (a: [number, number, number], b: [number, number, number]) => {
    const all = Math.abs(a[2] - b[2]);
    for (let turn = 0; turn < 24; turn++) {
      const [u, v] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const w = z(u, v);
      if (Number.isNaN(w)) return false;
      if (Math.abs(w - a[2]) > Math.abs(b[2] - w)) b = [u, v, w];
      else a = [u, v, w];
      if (Math.abs(a[2] - b[2]) < 0.05 * all) return true;
    }
    return false;
  };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const around = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]] as const;
      const w = around.map(([a, b]) => heights[b * (n + 1) + a]);
      const there = w.filter((v) => !Number.isNaN(v)).length;
      if (!there || w.every((v) => v > 1) || w.every((v) => v < -1)) continue;
      const point = (k: number): [number, number, number] => [place(around[k][0]), place(around[k][1]), w[k]];
      if (there === 4) {
        const [low, high] = [w.indexOf(Math.min(...w)), w.indexOf(Math.max(...w))];
        if (w[low] < -1 && w[high] > 1 && !whole(point(low), point(high))) continue;
        const [a, b, c, d] = around.map(([p, q]) => vertex(p, q));
        net.index.push(a, b, c, a, c, d);
        continue;
      }
      // At the edge of where it is defined: the cell is cut off along it.
      const cut: number[] = [];
      for (let k = 0; k < 4; k++) {
        const [here, next] = [point(k), point((k + 1) % 4)];
        if (!Number.isNaN(here[2])) cut.push(vertex(...around[k]));
        if (Number.isNaN(here[2]) === Number.isNaN(next[2])) continue;
        let [a, b] = Number.isNaN(here[2]) ? [next, here] : [here, next];
        for (let turn = 0; turn < 18; turn++) {
          const [u, v] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          const m: [number, number, number] = [u, v, z(u, v)];
          if (Number.isNaN(m[2])) b = m;
          else a = m;
        }
        cut.push(corner(...a));
      }
      for (let k = 2; k < cut.length; k++) net.index.push(cut[0], cut[k - 1], cut[k]);
    }
  return net.mesh();
}

/** (x, y, z) of u and v. */
export function sheet({ at, u, v }: Solid & { as: "sheet" }, box: Box, scope: Scope, n: number): Mesh {
  const { into } = fitting(box);
  const net = new Net();
  const point = (a: number, b: number) => {
    spend(3);
    scope[PLACE.u] = u[0] + (u[1] - u[0]) * a;
    scope[PLACE.v] = v[0] + (v[1] - v[0]) * b;
    return at.map((f, k) => into(f(scope), k));
  };
  const h = 1e-4;
  const minus = (a: number[], b: number[]) => a.map((c, k) => c - b[k]);
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const normal = (a: number, b: number): number[] => {
    const across = (p: number, q: number) => minus(point(Math.min(1, p + h), q), point(Math.max(0, p - h), q));
    const up = (p: number, q: number) => minus(point(p, Math.min(1, q + h)), point(p, Math.max(0, q - h)));
    // At a pole there is no "across": just beside it there is.
    for (const off of [0, 1e-3, 1e-2]) {
      const [p, q] = [a < 0.5 ? a + off : a - off, b < 0.5 ? b + off : b - off];
      const found = unit(cross(across(p, q), up(p, q)));
      if (found) return found;
    }
    return [0, 0, 1];
  };
  const made: number[] = [];
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const p = point(i / n, j / n);
      made.push(p.every(Number.isFinite) ? net.add(p, normal(i / n, j / n), [(i / n) * 16, (j / n) * 16, BETWEEN]) : -1);
    }
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [made[j * (n + 1) + i], made[j * (n + 1) + i + 1], made[(j + 1) * (n + 1) + i + 1], made[(j + 1) * (n + 1) + i]];
      if (a >= 0 && b >= 0 && c >= 0) net.index.push(a, b, c);
      if (a >= 0 && c >= 0 && d >= 0) net.index.push(a, c, d);
    }
  return net.mesh();
}

/**
 * Where f(x, y, z) is 0. The box is cut into cells; each that the surface
 * passes through gets one point, moved onto the surface, and the points of
 * neighbours are joined (a "surface net").
 */
export function level(f: Run, box: Box, scope: Scope, n: number): Mesh {
  const { out, sides } = fitting(box);
  const steps = boxSteps(box);
  const net = new Net();
  const value = (p: readonly number[]) => {
    spend(1);
    scope[X] = out(p[0], 0);
    scope[Y] = out(p[1], 1);
    scope[Z] = out(p[2], 2);
    return f(scope);
  };
  // One cell more on each side, so that the faces of the box cut it off cleanly.
  const side = n + 3;
  const cell = 2 / n;
  const place = (i: number) => -1 + (i - 1 + 0.0137) * cell;
  const values = new Float64Array(side ** 3);
  const at = (i: number, j: number, k: number) => (k * side + j) * side + i;
  for (let k = 0; k < side; k++) for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) values[at(i, j, k)] = value([place(i), place(j), place(k)]);

  const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1, (c >> 1) & 1, c >> 2]);
  const EDGES = CORNERS.flatMap((_, a) => [1, 2, 4].flatMap((by) => (a & by ? [] : [[a, a | by]])));
  const near = CORNERS.map(([a, b, c]) => at(a, b, c));
  const made = new Int32Array(side ** 3).fill(-1);
  const h = cell * 0.02;
  const slope = (p: number[]) => [0, 1, 2].map((k) => (value(p.map((c, i) => (i === k ? c + h : c))) - value(p.map((c, i) => (i === k ? c - h : c)))) / (2 * h));
  for (let k = 0; k < side - 1; k++)
    for (let j = 0; j < side - 1; j++)
      for (let i = 0; i < side - 1; i++) {
        const here = at(i, j, k);
        let up = 0;
        for (let c = 0; c < 8; c++) if (values[here + near[c]] > 0) up++;
        if (!up || up === 8) continue;
        const vs = near.map((c) => values[here + c]);
        if (vs.some(Number.isNaN)) continue;
        let p = [0, 0, 0];
        let count = 0;
        for (const [a, b] of EDGES) {
          if (vs[a] > 0 === vs[b] > 0) continue;
          const t = Number.isFinite(vs[a] - vs[b]) ? vs[a] / (vs[a] - vs[b]) : 0.5;
          CORNERS[a].forEach((c, q) => (p[q] += c + (CORNERS[b][q] - c) * t));
          count++;
        }
        const middle = [i, j, k].map((c, q) => place(c) + (p[q] / count) * cell);
        p = middle;
        // Onto the surface, against the slope of f.
        let g = slope(p);
        let away = Infinity;
        for (let turn = 0; turn < 6; turn++) {
          const [v, gg] = [value(p), g.reduce((sum, c) => sum + c * c, 0)];
          away = Math.abs(v) / Math.sqrt(gg);
          if (!(away > cell * 1e-3) || !(gg > 0)) break;
          const to = p.map((c, q) => c - (v * g[q]) / gg);
          if (to.some((c, q) => !(Math.abs(c - middle[q]) <= cell))) break;
          p = to;
          g = slope(p);
        }
        // Where f jumps from below 0 to above it, as at a pole, it never gets there.
        if (!(away < cell * 0.15)) continue;
        made[here] = net.add(p, unit(g) ?? [0, 0, 1], p.map((c, q) => (sides[q].middle + c * sides[q].half) / steps[q]));
      }
  // Around every side of a cell that the surface cuts, four cells meet.
  const quad = (all: number[], flip: boolean) => {
    if (all.some((v) => v < 0)) return;
    const [a, b, c, d] = flip ? all : [...all].reverse();
    net.index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < side - 1; k++)
    for (let j = 1; j < side - 1; j++)
      for (let i = 1; i < side - 1; i++) {
        const v = values[at(i, j, k)] > 0;
        if (v !== values[at(i + 1, j, k)] > 0) quad([made[at(i, j - 1, k - 1)], made[at(i, j, k - 1)], made[at(i, j, k)], made[at(i, j - 1, k)]], v);
        if (v !== values[at(i, j + 1, k)] > 0) quad([made[at(i - 1, j, k - 1)], made[at(i - 1, j, k)], made[at(i, j, k)], made[at(i, j, k - 1)]], v);
        if (v !== values[at(i, j, k + 1)] > 0) quad([made[at(i - 1, j - 1, k)], made[at(i, j - 1, k)], made[at(i, j, k)], made[at(i - 1, j, k)]], v);
      }
  return net.mesh();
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
