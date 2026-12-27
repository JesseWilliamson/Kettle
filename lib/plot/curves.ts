// The curves of the flat plot as points close enough together to look smooth.
// Everything is laid on a grid that stays put in the plane, so that a curve
// doesn't shimmer while it is moved.
import { spend, type Run, type Scope } from "./compile";
import { PLACE, type Flat } from "./sheet";
import type { Span } from "./state";

/** What is to be covered, and how many units a pixel is along each axis. */
export type View = { x: Span; y: Span; px: number; py: number };
/** Lines as x, y, x, y, … and which point each line starts at. */
export type Path = { at: Float64Array; starts: Uint32Array };

/** Beside every round number: 1/x isn't asked for at 0, nor sin(πx) only where it is 0. */
const ASIDE = 0.381966;
/** The power of two at or under this. */
const steps = (least: number) => 2 ** Math.floor(Math.log2(least));

class Pen {
  private readonly at: number[] = [];
  private readonly starts: number[] = [];
  private down = false;
  get count() {
    return this.at.length / 2;
  }
  up() {
    this.down = false;
  }
  to(x: number, y: number) {
    if (!this.down) this.starts.push(this.at.length / 2);
    this.down = true;
    this.at.push(x, y);
  }
  path(): Path {
    return { at: Float64Array.from(this.at), starts: Uint32Array.from(this.starts) };
  }
}
export const start = (path: Path, i: number) => path.starts[i];
export const end = (path: Path, i: number) => path.starts[i + 1] ?? path.at.length / 2;

// y = f(x) --------------------------------------------------------------------------
const DEEPEST = 6;

/** The graph of a function, broken where it jumps and ended where it stops being defined. */
export function graph(f: Run, across: "x" | "y", view: View, scope: Scope, only?: Span): Path {
  const at = PLACE[across];
  const other = across === "x" ? "y" : "x";
  const [pu, pw] = across === "x" ? [view.px, view.py] : [view.py, view.px];
  const [from, to] = only ? [Math.max(only[0], view[across][0]), Math.min(only[1], view[across][1])] : view[across];
  const pen = new Pen();
  if (!(from < to)) return pen.path();
  // Far enough outside to be out of sight, near enough for a canvas.
  const far = 20 * (view[other][1] - view[other][0]);
  const [low, high] = [view[other][0] - far, view[other][1] + far];
  const value = (u: number) => {
    spend(1);
    scope[at] = u;
    const w = f(scope);
    return Number.isFinite(w) ? w : NaN;
  };
  const put = (u: number, w: number) => {
    const kept = Math.min(high, Math.max(low, w));
    across === "x" ? pen.to(u, kept) : pen.to(kept, u);
  };

  const step = steps(pu * 1.5);
  const us: number[] = [from];
  for (let k = Math.ceil(from / step); (k + ASIDE) * step < to; k++) if ((k + ASIDE) * step > from) us.push((k + ASIDE) * step);
  us.push(to);
  const ws = us.map(value);
  /** How much it bends at a point, in pixels. */
  const bend = (i: number) => (i <= 0 || i >= ws.length - 1 ? 0 : Math.abs(ws[i - 1] - 2 * ws[i] + ws[i + 1]) / pw);
  const rough: boolean[] = [];
  let many = 0;
  for (let i = 0; i < us.length - 1; i++) {
    rough[i] = !(Math.max(bend(i), bend(i + 1)) < 0.5);
    if (rough[i] && !Number.isNaN(ws[i] + ws[i + 1])) many++;
  }
  // Of something that goes up and down everywhere, a band is all there is to see.
  const deepest = many > us.length * 0.5 ? 2 : many > us.length * 0.2 ? 4 : DEEPEST;

  /** The last point between a, where it is defined, and b, where it isn't. */
  const edge = (a: number, b: number): [number, number] => {
    let w = value(a);
    for (let i = 0; i < 48; i++) {
      const m = (a + b) / 2;
      if (m === a || m === b) break;
      const wm = value(m);
      if (Number.isNaN(wm)) b = m;
      else [a, w] = [m, wm];
    }
    return [a, w];
  };
  /** From one point, already drawn, to the next. */
  const join = (u0: number, w0: number, u1: number, w1: number, depth: number) => {
    const m = (u0 + u1) / 2;
    const wm = value(m);
    if (Number.isNaN(wm)) {
      const [a, wa] = edge(u0, m);
      const [b, wb] = edge(u1, m);
      put(a, wa);
      // A single point that is missing, like 0 in sin(x)/x, can't be seen.
      if (b - a > pu * 1e-3 || Math.abs(wb - wa) > pw) pen.up();
      put(b, wb);
      return put(u1, w1);
    }
    const straight = Math.abs(w0 + w1 - 2 * wm) < 0.4 * pw;
    if (straight && depth < deepest) {
      put(m, wm);
      return put(u1, w1);
    }
    if (depth < deepest) {
      join(u0, w0, m, wm, depth + 1);
      return join(m, wm, u1, w1, depth + 1);
    }
    if (Math.abs(w1 - w0) > 2 * pw && !((w0 > view[other][1] && w1 > view[other][1]) || (w0 < view[other][0] && w1 < view[other][0]))) {
      const gap = jump(u0, w0, u1, w1);
      if (gap) {
        put(gap[0], gap[1]);
        pen.up();
        put(gap[2], gap[3]);
      }
    }
    put(u1, w1);
  };
  /** Halves again and again to where it changes most: a jump stays as large however near it gets. */
  const jump = (a: number, wa: number, b: number, wb: number) => {
    const whole = Math.abs(wb - wa);
    for (let i = 0; i < 48; i++) {
      const m = (a + b) / 2;
      if (m === a || m === b) break;
      const wm = value(m);
      if (Number.isNaN(wm)) break;
      if (Math.abs(wm - wa) > Math.abs(wb - wm)) [b, wb] = [m, wm];
      else [a, wa] = [m, wm];
      if (Math.abs(wb - wa) < 0.02 * whole) return;
    }
    return [a, wa, b, wb];
  };

  for (let i = 0; i < us.length; i++) {
    const [u0, w0, u, w] = [us[i - 1], ws[i - 1], us[i], ws[i]];
    if (Number.isNaN(w)) {
      if (i && !Number.isNaN(w0)) put(...edge(u0, u));
      pen.up();
    } else if (!i) put(u, w);
    else if (Number.isNaN(w0)) {
      put(...edge(u, u0));
      put(u, w);
    } else if (rough[i - 1]) join(u0, w0, u, w, 1);
    else put(u, w);
  }
  return pen.path();
}

// (x(t), y(t)) ------------------------------------------------------------------------
const MOST_POINTS = 24_000;

export function path(curve: Flat & { as: "path" }, view: View, scope: Scope): Path {
  const { at, from, to } = curve;
  const pen = new Pen();
  type P = [t: number, x: number, y: number];
  const point = (t: number): P => {
    spend(2);
    scope[at] = t;
    const x = curve.x(scope);
    const y = curve.y(scope);
    return Number.isFinite(x + y) ? [t, x, y] : [t, NaN, NaN];
  };
  const missing = (p: P) => Number.isNaN(p[1]);
  const far = 20;
  const clampTo = ([low, high]: Span, v: number) => Math.min(high + far * (high - low), Math.max(low - far * (high - low), v));
  const put = (p: P) => pen.to(clampTo(view.x, p[1]), clampTo(view.y, p[2]));
  const apart = (a: P, b: P) => Math.hypot((a[1] - b[1]) / view.px, (a[2] - b[2]) / view.py);
  /** Whether nothing between the two can be in sight. */
  const away = (a: P, b: P) =>
    (a[1] < view.x[0] && b[1] < view.x[0]) || (a[1] > view.x[1] && b[1] > view.x[1]) || (a[2] < view.y[0] && b[2] < view.y[0]) || (a[2] > view.y[1] && b[2] > view.y[1]);
  const edge = (a: P, b: P): P => {
    for (let i = 0; i < 40; i++) {
      const m = point((a[0] + b[0]) / 2);
      if (missing(m)) b = m;
      else a = m;
    }
    return a;
  };
  const jumps = (a: P, b: P) => {
    const whole = apart(a, b);
    for (let i = 0; i < 40; i++) {
      const m = point((a[0] + b[0]) / 2);
      if (missing(m)) return true;
      if (apart(a, m) > apart(m, b)) b = m;
      else a = m;
      if (apart(a, b) < 0.02 * whole) return false;
    }
    return true;
  };
  const join = (a: P, b: P, depth: number) => {
    const long = apart(a, b);
    if (long < 1.5 || pen.count > MOST_POINTS || (depth > 2 && away(a, b))) return put(b);
    const m = point((a[0] + b[0]) / 2);
    if (missing(m)) {
      put(edge(a, m));
      pen.up();
      put(edge(b, m));
      return put(b);
    }
    const off = Math.hypot((a[1] + b[1] - 2 * m[1]) / view.px, (a[2] + b[2] - 2 * m[2]) / view.py) / 2;
    if (off < 0.25 && depth > 1) {
      put(m);
      return put(b);
    }
    if (depth < 14) {
      join(a, m, depth + 1);
      return join(m, b, depth + 1);
    }
    if (long > 4 && jumps(a, b)) pen.up();
    put(b);
  };
  // About a hundred to a turn, whatever it is that turns.
  const n = Math.min(4000, Math.max(200, Math.ceil(((to - from) / (2 * Math.PI)) * 100)));
  let before = point(from);
  if (!missing(before)) put(before);
  for (let i = 1; i <= n; i++) {
    const next = point(i === n ? to : from + ((to - from) * (i - ASIDE * 0.01)) / n);
    if (missing(next)) {
      if (!missing(before)) put(edge(before, next));
      pen.up();
    } else if (missing(before)) {
      put(edge(next, before));
      put(next);
    } else join(before, next, 0);
    before = next;
  }
  return pen.path();
}

// f(x, y) = 0 --------------------------------------------------------------------------
/** Cells of the coarse look, in fine ones. */
const COARSE = 4;
const UNKNOWN = 8.9e307;
let store = new Float64Array(0);

type Lattice = { nx: number; ny: number; x: (i: number) => number; y: (j: number) => number };
function lattice(view: View): Lattice {
  const [cx, cy] = [steps(view.px * 3.2), steps(view.py * 3.2)];
  const first = (from: number, cell: number) => Math.floor(from / cell / COARSE) * COARSE;
  const cells = (from: number, to: number, cell: number) => Math.ceil((to / cell - first(from, cell)) / COARSE) * COARSE;
  const [i0, j0] = [first(view.x[0], cx), first(view.y[0], cy)];
  return { nx: cells(...view.x, cx), ny: cells(...view.y, cy), x: (i) => (i0 + i + ASIDE) * cx, y: (j) => (j0 + j + ASIDE) * cy };
}

/**
 * Follows the line between where f is above 0 and where it isn't, cell by
 * cell: a coarse look over everything, then a fine one along the line.
 * `closed` is for regions: outside the view counts as outside, so the line
 * always closes, and it is taken wherever the sign changes. Without it, a
 * change of sign where f jumps, as at the pole of 1/x, isn't a line.
 */
function follow(f: (x: number, y: number) => number, view: View, closed: boolean): Path {
  const { nx, ny, x, y } = lattice(view);
  const across = nx + 1;
  const size = across * (ny + 1);
  if (store.length < size) store = new Float64Array(size);
  const values = store.fill(UNKNOWN, 0, size);
  const value = (i: number, j: number) => {
    const at = j * across + i;
    let v = values[at];
    if (v === UNKNOWN) {
      if (closed && (!i || !j || i === nx || j === ny)) v = -1;
      else {
        spend(1);
        v = f(x(i), y(j));
        if (closed && Number.isNaN(v)) v = -1;
      }
      values[at] = v;
    }
    return v;
  };

  // The points where the line crosses the sides of cells, and what each is joined to.
  const xs: number[] = [];
  const ys: number[] = [];
  const next: number[] = [];
  const last: number[] = [];
  const crossings = new Map<number, number>();
  /** Between node (i, j) and the one beside it, or above it. −1 if there is nothing to draw. */
  const crossing = (i: number, j: number, up: boolean): number => {
    const key = (j * across + i) * 2 + +up;
    const known = crossings.get(key);
    if (known !== undefined) return known;
    const [x0, y0, x1, y1] = [x(i), y(j), x(i + +!up), y(j + +up)];
    let [a, b] = [0, 1];
    let [fa, fb] = [value(i, j), value(i + +!up, j + +up)];
    const edge = closed && (!i || !j || i + +!up === nx || j + +up === ny);
    let found = -1;
    if (edge) {
      a = b = fa > 0 ? 1 : 0;
      found = 0;
    } else {
      const whole = Math.abs(fb - fa);
      const g = (t: number) => {
        spend(1);
        const v = f(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t);
        return Number.isNaN(v) && closed ? -1 : v;
      };
      for (let turn = 0; turn < 8; turn++) {
        const m = (a + b) / 2;
        const fm = g(m);
        if (Number.isNaN(fm)) break;
        const straight = Math.abs(fm - (fa + fb) / 2) < 0.02 * Math.abs(fb - fa);
        if (fm > 0 === fa > 0) [a, fa] = [m, fm];
        else [b, fb] = [m, fm];
        if (straight && turn) break;
      }
      if (closed || Math.abs(fb - fa) < 0.6 * whole) found = 0;
    }
    if (!found) {
      const span = fb - fa;
      const t = edge || !Number.isFinite(span) || !span ? (a + b) / 2 : Math.min(b, Math.max(a, a - (fa * (b - a)) / span));
      found = xs.length;
      xs.push(x0 + (x1 - x0) * t);
      ys.push(y0 + (y1 - y0) * t);
      next.push(-1);
      last.push(-1);
    }
    crossings.set(key, found);
    return found;
  };
  const link = (a: number, b: number) => {
    if (a < 0 || b < 0) return;
    if (next[a] < 0) next[a] = b;
    else last[a] = b;
    if (next[b] < 0) next[b] = a;
    else last[b] = a;
  };

  const seen = new Uint8Array(nx * ny);
  const queue: number[] = [];
  const add = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= nx || j >= ny || seen[j * nx + i]) return;
    seen[j * nx + i] = 1;
    queue.push(i, j);
  };
  const changes = (all: number[]) => all.some((v) => v > 0) && all.some((v) => v <= 0);
  for (let j = 0; j < ny; j += COARSE)
    for (let i = 0; i < nx; i += COARSE) {
      const all = [value(i, j), value(i + COARSE, j), value(i + COARSE, j + COARSE), value(i, j + COARSE)];
      // Where f stops being defined the line may go on, unseen from the corners.
      if (!changes(all) && !(all.some(Number.isNaN) && !all.every(Number.isNaN))) continue;
      for (let dj = 0; dj < COARSE; dj++) for (let di = 0; di < COARSE; di++) add(i + di, j + dj);
    }
  while (queue.length) {
    const j = queue.pop()!;
    const i = queue.pop()!;
    const [a, b, c, d] = [value(i, j), value(i + 1, j), value(i + 1, j + 1), value(i, j + 1)];
    if (Number.isNaN(a + b + c + d) && (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d))) continue;
    const [bottom, right, top, left] = [a > 0 !== b > 0, b > 0 !== c > 0, d > 0 !== c > 0, a > 0 !== d > 0];
    if (!bottom && !right && !top && !left) continue;
    const [pb, pr, pt, pl] = [bottom ? crossing(i, j, false) : -1, right ? crossing(i + 1, j, true) : -1, top ? crossing(i, j + 1, false) : -1, left ? crossing(i, j, true) : -1];
    if (bottom && right && top && left) {
      // Two lines pass: the middle says which corners belong together.
      const middle = f((x(i) + x(i + 1)) / 2, (y(j) + y(j + 1)) / 2) > 0;
      if (middle === a > 0) {
        link(pb, pr);
        link(pt, pl);
      } else {
        link(pb, pl);
        link(pr, pt);
      }
    } else {
      const two = [bottom && pb, right && pr, top && pt, left && pl].filter((p): p is number => p !== false);
      link(two[0], two[1]);
    }
    if (bottom) add(i, j - 1);
    if (right) add(i + 1, j);
    if (top) add(i, j + 1);
    if (left) add(i - 1, j);
  }

  // Joined up into lines, from their ends first.
  const pen = new Pen();
  const used = new Uint8Array(xs.length);
  const walk = (from: number) => {
    pen.up();
    let [before, at] = [-1, from];
    while (at >= 0 && !used[at]) {
      used[at] = 1;
      pen.to(xs[at], ys[at]);
      const to = next[at] === before ? last[at] : next[at];
      [before, at] = [at, to];
    }
    if (at === from && before !== from) pen.to(xs[from], ys[from]);
  };
  for (let i = 0; i < xs.length; i++) if (!used[i] && next[i] >= 0 && last[i] < 0) walk(i);
  for (let i = 0; i < xs.length; i++) if (!used[i] && next[i] >= 0) walk(i);
  return pen.path();
}

const inPlane = (f: Run, scope: Scope) => (x: number, y: number) => {
  scope[PLACE.x] = x;
  scope[PLACE.y] = y;
  return f(scope);
};
export function level(f: Run, view: View, scope: Scope): Path {
  const g = inPlane(f, scope);
  const found = follow(g, view, false);
  return found.starts.length ? found : touched(g, view);
}
/**
 * Where f comes down to 0 and goes up again, as x² − 2xy + y² does: it never
 * changes sign, but its slope does. Followed along one direction, and kept
 * where f is as good as 0.
 */
function touched(f: (x: number, y: number) => number, view: View): Path {
  const pen = new Pen();
  // Not along the axes, where many a curve lies.
  const [dx, dy] = [0.0813 * view.px, 0.0583 * view.py];
  const slope = follow((x, y) => f(x + dx, y + dy) - f(x - dx, y - dy), view, false);
  spend(slope.at.length);
  const near = (x: number, y: number) => {
    const [middle, up, down] = [f(x, y), f(x + 10 * dx, y + 10 * dy), f(x - 10 * dx, y - 10 * dy)];
    // A tenth of a pixel from it, f would be a hundredth of what it is a pixel away.
    return Math.abs(middle) <= 0.01 * Math.min(Math.abs(up), Math.abs(down)) && up > 0 === down > 0;
  };
  for (let i = 0; i < slope.starts.length; i++) {
    pen.up();
    for (let p = start(slope, i); p < end(slope, i); p++) {
      const [x, y] = [slope.at[2 * p], slope.at[2 * p + 1]];
      if (near(x, y)) pen.to(x, y);
      else pen.up();
    }
  }
  return pen.path();
}

/** What an inequality shades, as closed outlines, and the lines at its edges. */
export function region(all: (Flat & { as: "region" })["all"], view: View, scope: Scope): { inside: Path; edges: { path: Path; strict: boolean }[] } {
  const fs = all.map((a) => inPlane(a.f, scope));
  const inside = follow((x, y) => {
    let least = Infinity;
    for (const f of fs) {
      const v = f(x, y);
      if (!(v > 0)) return Number.isNaN(v) ? NaN : v || -1e-300;
      if (v < least) least = v;
    }
    return least;
  }, view, true);
  const edges = all.map(({ strict }, k) => {
    const whole = follow(fs[k], view, false);
    // Only where the others hold too.
    const others = fs.filter((_, i) => i !== k);
    if (!others.length) return { path: whole, strict };
    const pen = new Pen();
    for (let i = 0; i < whole.starts.length; i++) {
      pen.up();
      for (let p = start(whole, i); p < end(whole, i); p++) {
        const [x, y] = [whole.at[2 * p], whole.at[2 * p + 1]];
        if (others.every((f) => f(x, y) > 0)) pen.to(x, y);
        else pen.up();
      }
    }
    return { path: pen.path(), strict };
  });
  return { inside, edges };
}

/** Points in order as a line. With parts missing in between, each part of a closed one ends where it began. */
export function line(at: readonly number[][], closed = false): Path {
  const pen = new Pen();
  for (const [x, y] of at) Number.isFinite(x + y) ? pen.to(x, y) : pen.up();
  if (closed && at.length > 2 && at.every(([x, y]) => Number.isFinite(x + y))) pen.to(at[0][0], at[0][1]);
  return pen.path();
}
