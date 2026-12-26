// The language of a diagram's expressions (cloud/DIAGRAMS.md): numbers, names
// the diagram declares, operators and the functions listed here. An expression
// is parsed to a tree and then to closures over an array of numbers. Nothing in
// it can reach a JavaScript object, so there is nothing to escape to.

/** What is wrong with an expression, for whoever wrote it. */
export class Mistake extends Error {}

export type Tree =
  | { kind: "number"; value: number }
  | { kind: "name"; name: string }
  /** A point's x or y. */
  | { kind: "part"; name: string; part: "x" | "y" }
  | { kind: "call"; name: string; args: Tree[] }
  | { kind: "binary"; op: string; left: Tree; right: Tree }
  | { kind: "unary"; op: "-" | "not"; of: Tree };

export const MAX_LENGTH = 300;
const MAX_DEPTH = 40;
/** Work one evaluation may take, in steps. A sum counts each of its terms. */
export const MAX_COST = 60_000;
const MAX_TERMS = 1000;
const AREA_STEPS = 200;

const CONSTANTS = new Map([["pi", Math.PI], ["tau", 2 * Math.PI], ["deg", Math.PI / 180], ["e", Math.E]]);
const choose = (n: number, k: number) => {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || n > 1000) return NaN;
  if (k < 0 || k > n) return 0;
  let out = 1;
  for (let i = 1; i <= Math.min(k, n - k); i++) out = (out * (n - i + 1)) / i;
  return Math.round(out) < 1e15 ? Math.round(out) : out;
};
type Known = { args: [number, number]; run: (...values: number[]) => number };
const plain = (run: (...values: number[]) => number, min = 1, max = min): Known => ({ args: [min, max], run });
const FUNCTIONS = new Map<string, Known>(
  Object.entries({
    sin: plain(Math.sin), cos: plain(Math.cos), tan: plain(Math.tan),
    asin: plain(Math.asin), acos: plain(Math.acos), atan: plain(Math.atan), atan2: plain(Math.atan2, 2),
    sinh: plain(Math.sinh), cosh: plain(Math.cosh), tanh: plain(Math.tanh),
    exp: plain(Math.exp), ln: plain(Math.log), log: plain(Math.log10), log2: plain(Math.log2),
    sqrt: plain(Math.sqrt), cbrt: plain(Math.cbrt), abs: plain(Math.abs), sign: plain(Math.sign),
    floor: plain(Math.floor), ceil: plain(Math.ceil), round: plain(Math.round),
    mod: plain((a, b) => a - b * Math.floor(a / b), 2),
    min: plain(Math.min, 2, 8), max: plain(Math.max, 2, 8),
    clamp: plain((v, low, high) => Math.min(high, Math.max(low, v)), 3),
    hypot: plain(Math.hypot, 2, 3),
    choose: plain(choose, 2),
  }),
);
/** Functions whose arguments aren't all plain numbers. */
const FORMS: Record<string, string> = {
  if: "if(condition, then, else)",
  sum: "sum(i, first, last, term)",
  slope: "slope(f, at)",
  area: "area(f, from, to)",
  dist: "dist(A, B)",
  angle: "angle(A, V, B)",
};
const isForm = (name: string) => Object.hasOwn(FORMS, name);
export const FUNCTION_NAMES = [...FUNCTIONS.keys(), ...Object.keys(FORMS)];
const NAME = /^[A-Za-z][A-Za-z0-9_]{0,19}$/;
/** Whether something in a diagram may be called this. */
export const isName = (name: unknown): name is string => typeof name === "string" && NAME.test(name);
export const isTaken = (name: string) => CONSTANTS.has(name) || FUNCTIONS.has(name) || isForm(name) || ["and", "or", "not"].includes(name);

// --- reading -------------------------------------------------------------
type Token = { type: "number" | "name" | "op" | "end"; text: string; value?: number };
const SPELLINGS: [RegExp, string][] = [
  [/[×·⋅∙]/g, "*"], [/÷/g, "/"], [/[−–]/g, "-"], [/²/g, "^2"], [/³/g, "^3"], [/π/g, " pi "],
  [/≤/g, "<="], [/≥/g, ">="], [/≠/g, "!="], [/√\s*(?=\()/g, " sqrt"], [/\*\*/g, "^"],
];
const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z][A-Za-z0-9_]*)|(<=|>=|==|!=|&&|\|\||[-+*/^(),.<>=!?:]))/y;

function tokens(source: string): Token[] {
  let text = source;
  for (const [from, to] of SPELLINGS) text = text.replace(from, to);
  const out: Token[] = [];
  TOKEN.lastIndex = 0;
  while (text.slice(TOKEN.lastIndex).trim()) {
    const at = TOKEN.lastIndex;
    const m = TOKEN.exec(text);
    if (!m) throw new Mistake(`“${text.slice(at).trim()[0]}” can’t be used here.`);
    if (m[1]) out.push({ type: "number", text: m[1], value: Number(m[1]) });
    else if (m[2]) out.push({ type: "name", text: m[2] });
    else out.push({ type: "op", text: m[3] });
  }
  return [...out, { type: "end", text: "the end" }];
}

/** Reads an expression. What its names stand for is checked by `compile`. */
export function parse(source: string): Tree {
  if (!source.trim()) throw new Mistake("It is empty.");
  if (source.length > MAX_LENGTH) throw new Mistake(`It is longer than ${MAX_LENGTH} characters.`);
  const list = tokens(source);
  let at = 0;
  let depth = 0;
  const is = (...ops: string[]) => list[at].type !== "number" && list[at].type !== "end" && ops.includes(list[at].text);
  const take = (...ops: string[]) => (is(...ops) ? list[at++].text : undefined);
  const need = (op: string) => {
    if (!take(op)) throw new Mistake(list[at].type === "end" ? `A “${op}” is missing at the end.` : `Expected “${op}” before “${list[at].text}”.`);
  };
  const deeper = <T>(read: () => T): T => {
    if (++depth > MAX_DEPTH) throw new Mistake("It is nested too deeply.");
    const out = read();
    depth--;
    return out;
  };
  const chain = (next: () => Tree, ops: Record<string, string>) => () => {
    let left = next();
    for (let op; (op = take(...Object.keys(ops))); ) left = { kind: "binary", op: ops[op], left, right: next() };
    return left;
  };
  const atom = (): Tree => {
    const token = list[at];
    if (token.type === "number") return at++, { kind: "number", value: token.value! };
    if (take("(")) {
      const inner = deeper(either);
      need(")");
      return inner;
    }
    if (token.type !== "name" || is("and", "or", "not"))
      throw new Mistake(token.type === "end" ? "Something is missing at the end." : `“${token.text}” is in the wrong place.`);
    at++;
    const { text: name } = token;
    if (take(".")) {
      const part = take("x", "y");
      if (!part) throw new Mistake(`After “${name}.” only x or y can follow.`);
      return { kind: "part", name, part: part as "x" | "y" };
    }
    if (is("^") && (FUNCTIONS.has(name) || isForm(name))) throw new Mistake(`Write ${name}(x)^2, not ${name}^2(x).`);
    if (!take("(")) return { kind: "name", name };
    const args: Tree[] = [];
    do args.push(deeper(either));
    while (take(","));
    need(")");
    return { kind: "call", name, args };
  };
  const power = (): Tree => {
    const base = atom();
    return take("^") ? { kind: "binary", op: "^", left: base, right: deeper(signed) } : base;
  };
  // 2x, 2(x + 1) and (x + 1)(x − 1) multiply.
  const implied = (): Tree => {
    let left = power();
    for (;;) {
      const before = list[at - 1];
      const next = list[at];
      const starts = (next.type === "name" && !is("and", "or", "not")) || (next.type === "op" && next.text === "(");
      if (!starts || !(before.type === "number" || before.text === ")")) return left;
      left = { kind: "binary", op: "*", left, right: power() };
    }
  };
  const signed = (): Tree => {
    if (take("+")) return deeper(signed);
    return take("-") ? { kind: "unary", op: "-", of: deeper(signed) } : implied();
  };
  const product = chain(signed, { "*": "*", "/": "/" });
  const total = chain(product, { "+": "+", "-": "-" });
  const compared = chain(total, { "<": "<", "<=": "<=", ">": ">", ">=": ">=", "==": "==", "=": "==", "!=": "!=" });
  const negated = (): Tree => (take("not", "!") ? { kind: "unary", op: "not", of: deeper(negated) } : compared());
  const both = chain(negated, { and: "and", "&&": "and" });
  const either = chain(both, { or: "or", "||": "or" });
  const tree = either();
  const left = list[at];
  if (left.type !== "end") {
    if (left.text === "?") throw new Mistake("Write a choice as if(condition, then, else).");
    throw new Mistake(left.text === ")" ? "There is a “)” too many." : `Something is missing before “${left.text}”, such as “*”.`);
  }
  return tree;
}

/** The names an expression uses that it doesn't bind itself. */
export function namesIn(tree: Tree, bound: readonly string[] = [], out = new Set<string>()): Set<string> {
  const visit = (t: Tree, b = bound) => void namesIn(t, b, out);
  if (tree.kind === "name" || tree.kind === "part") {
    if (!bound.includes(tree.name) && !CONSTANTS.has(tree.name)) out.add(tree.name);
  } else if (tree.kind === "call") {
    if (!FUNCTIONS.has(tree.name) && !isForm(tree.name)) out.add(tree.name);
    const [first, ...rest] = tree.args;
    if (tree.name === "sum" && first?.kind === "name") {
      rest.slice(0, 2).forEach((t) => visit(t));
      rest.slice(2).forEach((t) => visit(t, [...bound, first.name]));
    } else tree.args.forEach((t) => visit(t));
  } else if (tree.kind === "binary") {
    visit(tree.left);
    visit(tree.right);
  } else if (tree.kind === "unary") visit(tree.of);
  return out;
}

// --- running -------------------------------------------------------------
/** The numbers of a diagram: each declared name has a place here. */
export type Memory = number[];
export type Compiled = { run: (memory: Memory) => number; cost: number };
export type Entry =
  | { kind: "number"; slot: number }
  | { kind: "point"; slot: number }
  | { kind: "function"; slot: number; body: Compiled };
export type Scope = { get(name: string): Entry | undefined; /** A new place in memory. */ slot(): number };
/** The same names, with one more that stands for a number. */
export const withLocal = (scope: Scope, name: string, slot: number): Scope => ({ ...scope, slot: () => scope.slot(), get: (n) => (n === name ? { kind: "number", slot } : scope.get(n)) });

const NEAR = 1e-9;
const near = (a: number, b: number) => Math.abs(a - b) <= NEAR * Math.max(1, Math.abs(a), Math.abs(b));
const OPERATORS: Record<string, (a: number, b: number) => number> = {
  "+": (a, b) => a + b,
  "-": (a, b) => a - b,
  "*": (a, b) => a * b,
  "/": (a, b) => a / b,
  "^": (a, b) => a ** b,
  "<": (a, b) => +(a < b && !near(a, b)),
  "<=": (a, b) => +(a < b || near(a, b)),
  ">": (a, b) => +(a > b && !near(a, b)),
  ">=": (a, b) => +(a > b || near(a, b)),
  "==": (a, b) => +near(a, b),
  "!=": (a, b) => +!near(a, b),
};
const call = (f: Extract<Entry, { kind: "function" }>, memory: Memory, x: number) => {
  memory[f.slot] = x;
  return f.body.run(memory);
};

export function compile(tree: Tree, scope: Scope): Compiled {
  const out = build(tree, scope);
  if (out.cost > MAX_COST) throw new Mistake("It takes too much work to calculate. Use fewer terms or nested functions.");
  return out;
}
function build(tree: Tree, scope: Scope): Compiled {
  if (tree.kind === "number") return { run: () => tree.value, cost: 1 };
  if (tree.kind === "unary") {
    const { run, cost } = build(tree.of, scope);
    return { run: tree.op === "-" ? (m) => -run(m) : (m) => +!run(m), cost: cost + 1 };
  }
  if (tree.kind === "binary") {
    const [a, b] = [build(tree.left, scope), build(tree.right, scope)];
    const cost = a.cost + b.cost + 1;
    if (tree.op === "and") return { run: (m) => (a.run(m) && b.run(m) ? 1 : 0), cost };
    if (tree.op === "or") return { run: (m) => (a.run(m) || b.run(m) ? 1 : 0), cost };
    const apply = OPERATORS[tree.op];
    return { run: (m) => apply(a.run(m), b.run(m)), cost };
  }
  if (tree.kind === "name") {
    const found = scope.get(tree.name);
    if (found?.kind === "number") return { run: (m) => m[found.slot], cost: 1 };
    if (found?.kind === "point") throw new Mistake(`${tree.name} is a point: use ${tree.name}.x or ${tree.name}.y.`);
    if (found || FUNCTIONS.has(tree.name) || isForm(tree.name)) throw new Mistake(`${tree.name} is a function: write ${FORMS[tree.name] ?? tree.name + "(…)"}.`);
    const constant = CONSTANTS.get(tree.name);
    if (constant !== undefined) return { run: () => constant, cost: 1 };
    throw new Mistake(`There is nothing called ${tree.name}.`);
  }
  if (tree.kind === "part") {
    const slot = point(tree.name, scope) + (tree.part === "y" ? 1 : 0);
    return { run: (m) => m[slot], cost: 1 };
  }
  return isForm(tree.name) ? form(tree, scope) : ordinary(tree, scope);
}
function point(name: string, scope: Scope) {
  const found = scope.get(name);
  if (found?.kind !== "point") throw new Mistake(found ? `${name} isn’t a point.` : `There is no point called ${name}.`);
  return found.slot;
}
type Call = Extract<Tree, { kind: "call" }>;
function ordinary({ name, args }: Call, scope: Scope): Compiled {
  const own = scope.get(name);
  const known = own ? undefined : FUNCTIONS.get(name);
  if (!known && own?.kind !== "function")
    throw new Mistake(own ? `${name} is a number, not a function. To multiply, write ${name}*(…).` : `There is no function called ${name}.`);
  const [min, max] = known?.args ?? [1, 1];
  if (args.length < min || args.length > max) throw new Mistake(`${name} takes ${min === max ? min : min + " to " + max} value${max > 1 ? "s" : ""}, not ${args.length}.`);
  const parts = args.map((a) => build(a, scope));
  const cost = parts.reduce((n, p) => n + p.cost, 2);
  if (own?.kind === "function") return { run: (m) => call(own, m, parts[0].run(m)), cost: cost + own.body.cost };
  const { run } = known!;
  if (parts.length === 1) return { run: (m) => run(parts[0].run(m)), cost };
  return { run: (m) => run(...parts.map((p) => p.run(m))), cost };
}
function form({ name, args }: Call, scope: Scope): Compiled {
  const usage = new Mistake(`Write ${FORMS[name]}.`);
  if (args.length !== FORMS[name].split(",").length) throw usage;
  const names = args.map((a) => (a.kind === "name" ? a.name : ""));
  if (name === "dist" || name === "angle") {
    if (names.includes("")) throw usage;
    const [a, b, c] = names.map((n) => point(n, scope));
    if (name === "dist") return { run: (m) => Math.hypot(m[a] - m[b], m[a + 1] - m[b + 1]), cost: 6 };
    return {
      run: (m) => {
        const turn = Math.abs(Math.atan2(m[a + 1] - m[b + 1], m[a] - m[b]) - Math.atan2(m[c + 1] - m[b + 1], m[c] - m[b]));
        return Math.min(turn, 2 * Math.PI - turn);
      },
      cost: 12,
    };
  }
  if (name === "sum") {
    if (!names[0]) throw usage;
    if (scope.get(names[0])) throw new Mistake(`${names[0]} already means something else. Count with another letter in sum.`);
    const slot = scope.slot();
    const [first, last] = [build(args[1], scope), build(args[2], scope)];
    const term = build(args[3], withLocal(scope, names[0], slot));
    // How many terms there are is only known when it runs, so the worst counts
    // unless both ends are written out.
    const span = args[1].kind === "number" && args[2].kind === "number" ? Math.min(MAX_TERMS, args[2].value - args[1].value + 1) : 100;
    return {
      run: (m) => {
        const [from, to] = [Math.ceil(first.run(m)), Math.floor(last.run(m))];
        if (!(to - from < Math.max(span, 1) * 2)) return NaN;
        let total = 0;
        for (let i = from; i <= to; i++) {
          m[slot] = i;
          total += term.run(m);
        }
        return total;
      },
      cost: first.cost + last.cost + Math.max(1, span) * (term.cost + 2),
    };
  }
  if (name === "if") {
    const [test, yes, no] = args.map((a) => build(a, scope));
    return { run: (m) => (test.run(m) ? yes.run(m) : no.run(m)), cost: test.cost + yes.cost + no.cost };
  }
  const f = scope.get(names[0]);
  if (f?.kind !== "function") throw new Mistake(`${name} needs one of the diagram’s own functions first, as in ${FORMS[name]}.`);
  const [from, to] = args.slice(1).map((a) => build(a, scope));
  if (name === "slope")
    return {
      run: (m) => {
        const x = from.run(m);
        const h = 1e-5 * Math.max(1, Math.abs(x));
        return tidy((call(f, m, x + h) - call(f, m, x - h)) / (2 * h));
      },
      cost: from.cost + 2 * f.body.cost + 6,
    };
  return {
    run: (m) => {
      const [a, b] = [from.run(m), to.run(m)];
      const h = (b - a) / AREA_STEPS;
      // Simpson's rule.
      let total = call(f, m, a) + call(f, m, b);
      for (let i = 1; i < AREA_STEPS; i++) total += (i % 2 ? 4 : 2) * call(f, m, a + i * h);
      return h ? tidy((total * h) / 3) : 0;
    },
    cost: from.cost + to.cost + AREA_STEPS * (f.body.cost + 2),
  };
}
/** Without the last digits, which the method gets wrong: 2, not 1.9999999998. */
const tidy = (v: number) => (Number.isFinite(v) ? Number(v.toPrecision(8)) + 0 : v);
