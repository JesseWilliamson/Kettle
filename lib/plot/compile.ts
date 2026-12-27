// Makes functions of the trees that read.ts makes: closures over an array of
// numbers, one place for each name that changes while something is drawn (x, a
// sum's n). What can't change is worked out once. Every loop pays from a
// budget, so that nothing typed can keep the page busy.
import { law, LAWS, random, type Law } from "./chance";
import { derive, names, parts } from "./derive";
import { Mistake, shownName, type Node, type Rel } from "./read";

export type Scope = number[];
export type Run = (s: Scope) => number;
/** `v` is what it is worth, if that can't change while drawing. */
export type Num = { k: "num"; run: Run; v?: number };
export type List = { k: "list"; len: Run; at: (s: Scope, i: number) => number; v?: number[] };
/** One point, or as many as its longest list. */
export type Point = { k: "point"; c: (Num | List)[] };
export type Figure = { k: "figure"; figure: "polygon" | "segment" | "vector" | "circle" | "sphere" | "histogram" | "dotplot" | "boxplot" | "rgb" | "hsv" | "tone" | keyof typeof LAWS; of: Value[] };
export type Value = Num | List | Point | Figure;

/** A function of the person's own. With `starts` it uses itself, and those say what it is at some places: f(0) = 1. */
export type Made = { params: string[]; body: Node; starts?: { at: number[]; to: Num }[] };
export type Names = {
  values: ReadonlyMap<string, Value>;
  functions: ReadonlyMap<string, Made>;
  degrees: boolean;
};

/** A sum, a product or an integral. */
type Repeated = Extract<Node, { from: Node; body: Node }>;

const LONGEST_LIST = 10_000;
/** How often a function may go into itself before it is given up. */
const DEEPEST = 300;
const tooLong = () => new Mistake(`A list can have at most ${LONGEST_LIST.toLocaleString("en")} things in it.`);
/** The largest tree, with the functions it uses written out in it. */
const LARGEST = 30_000;

export class TooMuch extends Mistake {
  constructor() {
    super("This takes too long to work out.");
  }
}
let left = Infinity;
/** Runs something that may take this many steps: a step is about one number worked out. */
export function within<T>(budget: number, run: () => T): T {
  const before = left;
  left = budget;
  try {
    return run();
  } finally {
    left = before;
  }
}
export function spend(steps: number) {
  if (!((left -= steps) >= 0)) throw new TooMuch();
}
/** What is left of them, for what can be drawn more or less finely. */
export const remaining = () => left;

export const constant = (v: number): Num => ({ k: "num", run: () => v, v });
/** A name that changes while drawing, by its place. */
export const running = (slot: number): Num => ({ k: "num", run: (s) => s[slot] });
export const isStill = (value: Value): boolean =>
  value.k === "point" ? value.c.every(isStill) : value.k === "figure" ? value.of.every(isStill) : value.v !== undefined;

const number = (run: Run, ...of: Value[]): Num => (of.every(isStill) ? constant(run([])) : { k: "num", run });
export const whole = (list: List, s: Scope): number[] => {
  if (list.v) return list.v;
  const n = list.len(s);
  spend(n);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(list.at(s, i));
  return out;
};
function listOf(len: Run, at: List["at"], ...of: Value[]): List {
  const list: List = {
    k: "list",
    len: (s) => {
      const n = len(s);
      if (n > LONGEST_LIST) throw tooLong();
      return n > 0 ? n : 0;
    },
    at,
  };
  return of.every(isStill) ? fixed(whole(list, [])) : list;
}
/** A list that is only ever worked out as a whole. */
const listFrom = (run: (s: Scope) => number[], ...of: Value[]): List =>
  of.every(isStill) ? fixed(run([])) : listOf((s) => run(s).length, (s, i) => run(s)[i], ...of);
export const fixed = (v: number[]): List => ({ k: "list", len: () => v.length, at: (_, i) => v[i] ?? NaN, v });

type Plain = Num | List;
/** Works on numbers, and on lists one by one. */
function each(f: (...n: number[]) => number, args: Plain[], fast?: Run): Plain {
  if (args.every((a) => a.k === "num")) {
    const [a, b] = args.map((x) => (x as Num).run);
    const runs = args.map((x) => (x as Num).run);
    return number(fast ?? (args.length === 1 ? (s) => f(a(s)) : args.length === 2 ? (s) => f(a(s), b(s)) : (s) => f(...runs.map((r) => r(s)))), ...args);
  }
  const lists = args.filter((a) => a.k === "list");
  return listOf(
    (s) => Math.min(...lists.map((l) => l.len(s))),
    (s, i) => f(...args.map((a) => (a.k === "num" ? a.run(s) : a.at(s, i)))),
    ...args,
  );
}

const OPS = {
  "+": (a: number, b: number) => a + b,
  "-": (a: number, b: number) => a - b,
  "*": (a: number, b: number) => a * b,
  "/": (a: number, b: number) => a / b,
};
function fastOp(op: keyof typeof OPS, a: Plain, b: Plain): Run | undefined {
  if (a.k !== "num" || b.k !== "num") return;
  const [f, g] = [a.run, b.run];
  if (op === "+") return (s) => f(s) + g(s);
  if (op === "-") return (s) => f(s) - g(s);
  if (op === "*") return (s) => f(s) * g(s);
  return (s) => f(s) / g(s);
}
const compare: Record<Rel, (a: number, b: number) => number> = {
  "<": (a, b) => +(a < b),
  ">": (a, b) => +(a > b),
  "<=": (a, b) => +(a <= b),
  ">=": (a, b) => +(a >= b),
  "=": (a, b) => +(a === b || Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(a))),
  "!=": (a, b) => +(Math.abs(a - b) > 1e-10 * Math.max(1, Math.abs(a))),
  "~": () => NaN,
};

// Numbers -----------------------------------------------------------------------
const LANCZOS = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905, -0.13857109526572012,
  9.9843695780195716e-6, 1.5056327351493116e-7,
];
function gamma(x: number): number {
  if (x < 0.5) return Math.PI / (Math.sin(Math.PI * x) * gamma(1 - x));
  x -= 1;
  let sum = LANCZOS[0];
  for (let i = 1; i < 9; i++) sum += LANCZOS[i] / (x + i);
  const t = x + 7.5;
  return Math.sqrt(2 * Math.PI) * t ** (x + 0.5) * Math.exp(-t) * sum;
}
export function factorial(n: number) {
  if (n < 0 && Number.isInteger(n)) return NaN;
  if (!Number.isInteger(n) || n > 170) return n > 170 ? Infinity : gamma(n + 1);
  let out = 1;
  for (let i = 2; i <= n; i++) out *= i;
  return out;
}
const gcd = (a: number, b: number): number => {
  [a, b] = [Math.abs(Math.round(a)), Math.abs(Math.round(b))];
  if (!Number.isFinite(a + b)) return NaN;
  while (b) [a, b] = [b, a % b];
  return a;
};
const mod = (a: number, b: number) => a - b * Math.floor(a / b);
function choose(n: number, k: number) {
  [n, k] = [Math.round(n), Math.round(k)];
  if (k < 0 || k > n) return 0;
  let out = 1;
  for (let i = 1; i <= Math.min(k, n - k, 2000); i++) out = (out * (n - Math.min(k, n - k) + i)) / i;
  return Math.round(out) === out || out > 1e15 ? out : Math.round(out);
}
/** x^(p/q) with an odd q is a real number for a negative x too. */
function rational(node: Node): [number, number] | undefined {
  const whole = (n: Node): number | undefined => (n.t === "num" && Number.isInteger(n.v) ? n.v : n.t === "neg" ? minus(whole(n.a)) : undefined);
  const minus = (v?: number) => (v === undefined ? undefined : -v);
  if (node.t === "neg") {
    const of = rational(node.a);
    return of && [-of[0], of[1]];
  }
  if (node.t !== "op" || node.op !== "/") return;
  const [p, q] = [whole(node.a), whole(node.b)];
  if (!p || !q) return;
  const shared = gcd(p, q) * Math.sign(q);
  return [p / shared, q / shared];
}
const oddRoot = (p: number, q: number) => (x: number) => (x < 0 ? (p % 2 ? -1 : 1) * Math.pow(-x, p / q) : Math.pow(x, p / q));
const root = (x: number, n: number) => (x < 0 && Number.isInteger(n) && n % 2 ? -Math.pow(-x, 1 / n) : Math.pow(x, 1 / n));

const RAD = Math.PI / 180;
/** Functions of numbers. The ones on angles are made for radians, or for degrees. */
const numeric = (degrees: boolean): Record<string, (...n: number[]) => number> => {
  const [into, out] = degrees ? [RAD, 1 / RAD] : [1, 1];
  // π isn't quite π in a computer: what is smaller than that error is 0.
  const clean = (y: number, x: number) => (Math.abs(y) < 2.3e-16 * Math.abs(x) ? 0 : y);
  const sin = (x: number) => clean(Math.sin(x * into), x * into);
  const cos = (x: number) => clean(Math.cos(x * into), x * into);
  return {
    sin, cos,
    tan: (x) => sin(x) / cos(x),
    sec: (x) => 1 / cos(x),
    csc: (x) => 1 / sin(x),
    cot: (x) => cos(x) / sin(x),
    arcsin: (x) => Math.asin(x) * out,
    arccos: (x) => Math.acos(x) * out,
    arctan: (y, x) => (x === undefined ? Math.atan(y) : Math.atan2(y, x)) * out,
    arcsec: (x) => Math.acos(1 / x) * out,
    arccsc: (x) => Math.asin(1 / x) * out,
    arccot: (x) => (Math.PI / 2 - Math.atan(x)) * out,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
    sech: (x) => 1 / Math.cosh(x),
    csch: (x) => 1 / Math.sinh(x),
    coth: (x) => 1 / Math.tanh(x),
    arsinh: Math.asinh, arcosh: Math.acosh, artanh: Math.atanh,
    ln: Math.log,
    log: (x, base) => (base === undefined || base === 10 ? Math.log10(x) : base === 2 ? Math.log2(x) : Math.log(x) / Math.log(base)),
    exp: Math.exp, sqrt: Math.sqrt, root, abs: Math.abs, sign: Math.sign, factorial, floor: Math.floor, ceil: Math.ceil,
    round: (x, digits = 0) => {
      const by = 10 ** Math.round(digits);
      return Math.round(x * by) / by;
    },
    mod, nCr: choose,
    nPr: (n, k) => (k < 0 || k > n ? 0 : factorial(Math.round(n)) / factorial(Math.round(n - k))),
    min: Math.min, max: Math.max, gcd,
    lcm: (a, b) => Math.abs(Math.round(a) * Math.round(b)) / gcd(a, b),
  };
};
const NUMERIC = [numeric(false), numeric(true)];

const total = (v: number[]) => v.reduce((sum, x) => sum + x, 0);
const mean = (v: number[]) => total(v) / v.length;
const spread = (v: number[], less: number) => total(v.map((x) => (x - mean(v)) ** 2)) / (v.length - less);
export const quantile = (v: number[], share: number) => {
  const sorted = [...v].sort((a, b) => a - b);
  const at = (sorted.length - 1) * Math.min(1, Math.max(0, share));
  const [low, high] = [sorted[Math.floor(at)], sorted[Math.ceil(at)]];
  return low + (high - low) * (at - Math.floor(at));
};
/** Functions of a whole list. */
const ofList: Record<string, (v: number[]) => number> = {
  total, mean,
  median: (v) => quantile(v, 0.5),
  mad: (v) => mean(v.map((x) => Math.abs(x - mean(v)))),
  stdev: (v) => Math.sqrt(spread(v, 1)),
  stdevp: (v) => Math.sqrt(spread(v, 0)),
  var: (v) => spread(v, 1),
  varp: (v) => spread(v, 0),
  min: (v) => (v.length ? v.reduce((a, b) => Math.min(a, b)) : NaN),
  max: (v) => (v.length ? v.reduce((a, b) => Math.max(a, b)) : NaN),
  gcd: (v) => v.reduce(gcd, 0),
  lcm: (v) => v.reduce((a, b) => NUMERIC[0].lcm(a, b), 1),
};
const listToList: Record<string, (v: number[]) => number[]> = {
  sort: (v) => [...v].sort((a, b) => a - b),
  unique: (v) => [...new Set(v)],
  stats: (v) => [0, 0.25, 0.5, 0.75, 1].map((share) => quantile(v, share)),
};

/** How far two lists go together: their covariance, before it is divided. */
function together(a: number[], b: number[]) {
  const n = Math.min(a.length, b.length);
  const [ma, mb] = [mean(a.slice(0, n)), mean(b.slice(0, n))];
  let sum = 0;
  for (let i = 0; i < n; i++) sum += (a[i] - ma) * (b[i] - mb);
  return sum;
}
const alike = (a: number[], b: number[]) => {
  const n = Math.min(a.length, b.length);
  [a, b] = [a.slice(0, n), b.slice(0, n)];
  return together(a, b) / Math.sqrt(together(a, a) * together(b, b));
};
/** The place of each in order, shared by those that are equal. */
const ranks = (v: number[]) => {
  const sorted = [...v].sort((a, b) => a - b);
  return v.map((x) => (sorted.indexOf(x) + sorted.lastIndexOf(x)) / 2);
};
/** Functions of two lists. */
const ofTwo: Record<string, (a: number[], b: number[]) => number> = {
  corr: alike,
  spearman: (a, b) => {
    const n = Math.min(a.length, b.length);
    return alike(ranks(a.slice(0, n)), ranks(b.slice(0, n)));
  },
  cov: (a, b) => together(a, b) / (Math.min(a.length, b.length) - 1),
  covp: (a, b) => together(a, b) / Math.min(a.length, b.length),
};

// Integrals -----------------------------------------------------------------------
// Gauss and Kronrod's 7 and 15 points: the difference between the two says how
// far off it still is, and the worst part is halved until that is small.
const NODES = [
  0.991455371120812639206854697526329, 0.949107912342758524526189684047851, 0.864864423359769072789712788640926, 0.741531185599394439863864773280788,
  0.586087235467691130294144691693013, 0.405845151377397166906606412076961, 0.207784955007898467600689403773245, 0,
];
const FIFTEEN = [
  0.02293532201052922496373200805897, 0.063092092629978553290700663189204, 0.104790010322250183839876322541518, 0.140653259715525918745189590510238,
  0.16900472663926790282658342659855, 0.190350578064785409913256402421014, 0.204432940075298892414161999234649, 0.209482141084727828012999174891714,
];
const SEVEN = [0.129484966168869693270611432679082, 0.27970539148927666790146777142378, 0.381830050505118944950369775488975, 0.417959183673469387755102040816327];
type Piece = { a: number; b: number; value: number; off: number };
function piece(f: (x: number) => number, a: number, b: number): Piece {
  const [middle, half] = [(a + b) / 2, (b - a) / 2];
  let fifteen = 0;
  let seven = 0;
  spend(15);
  for (let i = 0; i < 8; i++) {
    const y = i === 7 ? f(middle) : f(middle - half * NODES[i]) + f(middle + half * NODES[i]);
    fifteen += y * FIFTEEN[i];
    if (i % 2) seven += y * SEVEN[(i - 1) / 2];
  }
  return { a, b, value: fifteen * half, off: Math.abs(fifteen - seven) * Math.abs(half) };
}
/** NaN when it has no finite value, or none that can be found. */
export function integrate(f: (x: number) => number, a: number, b: number): number {
  if (Number.isNaN(a + b) && !(Math.abs(a) === Infinity && Math.abs(b) === Infinity)) return NaN;
  if (a === b) return 0;
  if (a > b) return -integrate(f, b, a);
  if (a === -Infinity || b === Infinity) {
    // x = t / (1 − t²) brings infinity to 1.
    const g = (t: number) => {
      const y = f(t / (1 - t * t)) * ((1 + t * t) / (1 - t * t) ** 2);
      return Number.isNaN(y) && Math.abs(t) > 0.999 ? 0 : y;
    };
    const back = (x: number) => (Math.abs(x) === Infinity ? Math.sign(x) : x === 0 ? 0 : (Math.sqrt(1 + 4 * x * x) - 1) / (2 * x));
    return integrate(g, back(a), back(b));
  }
  // Two to begin with: a function that is odd about the middle fools one.
  const middle = a + (b - a) * 0.4837;
  const pieces = [piece(f, a, middle), piece(f, middle, b)];
  for (let tries = 0; ; tries++) {
    const value = total(pieces.map((p) => p.value));
    const off = total(pieces.map((p) => p.off));
    if (!Number.isFinite(value)) return NaN;
    if (off <= 1e-10 * Math.max(1e-3, Math.abs(value))) return value;
    if (tries > 120) return off <= 1e-4 * Math.max(1, Math.abs(value)) ? value : NaN;
    let worst = 0;
    for (let i = 1; i < pieces.length; i++) if (pieces[i].off > pieces[worst].off) worst = i;
    const { a: from, b: to } = pieces[worst];
    const half = (from + to) / 2;
    if (half <= from || half >= to) return value;
    pieces.splice(worst, 1, piece(f, from, half), piece(f, half, to));
  }
}
/** The slope of f at x, by steps that get smaller. */
export function slopeAt(f: (x: number) => number, x: number): number {
  spend(4);
  const h = 1e-3 * Math.max(1, Math.abs(x));
  const wide = (f(x + h) - f(x - h)) / (2 * h);
  const narrow = (f(x + h / 2) - f(x - h / 2)) / h;
  return (4 * narrow - wide) / 3;
}

// Trees ----------------------------------------------------------------------------
const CONSTANTS: Record<string, number> = { e: Math.E, pi: Math.PI, tau: 2 * Math.PI };
export const isConstant = (name: string) => Object.hasOwn(CONSTANTS, name);

/** Compiles the rows of one plot. Names have places in its scope. */
export class Compiler {
  /** How many places the scope needs. */
  size = 0;
  private built = 0;
  private readonly made = new Map<string, { slots: number[]; body: Value }>();
  /** Those that use themselves, and the ones that aren't ready to be asked. */
  private readonly again = new Map<string, (...n: number[]) => number>();
  private readonly opening = new Set<string>();
  private readonly fns: Record<string, (...n: number[]) => number>;
  /** What random numbers go by: the row they are in, and which others are asked for. */
  salt = "";
  /** How many random things this row has had so far. */
  private chances = 0;
  /** The places of the things that run in the lists around: each has random numbers of its own. */
  private turns: number[] = [];
  constructor(private readonly names: Names) {
    this.fns = NUMERIC[+names.degrees];
  }
  /** Another place in the scope. */
  place() {
    return this.size++;
  }

  /** What a row's tree is worth, with these names changing while it is drawn. */
  make(node: Node, local: ReadonlyMap<string, Value> = new Map()): Value {
    this.built = 0;
    this.chances = 0;
    return this.priced(this.value(node, local), this.built);
  }
  /** Long ones cost more steps each time they are worked out. */
  private priced(value: Value, size: number): Value {
    const cost = size / 8;
    if (cost < 2 || value.k === "figure" || isStill(value)) return value;
    return this.map(value, (part) =>
      part.k === "num" ? { k: "num", run: (s) => (spend(cost), part.run(s)) } : { k: "list", len: part.len, at: (s, i) => (spend(cost), part.at(s, i)) },
    );
  }
  private value(node: Node, local: ReadonlyMap<string, Value>): Value {
    if (++this.built > LARGEST) throw new Mistake("This is too complicated to work out.");
    const v = (n: Node) => this.value(n, local);
    switch (node.t) {
      case "num":
        return constant(node.v);
      case "name": {
        const found = local.get(node.name) ?? this.names.values.get(node.name);
        if (found) return found;
        if (isConstant(node.name)) return constant(CONSTANTS[node.name]);
        throw new Mistake(`${shownName(node.name)} isn’t defined.`);
      }
      case "neg":
        return this.map(v(node.a), (a) => each((x) => -x, [a], a.k === "num" ? (s) => -a.run(s) : undefined));
      case "op":
        return node.op === "^" ? this.power(node, local) : this.arithmetic(node.op, v(node.a), v(node.b));
      case "fn":
        return this.apply(node.fn, node.args.map(v));
      case "call":
        return this.call(node, local);
      case "point": {
        const c = node.items.map((item) => this.plain(v(item), "A point"));
        return { k: "point", c };
      }
      case "list":
        return this.list(node.items.map((item) => (item.t === "rel" ? this.condition(item, local) : v(item))));
      case "range": {
        const from = this.one(v(node.from), "A list");
        const next = node.next && this.one(v(node.next), "A list");
        const to = this.one(v(node.to), "A list");
        const step: Run = next ? (s) => next.run(s) - from.run(s) : (s) => (to.run(s) < from.run(s) ? -1 : 1);
        const parts = [from, to, ...(next ? [next] : [])];
        return listOf(
          (s) => Math.floor((to.run(s) - from.run(s)) / step(s) + 1 + 1e-9),
          // Without the dust of 0.1 + 0.2.
          (s, i) => Number((from.run(s) + i * step(s)).toPrecision(15)),
          ...parts,
        );
      }
      case "rel":
        return this.condition(node, local);
      case "cases":
        return this.cases(node, local);
      case "sum":
      case "prod":
        return this.repeated(node, local);
      case "int":
        return this.integral(node, local);
      case "diff": {
        let body = node.body;
        for (let i = 0; i < node.times; i++) body = derive(body, node.name, this.names.degrees);
        return v(body);
      }
      case "slope": {
        const at = this.one(v({ t: "name", name: node.name }), "A slope");
        const slot = this.place();
        const inner = new Map(local).set(node.name, running(slot));
        return this.map(this.value(node.body, inner), (body) => {
          const f = (s: Scope, run: Run) =>
            slopeAt((x) => {
              s[slot] = x;
              return run(s);
            }, at.run(s));
          const of = this.steady(node, local) ? [at] : [at, body];
          if (body.k === "num") return number((s) => f(s, body.run), ...of);
          return listOf(
            (s) => ((s[slot] = at.run(s)), body.len(s)),
            (s, i) => f(s, (t) => body.at(t, i)),
            ...of,
          );
        });
      }
      case "at":
        return this.pick(node, local);
      case "part": {
        const of = v(node.of);
        if (of.k !== "point" || !of.c[node.part]) throw new Mistake(`Only a point has .${"xyz"[node.part]}.`);
        return of.c[node.part];
      }
      case "each": {
        const lists = node.over.map((o) => this.asList(v(o.list), "After “for”, there"));
        const slots = lists.map(() => this.place());
        const turn = this.place();
        const inner = new Map(local);
        node.over.forEach((o, i) => inner.set(o.name, running(slots[i])));
        const put = (s: Scope, i: number) => {
          s[turn] = i;
          lists.forEach((list, k) => {
            const n = list.len(s);
            s[slots[k]] = list.at(s, i % n);
            i = Math.floor(i / n);
          });
        };
        this.turns.push(turn);
        const body = this.value(node.body, inner);
        const when = node.when && this.condition(node.when, inner);
        this.turns.pop();
        if (when?.k === "list") throw new Mistake("What must hold after “for” is about one thing at a time.");
        return this.map(body, (body) => {
          if (body.k === "list") throw new Mistake("A list can’t have lists in it.");
          const count = (s: Scope) => lists.reduce((n, list) => n * list.len(s), 1);
          if (when) {
            return listFrom((s) => {
              const n = count(s);
              if (n > LONGEST_LIST) throw tooLong();
              spend(n);
              const out: number[] = [];
              for (let i = 0; i < n; i++) if ((put(s, i), when.run(s))) out.push(body.run(s));
              return out;
            }, ...lists, ...this.outside(node, local));
          }
          return listOf(count, (s, i) => (put(s, i), body.run(s)), ...lists, ...this.outside(node, local));
        });
      }
    }
  }

  /** What a list takes from around it that changes while drawing: with x in it, it isn't still. */
  private outside(node: Node & { t: "each" }, local: ReadonlyMap<string, Value>): Value[] {
    const own = node.over.map((o) => o.name);
    const all = [...names(node.body, own), ...(node.when ? names(node.when, own) : [])].map((name) => this.value({ t: "name", name }, local));
    return [...all.filter((v) => !isStill(v)), ...(this.chancy(node.body) ? this.turns.map(running) : [])];
  }
  /** Whether there are random numbers in a tree, or in the functions it uses. */
  private chancy(node: Node, seen = new Set<string>()): boolean {
    if (node.t === "fn" && (node.fn === "random" || node.fn === "shuffle")) return true;
    if (node.t === "call" && !seen.has(node.name)) {
      seen.add(node.name);
      const body = this.names.functions.get(node.name)?.body;
      if (body && this.chancy(body, seen)) return true;
    }
    return parts(node).some((p) => this.chancy(p, seen));
  }

  /** Each part of a point, or the number itself. */
  private map(value: Value, f: (part: Plain) => Plain): Value {
    if (value.k === "figure") throw new Mistake("A shape can’t be calculated with.");
    return value.k === "point" ? { k: "point", c: value.c.map(f) } : f(value);
  }
  private plain(value: Value, what: string): Plain {
    if (value.k === "num" || value.k === "list") return value;
    throw new Mistake(`${what} can’t have ${value.k === "point" ? "points" : "shapes"} in it here.`);
  }
  one(value: Value, what: string): Num {
    if (value.k === "num") return value;
    throw new Mistake(`${what} needs a number here, not a ${value.k === "figure" ? "shape" : value.k}.`);
  }
  private asList(value: Value, what: string): List {
    if (value.k === "list") return value;
    if (value.k === "num") throw new Mistake(`${what} must be a list, like [1, 2, 3].`);
    throw new Mistake(`${what} must be a list of numbers.`);
  }

  private arithmetic(op: keyof typeof OPS, a: Value, b: Value): Value {
    if (a.k === "figure" || b.k === "figure") throw new Mistake("A shape can’t be calculated with.");
    const both = (x: Plain, y: Plain) => each(OPS[op], [x, y], fastOp(op, x, y));
    if (a.k !== "point" && b.k !== "point") return both(a, b);
    if (op === "*") {
      if (a.k === "point" && b.k === "point") throw new Mistake("Two points can’t be multiplied.");
      return a.k === "point" ? this.map(a, (part) => both(part, b as Plain)) : this.map(b, (part) => both(a as Plain, part));
    }
    if (op === "/" && a.k === "point" && b.k !== "point") return this.map(a, (part) => both(part, b));
    if (a.k !== "point" || b.k !== "point" || op === "/") throw new Mistake(`A point and a number can’t be ${op === "/" ? "divided" : op === "+" ? "added" : "subtracted"} like this.`);
    if (a.c.length !== b.c.length) throw new Mistake("One of the points is in 3D and the other isn’t.");
    return { k: "point", c: a.c.map((part, i) => both(part, b.c[i])) };
  }

  private power({ a, b }: Node & { t: "op" }, local: ReadonlyMap<string, Value>): Value {
    const base = this.value(a, local);
    const to = this.value(b, local);
    if (base.k === "point" || to.k === "point") throw new Mistake("A point can’t have a power.");
    const [x, y] = [this.plain(base, "A power"), this.plain(to, "A power")];
    if (a.t === "name" && a.name === "e" && !local.has("e") && !this.names.values.has("e")) return each(Math.exp, [y]);
    const share = rational(b);
    if (share && share[1] % 2) return each(oddRoot(...share), [x]);
    if (y.v === 2) {
      const run = x.k === "num" ? x.run : undefined;
      return each((n) => n * n, [x], run && ((s) => (run(s) as number) ** 2));
    }
    return each(Math.pow, [x, y]);
  }

  private apply(fn: string, args: Value[]): Value {
    if (fn === "polygon" || fn === "segment" || fn === "vector" || fn === "circle" || fn === "sphere") return this.figure(fn, args);
    if (Object.hasOwn(LAWS, fn)) return { k: "figure", figure: fn, of: LAWS[fn].map((v, i) => (args[i] ? this.one(args[i], fn) : constant(v))) };
    if (fn === "histogram" || fn === "dotplot" || fn === "boxplot") {
      this.asList(this.plain(args[0], fn), `What ${fn} shows`);
      if (args[1]) this.one(args[1], fn);
      return { k: "figure", figure: fn, of: args };
    }
    if (fn === "rgb" || fn === "hsv" || fn === "tone") return { k: "figure", figure: fn, of: args.map((a) => this.plain(a, fn)) };
    if (fn === "random" || fn === "shuffle") return this.random(fn, args);
    if (fn === "pdf" || fn === "cdf" || fn === "inversecdf") return this.chance(fn, args);
    if (fn === "distance") {
      const [a, b] = this.points(args, 2, "distance");
      if (a.c.length !== b.c.length) throw new Mistake("One of the points is in 3D and the other isn’t.");
      return each((...n) => Math.hypot(...a.c.map((_, i) => n[i] - n[i + a.c.length])), [...a.c, ...b.c]);
    }
    if (fn === "midpoint") {
      const [a, b] = this.points(args, 2, "midpoint");
      return this.arithmetic("/", this.arithmetic("+", a, b), constant(2));
    }
    if (fn === "length") {
      const list = args[0].k === "point" ? args[0].c.find((c) => c.k === "list") : args[0];
      if (list?.k !== "list") throw new Mistake("length counts the things in a list.");
      return number(list.len, list);
    }
    const plain = args.map((a) => this.plain(a, fn));
    if (fn === "join") {
      if (plain.reduce((n, a) => n + (a.k === "num" ? 1 : (a.v?.length ?? 0)), 0) > LONGEST_LIST) throw tooLong();
      return listFrom((s) => plain.flatMap((a) => (a.k === "num" ? [a.run(s)] : whole(a, s))), ...plain);
    }
    if (Object.hasOwn(listToList, fn)) {
      const list = this.asList(plain[0], `What ${fn} works on`);
      return listFrom((s) => listToList[fn](whole(list, s)), list);
    }
    if (Object.hasOwn(ofTwo, fn)) {
      const [a, b] = plain.map((p) => this.asList(p, `What ${fn} works on`));
      return number((s) => ofTwo[fn](whole(a, s), whole(b, s)), a, b);
    }
    if (fn === "quantile" || fn === "quartile") {
      const list = this.asList(plain[0], `What ${fn} works on`);
      const share = this.one(plain[1], fn);
      const by = fn === "quartile" ? 4 : 1;
      return number((s) => quantile(whole(list, s), share.run(s) / by), list, share);
    }
    // min(2, x) is a number, and so is min of one list; min([1, 5], 3) is a list.
    if (Object.hasOwn(ofList, fn) && (plain.length === 1 || !Object.hasOwn(this.fns, fn))) {
      const f = ofList[fn];
      return number((s) => f(plain.flatMap((a) => (a.k === "num" ? [a.run(s)] : whole(a, s)))), ...plain);
    }
    const f = this.fns[fn];
    return each(plain.length > 2 && (fn === "gcd" || fn === "lcm") ? (...n) => n.reduce((a, b) => f(a, b)) : f, plain);
  }

  // Chance ---------------------------------------------------------------------------
  /** What a distribution is while drawing: made once when nothing in it changes. */
  law(of: Figure): (s: Scope) => Law {
    const name = of.figure as string;
    const params = of.of as Num[];
    if (!isStill(of)) return (s) => law(name, params.map((p) => p.run(s)));
    const made = law(name, params.map((p) => p.v!));
    return () => made;
  }
  private isLaw = (v?: Value): v is Figure => v?.k === "figure" && Object.hasOwn(LAWS, v.figure);
  private chance(fn: "pdf" | "cdf" | "inversecdf", [of, ...rest]: Value[]): Value {
    if (!this.isLaw(of)) throw new Mistake(`${fn} needs a distribution first: normaldist(0, 1).${fn}(${fn === "inversecdf" ? "0.5" : "1"}).`);
    const at = this.law(of);
    const args = rest.map((a) => this.plain(a, fn));
    const f = (s: Scope, [a, b]: number[]) => {
      spend(fn === "inversecdf" ? 100 : 2);
      const own = at(s);
      return fn === "pdf" ? own.density(a) : fn === "inversecdf" ? own.at(a) : b === undefined ? own.under(a) : Math.max(0, own.under(b) - (own.whole ? own.under(Math.ceil(a) - 1) : own.under(a)));
    };
    if (args.every((a) => a.k === "num")) return number((s) => f(s, args.map((a) => (a as Num).run(s))), of, ...args);
    return listOf((s) => Math.min(...args.flatMap((a) => (a.k === "list" ? [a.len(s)] : []))), (s, i) => f(s, args.map((a) => (a.k === "num" ? a.run(s) : a.at(s, i)))), of, ...args);
  }
  /** random(), random(5), random(L, 5) and random(normaldist(0, 1), 5), each with a seed if wanted, and shuffle(L). */
  private random(fn: "random" | "shuffle", args: Value[]): Value {
    const [first, ...rest] = args;
    const from = this.isLaw(first) || first?.k === "list" ? first : undefined;
    const numbers = (from ? rest : args).map((a) => this.one(a, fn));
    const [count, seed] = fn === "shuffle" ? [undefined, numbers[0]] : numbers;
    const own = `${this.salt} ${this.chances++}`;
    const turns = [...this.turns];
    const of = [...args, ...turns.map(running)];
    let last: [string, (i: number) => number] | undefined;
    const draw = (s: Scope) => {
      const key = (seed ? "seed " + seed.run(s) : own) + turns.map((t) => " " + s[t]).join("");
      return (last?.[0] === key ? last : (last = [key, random(key)]))[1];
    };
    if (fn === "shuffle") {
      const list = this.asList(from ?? this.plain(first, fn), "What shuffle works on");
      return listFrom((s) => {
        const [out, chance] = [[...whole(list, s)], draw(s)];
        for (let i = out.length - 1; i > 0; i--) {
          const k = Math.floor(chance(i) * (i + 1));
          [out[i], out[k]] = [out[k], out[i]];
        }
        return out;
      }, ...of);
    }
    if (first && !from && first.k !== "num") throw new Mistake("random picks from a list or a distribution: random([1...6], 10).");
    const at = from?.k === "figure" ? this.law(from) : undefined;
    const one = (s: Scope, i: number) => {
      const chance = draw(s);
      const share = chance(i);
      if (!from) return share;
      if (at) {
        const own = at(s);
        if (own.drawn) return own.drawn(share, chance(-2 - i));
        spend(60);
        return own.at(share || 1e-12);
      }
      const list = from as List;
      return list.at(s, Math.floor(share * list.len(s)));
    };
    return count ? listOf((s) => Math.round(count.run(s)), one, ...of) : number((s) => one(s, 0), ...of);
  }

  private points(args: Value[], n: number, what: string): Point[] {
    if (args.length !== n || args.some((a) => a.k !== "point")) throw new Mistake(`${what} needs ${n === 1 ? "a point" : n + " points"}.`);
    return args as Point[];
  }
  private figure(figure: Figure["figure"], args: Value[]): Value {
    if (figure === "circle" || figure === "sphere") {
      const [centre, r] = args;
      if (centre?.k !== "point" || centre.c.length !== (figure === "circle" ? 2 : 3) || r?.k !== "num")
        throw new Mistake(figure === "circle" ? "A circle needs a middle and a radius: circle((0, 0), 2)." : "A sphere needs a middle and a radius: sphere((0, 0, 0), 2).");
      return { k: "figure", figure, of: args };
    }
    if (args.some((a) => a.k !== "point")) throw new Mistake(`A ${figure} goes between points: ${figure}((0, 0), (1, 2)).`);
    if (new Set((args as Point[]).map((p) => p.c.length)).size > 1) throw new Mistake("One of the points is in 3D and the others aren’t.");
    if (figure === "vector" && args.length === 1) args = [{ k: "point", c: (args[0] as Point).c.map(() => constant(0)) }, args[0]];
    return { k: "figure", figure, of: args };
  }

  /** The things of a list: numbers, or points, whose parts are then lists. */
  private list(items: Value[]): Value {
    if (items.some((i) => i.k === "figure")) throw new Mistake("Give each shape a row of its own.");
    if (items.some((i) => i.k === "point")) {
      const points = items as Point[];
      if (items.some((i) => i.k !== "point")) throw new Mistake("A list has numbers in it or points, not both.");
      if (new Set(points.map((p) => p.c.length)).size > 1) throw new Mistake("One of the points is in 3D and the others aren’t.");
      return { k: "point", c: points[0].c.map((_, k) => this.list(points.map((p) => p.c[k])) as List) };
    }
    const plain = items as Plain[];
    if (plain.some((i) => i.k === "list")) throw new Mistake("A list can’t have lists in it.");
    const runs = plain.map((i) => (i as Num).run);
    return listOf(() => runs.length, (s, i) => runs[i](s), ...plain);
  }

  /** 1 where it holds, 0 where it doesn't. a < x < b holds if both parts do. */
  condition(node: Node, local: ReadonlyMap<string, Value>): Plain {
    if (node.t !== "rel") throw new Mistake("Write a condition here, like x > 0.");
    if (node.ops.includes("~")) throw new Mistake("“~” finds a best fit, and needs a row of its own.");
    const args = node.args.map((a) => this.plain(this.value(a, local), "A condition"));
    const parts = node.ops.map((o, i) => each(compare[o], [args[i], args[i + 1]]));
    return parts.length === 1 ? parts[0] : each((...all) => +all.every(Boolean), parts);
  }

  private cases(node: Node & { t: "cases" }, local: ReadonlyMap<string, Value>): Value {
    const when = node.cases.map((c) => (c.when ? this.condition(c.when, local) : constant(1)));
    const then = node.cases.map((c) => this.value(c.then, local));
    if (then.some((t) => t.k === "figure")) throw new Mistake("A shape can’t depend on a condition.");
    const pick = (parts: Plain[]): Plain => {
      if ([...when, ...parts].some((p) => p.k === "list")) {
        const lists = [...when, ...parts];
        return each((...n) => {
          const i = n.findIndex((w, k) => k < when.length && w);
          return i < 0 ? NaN : n[when.length + i];
        }, lists);
      }
      const [ws, ps] = [when.map((w) => (w as Num).run), parts.map((p) => (p as Num).run)];
      return number((s) => {
        for (let i = 0; i < ws.length; i++) if (ws[i](s)) return ps[i](s);
        return NaN;
      }, ...when, ...parts);
    };
    const points = then.filter((t) => t.k === "point");
    if (!points.length) return pick(then as Plain[]);
    if (points.length < then.length || new Set(points.map((p) => p.c.length)).size > 1) throw new Mistake("Either every case is a point or none is.");
    return { k: "point", c: points[0].c.map((_, k) => pick(points.map((p) => p.c[k]))) };
  }

  private repeated(node: Repeated, local: ReadonlyMap<string, Value>): Value {
    const what = node.t === "sum" ? "A sum" : "A product";
    const from = this.one(this.value(node.from, local), what);
    const to = this.one(this.value(node.to, local), what);
    if (from.v === -Infinity || to.v === Infinity) throw new Mistake(`${what} needs an end: write a number above it.`);
    const slot = this.place();
    this.turns.push(slot);
    const inner = this.value(node.body, new Map(local).set(node.name, running(slot)));
    this.turns.pop();
    const of = this.steady(node, local) ? [from, to] : [from, to, inner];
    const add = node.t === "sum";
    const over = (s: Scope, run: Run) => {
      const [a, b] = [from.run(s), to.run(s)];
      if (Number.isNaN(a + b)) return NaN;
      if (b - a > 1e7) throw new TooMuch();
      let out = add ? 0 : 1;
      spend(Math.max(0, b - a) + 1);
      for (let n = a; n <= b + 1e-9; n++) {
        s[slot] = n;
        out = add ? out + run(s) : out * run(s);
      }
      return out;
    };
    return this.map(inner, (body) =>
      body.k === "num"
        ? number((s) => over(s, body.run), ...of)
        : listOf((s) => ((s[slot] = from.run(s)), body.len(s)), (s, i) => over(s, (t) => body.at(t, i)), ...of),
    );
  }
  /** Whether nothing in what is repeated changes while drawing, except the name it is repeated for. */
  private steady(node: Node & { body: Node; name: string }, local: ReadonlyMap<string, Value>): boolean {
    return !(this.turns.length && this.chancy(node.body)) && [...names(node.body, [node.name])].every((name) => isStill(this.value({ t: "name", name }, local)));
  }

  private integral(node: Repeated, local: ReadonlyMap<string, Value>): Value {
    const from = this.one(this.value(node.from, local), "An integral");
    const to = this.one(this.value(node.to, local), "An integral");
    const slot = this.place();
    const body = this.value(node.body, new Map(local).set(node.name, running(slot)));
    const of = this.steady(node, local) ? [from, to] : [from, to, body];
    const over = (s: Scope, run: Run) =>
      integrate(
        (x) => {
          s[slot] = x;
          return run(s);
        },
        from.run(s),
        to.run(s),
      );
    return this.map(body, (part) =>
      part.k === "num"
        ? number((s) => over(s, part.run), ...of)
        : listOf((s) => ((s[slot] = from.run(s)), part.len(s)), (s, i) => over(s, (t) => part.at(t, i)), ...of),
    );
  }

  /** L[2], L[2...4] and L[L > 2]. */
  private pick(node: Node & { t: "at" }, local: ReadonlyMap<string, Value>): Value {
    const from = this.value(node.list, local);
    const index = node.index.t === "rel" ? undefined : this.plain(this.value(node.index, local), "A place in a list");
    const when = node.index.t === "rel" ? this.condition(node.index, local) : undefined;
    return this.map(from, (list) => {
      if (list.k !== "list") throw new Mistake("Square brackets after a name pick from a list, and this isn’t one.");
      if (when) {
        return listFrom((s) => whole(list, s).filter((_, i) => (when.k === "num" ? when.run(s) : when.at(s, i))), list, when);
      }
      const at = (s: Scope, i: number) => (i >= 1 && i <= list.len(s) ? list.at(s, Math.round(i) - 1) : NaN);
      return index!.k === "num" ? number((s) => at(s, (index as Num).run(s)), list, index!) : listOf((index as List).len, (s, i) => at(s, (index as List).at(s, i)), list, index!);
    });
  }

  /** A function that uses itself: f(n) = n f(n − 1). What it was once is kept, and it has a scope of its own. */
  private itself(name: string, { params, body, starts }: Made) {
    const known = this.again.get(name);
    if (known) return known;
    const scope: Scope = [];
    const key = (at: number[]) => at.map((v) => Number(v.toPrecision(12))).join();
    const kept = new Map(starts!.map((s) => [key(s.at), s.to.run([])]));
    const lowest = params.length === 1 ? Math.min(...starts!.map((s) => s.at[0])) : Infinity;
    let deep = 0;
    let run: Run = () => NaN;
    let [first, last] = [0, 0];
    const work = (at: number[]): number => {
      const own = key(at);
      const before = kept.get(own);
      if (before !== undefined) return before;
      if (deep >= DEEPEST || at.some(Number.isNaN)) return NaN;
      spend(4 + last - first);
      // What it was working on goes on after this.
      const outer = scope.slice(first, last);
      params.forEach((_, i) => (scope[first + i] = at[i]));
      deep++;
      let v: number;
      try {
        v = run(scope);
      } finally {
        deep--;
        outer.forEach((o, i) => (scope[first + i] = o));
      }
      if (kept.size < 50_000) kept.set(own, v);
      return v;
    };
    const f = (...at: number[]) => {
      // From below, so that it never goes in deep.
      if (!deep && Number.isInteger(at[0] - lowest)) for (let n = lowest + 1; n < at[0] && n - lowest < 20_000; n++) work([n]);
      return work(at);
    };
    this.again.set(name, f);
    this.opening.add(name);
    first = this.size;
    const slots = params.map(() => this.place());
    const value = this.priced(this.one(this.value(body, new Map(params.map((p, i) => [p, running(slots[i])]))), shownName(name)), 1) as Num;
    last = this.size;
    run = value.run;
    this.opening.delete(name);
    return f;
  }

  private call(node: Node & { t: "call" }, local: ReadonlyMap<string, Value>): Value {
    const made = this.names.functions.get(node.name);
    if (!made) throw new Mistake(`${shownName(node.name)} isn’t defined. Give it a row: ${shownName(node.name)}(x) = …`);
    const { params } = made;
    if (node.args.length !== params.length)
      throw new Mistake(`${shownName(node.name)} works on ${params.length === 1 ? "one thing" : params.length + " things"}: ${shownName(node.name)}(${params.map(shownName).join(", ")}).`);
    const args = node.args.map((a) => this.value(a, local));
    if (made.starts) {
      if (node.d.some(Boolean)) throw new Mistake("A function that uses itself has no derivative here.");
      const f = this.itself(node.name, made);
      const plain = args.map((a) => this.plain(a, shownName(node.name)));
      if (!this.opening.has(node.name)) return each(f, plain);
      return { k: "num", run: (s) => f(...plain.map((a) => this.one(a, shownName(node.name)).run(s))) };
    }
    let body = made.body;
    node.d.forEach((times, i) => {
      for (let k = 0; k < times; k++) body = derive(body, params[i], this.names.degrees);
    });
    if (args.some((a) => a.k !== "num")) {
      // A function of a list or a point: written out with those in it.
      return this.value(body, new Map(params.map((p, i) => [p, args[i]])));
    }
    // Once for all calls: nothing calls itself, so the places are free again.
    // But random numbers are others each time.
    const chancy = this.chancy(body);
    const key = node.name + "′" + node.d.join("′") + (chancy ? ` ${this.salt} ${this.chances++} ${this.turns}` : "");
    let ready = this.made.get(key);
    if (!ready) {
      const slots = params.map(() => this.place());
      const before = this.built;
      const value = this.value(body, new Map(params.map((p, i) => [p, running(slots[i])])));
      ready = { slots, body: this.priced(value, this.built - before) };
      this.made.set(key, ready);
    }
    const { slots } = ready;
    const runs = (args as Num[]).map((a) => a.run);
    const [first, only] = [runs[0], slots[0]];
    const put =
      runs.length === 1
        ? (s: Scope) => {
            s[only] = first(s);
          }
        : (s: Scope) => {
            const values = runs.map((r) => r(s));
            slots.forEach((slot, i) => (s[slot] = values[i]));
          };
    return this.map(ready.body, (part) => {
      const fold = isStill(part) ? [] : chancy ? [...args, ...this.turns.map(running)] : args;
      return part.k === "num"
        ? number((s) => (put(s), part.run(s)), ...fold)
        : listOf((s) => (put(s), part.len(s)), (s, i) => (put(s), part.at(s, i)), ...fold);
    });
  }
}
