// The best fit: the values of a model's names that bring it closest to a list
// of numbers, by least squares. A model that is linear in its names is solved
// exactly; any other is walked towards from several places (Levenberg and
// Marquardt's way), always the same ones, so that the same table gives the
// same answer.
import { spend, type List, type Num, type Scope } from "./compile";
import { Mistake } from "./read";

export type Fit = { params: number[]; /** How much of the spread it explains: 1 is all of it. */ r2: number; /** Not found by one straight calculation. */ curved?: boolean };

/** Solves a small system by elimination. Undefined when it has no one answer. */
function solve(a: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let best = i;
    for (let k = i + 1; k < n; k++) if (Math.abs(m[k][i]) > Math.abs(m[best][i])) best = k;
    if (!(Math.abs(m[best][i]) > 1e-300)) return;
    [m[i], m[best]] = [m[best], m[i]];
    for (let k = i + 1; k < n; k++) {
      const by = m[k][i] / m[i][i];
      for (let j = i; j <= n; j++) m[k][j] -= by * m[i][j];
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let left = m[i][n];
    for (let j = i + 1; j < n; j++) left -= m[i][j] * out[j];
    out[i] = left / m[i][i];
  }
  return out.every(Number.isFinite) ? out : undefined;
}

/** Least squares for columns, by turning them upright one after another (Gram and Schmidt's way, twice over). */
function linear(columns: number[][], y: number[]): number[] | undefined {
  const n = columns.length;
  const q: number[][] = [];
  const r = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const dot = (a: number[], b: number[]) => a.reduce((sum, v, i) => sum + v * b[i], 0);
  for (let j = 0; j < n; j++) {
    let v = [...columns[j]];
    const size = Math.sqrt(dot(v, v));
    for (let pass = 0; pass < 2; pass++)
      for (let k = 0; k < j; k++) {
        const by = dot(q[k], v);
        r[k][j] += by;
        v = v.map((x, i) => x - by * q[k][i]);
      }
    r[j][j] = Math.sqrt(dot(v, v));
    if (!(r[j][j] > 1e-11 * size)) return;
    q.push(v.map((x) => x / r[j][j]));
  }
  const out = new Array<number>(n).fill(0);
  for (let j = n - 1; j >= 0; j--) {
    let left = dot(q[j], y);
    for (let k = j + 1; k < n; k++) left -= r[j][k] * out[k];
    out[j] = left / r[j][j];
  }
  return out;
}

/** With `logs` it goes by the logarithms of both sides. */
export function fit(seen: Num | List, model: Num | List, slots: number[], logs = false): Fit {
  const s: Scope = new Array(Math.max(...slots) + 64).fill(0);
  const plain = (v: Num | List, i: number) => (v.k === "num" ? v.run(s) : v.at(s, i));
  const at = logs ? (v: Num | List, i: number) => Math.log(plain(v, i)) : plain;
  const put = (p: number[]) => p.forEach((v, k) => (s[slots[k]] = v));
  const count = Math.min(...[seen, model].flatMap((v) => (v.k === "list" ? [v.len(s)] : [])));
  const m = slots.length;

  // Empty cells don't count.
  put(new Array(m).fill(1));
  const rows = Array.from({ length: count }, (_, i) => i).filter((i) => seen.k === "num" || !seen.v || Number.isFinite(seen.v[i]));
  if (rows.length < 2) throw new Mistake("There aren’t enough numbers to go by yet.");
  if (logs && rows.some((i) => !(plain(seen, i) > 0))) throw new Mistake("Only numbers above 0 have a logarithm to go by.");
  /** How far off each number is: what is seen less what the model says. */
  const off = (p: number[]) => {
    put(p);
    spend(rows.length);
    return rows.map((i) => at(seen, i) - at(model, i));
  };
  const squares = (v: number[]) => v.reduce((sum, x) => sum + x * x, 0);

  const done = (params: number[]): Fit => {
    const left = squares(off(params));
    const y = rows.map((i) => at(seen, i));
    const mean = y.reduce((a, b) => a + b, 0) / y.length;
    const spread = squares(y.map((v) => v - mean));
    return { params, r2: spread ? 1 - left / spread : left < 1e-20 ? 1 : 0 };
  };

  // Linear in every name: moving two of them is the same as moving each.
  const zero = off(new Array(m).fill(0));
  const unit = Array.from({ length: m }, (_, k) => off(Array.from({ length: m }, (_, j) => +(j === k))));
  if (zero.every(Number.isFinite)) {
    const columns = unit.map((u) => u.map((v, i) => zero[i] - v));
    const try_ = Array.from({ length: m }, (_, k) => 0.7 + 1.3 * k);
    const together = off(try_);
    const straight = together.every((v, i) => {
      const expected = columns.reduce((left, c, k) => left - c[i] * try_[k], zero[i]);
      return Math.abs(v - expected) <= 1e-9 * (1 + Math.abs(zero[i]) + columns.reduce((sum, c, k) => sum + Math.abs(c[i] * try_[k]), 0));
    });
    if (straight) {
      const params = linear(columns, zero);
      if (params) return done(params);
      throw new Mistake("The numbers don’t settle on one answer: there may be too few of them, or a name too many.");
    }
  }

  let best: { p: number[]; left: number } | undefined;
  let agreed = 0;
  // Always the same "chance", from the first number on.
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let start = 0; start < 40 && agreed < 4; start++) {
    const p = Array.from({ length: m }, () => (start ? (chance() < 0.35 ? -1 : 1) * 10 ** (chance() * 3 - 1.5) : 1));
    const found = walk(p);
    if (!found) continue;
    if (best && Math.abs(found.left - best.left) <= 1e-6 * (best.left + 1e-12)) agreed++;
    if (!best || found.left < best.left * (1 - 1e-6)) {
      agreed = 0;
      best = found;
    }
    if (best.left < 1e-18) break;
  }
  if (!best) throw new Mistake("No values were found that fit this.");
  return { ...done(best.p), curved: true };

  function walk(p: number[]) {
    let r = off(p);
    let left = squares(r);
    if (!Number.isFinite(left)) return;
    let damp = 1e-2;
    for (let turn = 0; turn < 120; turn++) {
      const slopes = p.map((v, k) => {
        const h = 1e-6 * Math.max(Math.abs(v), 1e-2);
        const [up, down] = [1, -1].map((by) => off(p.map((x, j) => (j === k ? x + by * h : x))));
        return up.map((u, i) => (down[i] - u) / (2 * h));
      });
      const g = slopes.map((a) => a.reduce((sum, v, i) => sum + v * r[i], 0));
      const h = slopes.map((a) => slopes.map((b) => a.reduce((sum, v, i) => sum + v * b[i], 0)));
      let moved = false;
      for (let tries = 0; tries < 12; tries++) {
        const step = solve(h.map((row, i) => row.map((v, j) => (i === j ? v * (1 + damp) + 1e-12 : v))), g);
        const next = step && p.map((v, k) => v + step[k]);
        const off_ = next && off(next);
        const then = off_ ? squares(off_) : NaN;
        if (then <= left) {
          moved = left - then > 1e-14 * left;
          [p, r, left] = [next!, off_!, then];
          damp = Math.max(damp / 8, 1e-12);
          break;
        }
        damp *= 5;
      }
      if (!moved) break;
    }
    return { p, left };
  }
}
