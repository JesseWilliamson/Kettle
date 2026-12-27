// Derivatives by the rules of calculus, so that f′ and f″ are as exact as f.
// Where there is no rule, compile.ts works the slope out by steps.
import type { Node } from "./read";

/** A tree that has grown larger than this is worked out by steps instead. */
const LARGEST = 3000;

const num = (v: number): Node => ({ t: "num", v });
const is = (node: Node, v: number) => node.t === "num" && node.v === v;
const fn = (name: string, ...args: Node[]): Node => ({ t: "fn", fn: name, args });

function add(a: Node, b: Node): Node {
  if (is(a, 0)) return b;
  if (is(b, 0)) return a;
  if (a.t === "num" && b.t === "num") return num(a.v + b.v);
  return b.t === "neg" ? sub(a, b.a) : { t: "op", op: "+", a, b };
}
function sub(a: Node, b: Node): Node {
  if (is(b, 0)) return a;
  if (is(a, 0)) return neg(b);
  if (a.t === "num" && b.t === "num") return num(a.v - b.v);
  return { t: "op", op: "-", a, b };
}
function neg(a: Node): Node {
  if (a.t === "num") return num(a.v ? -a.v : 0);
  return a.t === "neg" ? a.a : { t: "neg", a };
}
function mul(a: Node, b: Node): Node {
  if (is(a, 0) || is(b, 0)) return num(0);
  if (is(a, 1)) return b;
  if (is(b, 1)) return a;
  if (a.t === "num" && b.t === "num") return num(a.v * b.v);
  if (a.t === "neg") return neg(mul(a.a, b));
  if (b.t === "neg") return neg(mul(a, b.a));
  return { t: "op", op: "*", a, b };
}
function div(a: Node, b: Node): Node {
  if (is(a, 0)) return num(0);
  if (is(b, 1)) return a;
  return { t: "op", op: "/", a, b };
}
function pow(a: Node, b: Node): Node {
  if (is(b, 1)) return a;
  if (is(b, 0)) return num(1);
  return { t: "op", op: "^", a, b };
}
const square = (a: Node) => pow(a, num(2));

/** Of each function of one thing, the derivative at u. */
const RULES: Record<string, (u: Node) => Node> = {
  sin: (u) => fn("cos", u),
  cos: (u) => neg(fn("sin", u)),
  tan: (u) => square(fn("sec", u)),
  sec: (u) => mul(fn("sec", u), fn("tan", u)),
  csc: (u) => neg(mul(fn("csc", u), fn("cot", u))),
  cot: (u) => neg(square(fn("csc", u))),
  arcsin: (u) => div(num(1), fn("sqrt", sub(num(1), square(u)))),
  arccos: (u) => neg(div(num(1), fn("sqrt", sub(num(1), square(u))))),
  arctan: (u) => div(num(1), add(num(1), square(u))),
  arcsec: (u) => div(num(1), mul(fn("abs", u), fn("sqrt", sub(square(u), num(1))))),
  arccsc: (u) => neg(div(num(1), mul(fn("abs", u), fn("sqrt", sub(square(u), num(1)))))),
  arccot: (u) => neg(div(num(1), add(num(1), square(u)))),
  sinh: (u) => fn("cosh", u),
  cosh: (u) => fn("sinh", u),
  tanh: (u) => square(fn("sech", u)),
  sech: (u) => neg(mul(fn("sech", u), fn("tanh", u))),
  csch: (u) => neg(mul(fn("csch", u), fn("coth", u))),
  coth: (u) => neg(square(fn("csch", u))),
  arsinh: (u) => div(num(1), fn("sqrt", add(square(u), num(1)))),
  arcosh: (u) => div(num(1), fn("sqrt", sub(square(u), num(1)))),
  artanh: (u) => div(num(1), sub(num(1), square(u))),
  ln: (u) => div(num(1), u),
  exp: (u) => fn("exp", u),
  sqrt: (u) => div(num(1), mul(num(2), fn("sqrt", u))),
  // Nothing where it turns.
  abs: (u) => div(u, fn("abs", u)),
  sign: () => num(0),
  floor: () => num(0),
  ceil: () => num(0),
};
const ANGLES = /^(sin|cos|tan|sec|csc|cot)$/;
const INVERSES = /^arc/;

function size(node: Node): number {
  let count = 0;
  const visit = (n: Node) => {
    if (++count <= LARGEST) parts(n).forEach(visit);
  };
  visit(node);
  return count;
}

/** The trees right inside one. */
export function parts(node: Node): Node[] {
  switch (node.t) {
    case "num":
    case "name":
      return [];
    case "neg":
      return [node.a];
    case "op":
      return [node.a, node.b];
    case "fn":
    case "call":
    case "rel":
      return node.args;
    case "point":
    case "list":
      return node.items;
    case "range":
      return [node.from, ...(node.next ? [node.next] : []), node.to];
    case "cases":
      return node.cases.flatMap((c) => (c.when ? [c.when, c.then] : [c.then]));
    case "sum":
    case "prod":
    case "int":
      return [node.from, node.to, node.body];
    case "diff":
    case "slope":
      return [node.body];
    case "at":
      return [node.list, node.index];
    case "part":
      return [node.of];
    case "each":
      return [node.body, ...node.over.map((o) => o.list), ...(node.when ? [node.when] : [])];
  }
}

/** The names in a tree that nothing inside it gives a value. */
export function names(node: Node, bound: readonly string[] = [], into = new Set<string>()): Set<string> {
  if (node.t === "name") {
    if (!bound.includes(node.name)) into.add(node.name);
  } else if (node.t === "sum" || node.t === "prod" || node.t === "int") {
    names(node.from, bound, into);
    names(node.to, bound, into);
    names(node.body, [...bound, node.name], into);
  } else if (node.t === "each") {
    for (const o of node.over) names(o.list, bound, into);
    for (const inner of [node.body, ...(node.when ? [node.when] : [])]) names(inner, [...bound, ...node.over.map((o) => o.name)], into);
  } else {
    // d/dx x² depends on x.
    if ((node.t === "diff" || node.t === "slope") && !bound.includes(node.name)) into.add(node.name);
    for (const part of parts(node)) names(part, bound, into);
  }
  return into;
}

/** The person's own functions a tree uses. */
export function calls(node: Node, into = new Set<string>()): Set<string> {
  if (node.t === "call") into.add(node.name);
  for (const part of parts(node)) calls(part, into);
  return into;
}

/** Whether a name has any say in what a tree is worth. */
const depends = (node: Node, name: string) => names(node).has(name);

export function derive(node: Node, by: string, degrees = false): Node {
  const d = (n: Node) => derive(n, by, degrees);
  if (!depends(node, by)) return zero(node);
  const slope: Node = { t: "slope", name: by, body: node };
  const made = rule();
  return size(made) > LARGEST ? slope : made;

  function rule(): Node {
    switch (node.t) {
      case "name":
        return num(1);
      case "neg":
        return neg(d(node.a));
      case "op": {
        const { a, b } = node;
        if (node.op === "+") return add(d(a), d(b));
        if (node.op === "-") return sub(d(a), d(b));
        if (node.op === "*") return add(mul(d(a), b), mul(a, d(b)));
        if (node.op === "/") return depends(b, by) ? div(sub(mul(d(a), b), mul(a, d(b))), square(b)) : div(d(a), b);
        if (!depends(b, by)) return mul(mul(b, pow(a, b.t === "op" && b.op === "/" ? less(b) : sub(b, num(1)))), d(a));
        const log = a.t === "name" && a.name === "e" ? num(1) : fn("ln", a);
        if (!depends(a, by)) return mul(mul(node, log), d(b));
        return mul(node, add(mul(d(b), log), div(mul(b, d(a)), a)));
      }
      case "fn": {
        const [u, v] = node.args;
        const k = num(Math.PI / 180);
        if (node.args.length === 1 && Object.hasOwn(RULES, node.fn)) {
          const outer = RULES[node.fn](u);
          return mul(degrees && ANGLES.test(node.fn) ? mul(k, outer) : degrees && INVERSES.test(node.fn) ? div(outer, k) : outer, d(u));
        }
        if (node.fn === "log") return d(div(fn("ln", u), fn("ln", v ?? num(10))));
        if (node.fn === "root" && !depends(v, by)) return mul(div(node, mul(v, u)), d(u));
        if (node.fn === "mod") return sub(d(u), mul(d(v), fn("floor", div(u, v))));
        if (node.fn === "arctan") {
          const outer = div(sub(mul(v, d(u)), mul(u, d(v))), add(square(u), square(v)));
          return degrees ? div(outer, k) : outer;
        }
        if ((node.fn === "min" || node.fn === "max") && node.args.length === 2)
          return { t: "cases", cases: [{ when: { t: "rel", ops: [node.fn === "min" ? "<" : ">"], args: [u, v] }, then: d(u) }, { then: d(v) }] };
        if ((node.fn === "total" || node.fn === "mean") && node.args.length === 1) return fn(node.fn, d(u));
        return slope;
      }
      case "call":
        return node.args.reduce<Node>((sum, arg, i) => add(sum, mul({ ...node, d: node.d.map((times, k) => (k === i ? times + 1 : times)) }, d(arg))), num(0));
      case "point":
      case "list":
        return { ...node, items: node.items.map(d) };
      case "cases":
        return node.cases.some((c) => c.when && c.then.t === "rel") ? slope : { ...node, cases: node.cases.map((c) => ({ ...c, then: d(c.then) })) };
      case "sum":
        return depends(node.from, by) || depends(node.to, by) ? slope : { ...node, body: d(node.body) };
      case "int": {
        const at = (to: Node) => mul(put(node.body, node.name, to), d(to));
        const inside = node.name === by ? num(0) : d(node.body);
        const ends = sub(at(node.to), at(node.from));
        return is(inside, 0) ? ends : add(ends, { ...node, body: inside });
      }
      case "diff":
        return node.name === by ? { ...node, times: node.times + 1 } : slope;
      case "part":
        return { ...node, of: d(node.of) };
      default:
        return slope;
    }
  }
}
/** p/q − 1 as a fraction still: x^(1/3) is real for a negative x, and so is its slope. */
const less = (b: Node & { t: "op" }): Node =>
  b.a.t === "num" && b.b.t === "num" ? { ...b, a: num(b.a.v - b.b.v) } : sub(b, num(1));

/** Of something that doesn't change, in as many parts as it has. */
function zero(node: Node): Node {
  if (node.t === "point" || node.t === "list") return { ...node, items: node.items.map(zero) };
  return num(0);
}

/** The tree with another in the place of a name. */
export function put(node: Node, name: string, value: Node): Node {
  const p = (n: Node) => put(n, name, value);
  switch (node.t) {
    case "num":
      return node;
    case "name":
      return node.name === name ? value : node;
    case "neg":
      return { ...node, a: p(node.a) };
    case "op":
      return { ...node, a: p(node.a), b: p(node.b) };
    case "fn":
    case "call":
    case "rel":
      return { ...node, args: node.args.map(p) };
    case "point":
    case "list":
      return { ...node, items: node.items.map(p) };
    case "range":
      return { ...node, from: p(node.from), ...(node.next ? { next: p(node.next) } : {}), to: p(node.to) };
    case "cases":
      return { ...node, cases: node.cases.map((c) => ({ ...(c.when ? { when: p(c.when) } : {}), then: p(c.then) })) };
    case "sum":
    case "prod":
    case "int":
      return { ...node, from: p(node.from), to: p(node.to), body: node.name === name ? node.body : p(node.body) };
    case "diff":
    case "slope":
      // The slope of f at 2, not of f(2): the body stays, and compile.ts puts the name's value in.
      return node.name === name ? { t: "sum", name, from: value, to: value, body: node } : { ...node, body: p(node.body) };
    case "at":
      return { ...node, list: p(node.list), index: p(node.index) };
    case "part":
      return { ...node, of: p(node.of) };
    case "each":
      return {
        ...node,
        over: node.over.map((o) => ({ ...o, list: p(o.list) })),
        ...(node.over.some((o) => o.name === name) ? {} : { body: p(node.body), ...(node.when ? { when: p(node.when) } : {}) }),
      };
  }
}
