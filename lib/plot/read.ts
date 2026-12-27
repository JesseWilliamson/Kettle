// Reads a row of the plot. The maths fields write LaTeX; this makes a tree of
// it, which compile.ts turns into functions. Nothing typed is ever run as code.
import { put } from "./derive";

export type Rel = "=" | "<" | ">" | "<=" | ">=" | "!=" | "~";
export type Node =
  | { t: "num"; v: number }
  | { t: "name"; name: string }
  | { t: "neg"; a: Node }
  | { t: "op"; op: "+" | "-" | "*" | "/" | "^"; a: Node; b: Node }
  /** One of the functions in FUNCTIONS. */
  | { t: "fn"; fn: string; args: Node[] }
  /** One of the person's own, with how often it is derived in each argument. */
  | { t: "call"; name: string; args: Node[]; d: number[] }
  | { t: "point"; items: Node[] }
  | { t: "list"; items: Node[] }
  | { t: "range"; from: Node; next?: Node; to: Node }
  | { t: "rel"; ops: Rel[]; args: Node[] }
  /** The first case that holds; undefined when none does. {x>0} alone is 1 there. */
  | { t: "cases"; cases: { when?: Node; then: Node }[] }
  | { t: "sum" | "prod" | "int"; name: string; from: Node; to: Node; body: Node }
  | { t: "diff"; name: string; times: number; body: Node }
  /** A derivative worked out by steps, where there is no rule for it. Only derive.ts makes these. */
  | { t: "slope"; name: string; body: Node }
  | { t: "at"; list: Node; index: Node }
  | { t: "part"; of: Node; part: number }
  | { t: "each"; body: Node; over: { name: string; list: Node }[]; /** Only those it holds for. */ when?: Node };

/** What an action does: gives names new values, all at once. */
export type Act = { set: string; to: Node } | { all: Act[] } | { cases: { when?: Node; then: Act }[] };

/** Something in a row that can't be read or worked out, in words for the person. */
export class Mistake extends Error {
  /** `unfinished`: it may well be right once more is typed. */
  constructor(
    message: string,
    readonly unfinished = false,
  ) {
    super(message);
  }
}
const unfinished = (message: string) => new Mistake(message, true);

/** The fewest and the most arguments of each function. */
export const FUNCTIONS: Record<string, [number, number]> = {
  sin: [1, 1], cos: [1, 1], tan: [1, 1], sec: [1, 1], csc: [1, 1], cot: [1, 1],
  arcsin: [1, 1], arccos: [1, 1], arctan: [1, 2], arcsec: [1, 1], arccsc: [1, 1], arccot: [1, 1],
  sinh: [1, 1], cosh: [1, 1], tanh: [1, 1], sech: [1, 1], csch: [1, 1], coth: [1, 1],
  arsinh: [1, 1], arcosh: [1, 1], artanh: [1, 1],
  ln: [1, 1], log: [1, 2], exp: [1, 1], sqrt: [1, 1], root: [2, 2], abs: [1, 1], sign: [1, 1], factorial: [1, 1],
  floor: [1, 1], ceil: [1, 1], round: [1, 2], mod: [2, 2], nCr: [2, 2], nPr: [2, 2],
  gcd: [1, 99], lcm: [1, 99], min: [1, 99], max: [1, 99],
  total: [1, 1], mean: [1, 99], median: [1, 99], stdev: [1, 99], stdevp: [1, 99], var: [1, 99], varp: [1, 99],
  length: [1, 1], sort: [1, 1], unique: [1, 1], join: [1, 99], corr: [2, 2], quantile: [2, 2],
  distance: [2, 2], midpoint: [2, 2],
  quartile: [2, 2], mad: [1, 99], stats: [1, 1], cov: [2, 2], covp: [2, 2], spearman: [2, 2],
  random: [0, 3], shuffle: [1, 2],
  normaldist: [0, 2], tdist: [0, 1], uniformdist: [0, 2], poissondist: [0, 1], binomialdist: [0, 2], pdf: [2, 2], cdf: [2, 3], inversecdf: [2, 2],
  histogram: [1, 2], dotplot: [1, 2], boxplot: [1, 2],
  polygon: [1, 99], segment: [2, 2], vector: [1, 2], circle: [2, 2], sphere: [2, 2],
  rgb: [3, 3], hsv: [3, 3], tone: [1, 2],
};
const ALIASES: Record<string, string> = {
  asin: "arcsin", acos: "arccos", atan: "arctan", arctg: "arctan", tg: "tan", arcsinh: "arsinh", arccosh: "arcosh", arctanh: "artanh",
  asinh: "arsinh", acosh: "arcosh", atanh: "artanh", lg: "log", lb: "log", sgn: "sign", signum: "sign", ceiling: "ceil", count: "length",
  average: "mean", std: "stdev", variance: "var", cosec: "csc", triangle: "polygon", sum: "total", hist: "histogram",
};
const GREEK = new Set(
  "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi rho sigma tau phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Phi Psi Omega".split(" "),
);
const SAME: Record<string, string> = { varepsilon: "epsilon", vartheta: "theta", varphi: "phi", varrho: "rho", varsigma: "sigma" };

const SYMBOLS: Record<string, string> = {
  cdot: "*", times: "*", ast: "*", div: "/", le: "<=", leq: "<=", leqslant: "<=", ge: ">=", geq: ">=", geqslant: ">=", ne: "!=", neq: "!=",
  lt: "<", gt: ">", sim: "~", lbrace: "{:", rbrace: ":}", "{": "{:", "}": ":}", lbrack: "[", rbrack: "]", lparen: "(", rparen: ")",
  dots: "...", ldots: "...", cdots: "...", prime: "'", "%": "%", vert: "|", mid: "|", lvert: "|(", rvert: ")|", colon: ":", minus: "-", plus: "+", to: "->", rightarrow: "->",
  lfloor: "floor(", rfloor: ")floor", lceil: "ceil(", rceil: ")ceil",
};
const PASTED: Record<string, string> = {
  "−": "-", "–": "-", "·": "*", "×": "*", "∗": "*", "÷": "/", "≤": "<=", "≥": ">=", "≠": "!=", "…": "...", "→": "->", "′": "'", "’": "'",
};
const IGNORED = new Set(["left", "right", "mleft", "mright", "big", "Big", "bigl", "bigr", "Bigl", "Bigr", "limits", "nolimits", "displaystyle", "textstyle", "quad", "qquad", ",", ";", ":", "!", " ", "relax"]);
const BUILT = new Set(["frac", "dfrac", "tfrac", "cfrac", "sqrt", "sum", "prod", "int"]);

/** `s` is a sign, a command that builds something, or "" at the end. */
type Token = { k: "num"; v: number; text: string } | { k: "name" | "fn" | "s"; v: string } | { k: "gap"; v: "" };

const MAX_LENGTH = 2000;
const MAX_DEPTH = 60;
/** How often something can be derived. */
const MAX_PRIMES = 6;

const functionName = (word: string) => (Object.hasOwn(FUNCTIONS, word) ? word : Object.hasOwn(ALIASES, word) ? ALIASES[word] : undefined);

/** The text of a {…} that starts at `from`, without inner commands such as \mathrm. */
function group(text: string, from: number): [string, number] {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && !--depth) return [text.slice(from + 1, i).replace(/\\[a-zA-Z]+|[{}\s]/g, ""), i + 1];
  }
  throw unfinished("A bracket is still open.");
}

export function tokens(latex: string): Token[] {
  if (latex.length > MAX_LENGTH) throw new Mistake("This is too long to read.");
  const out: Token[] = [];
  const word = (v: string): Token => {
    const fn = functionName(v);
    return fn ? { k: "fn", v: fn } : { k: "name", v: GREEK.has(SAME[v] ?? v) ? (SAME[v] ?? v) : v };
  };
  let i = 0;
  while (i < latex.length) {
    const rest = latex.slice(i, i + 40);
    // 1...10 is not "1." and two dots.
    const number = /^(?:\d+(?:\.(?!\.)\d*)?|\.\d+)/.exec(latex.slice(i, i + 400));
    if (/^\s/.test(rest)) i++;
    else if (number) {
      out.push({ k: "num", v: Number(number[0]), text: number[0] });
      i += number[0].length;
    } else if (rest[0] === "\\") {
      const name = /^\\([a-zA-Z]+|.)/s.exec(rest)?.[1];
      if (!name) throw unfinished("This isn’t finished yet.");
      i += 1 + name.length;
      if (name === "left" || name === "right") {
        // Only these say whether a | opens or closes.
        const bar = /^\s*(?:\||\\[lr]?vert(?![a-zA-Z]))/.exec(latex.slice(i, i + 12));
        if (bar) {
          out.push({ k: "s", v: name === "left" ? "|(" : ")|" });
          i += bar[0].length;
        }
      } else if (IGNORED.has(name)) continue;
      else if (/^(operatorname|mathrm|mathit|mathbf|mathsf|text|textrm|mbox)$/.test(name)) {
        if (latex[i] === "*") i++;
        while (latex[i] === " ") i++;
        if (latex[i] !== "{") continue;
        const [text, next] = group(latex, i);
        i = next;
        if (/^\p{L}+$/u.test(text)) out.push(text === "for" || text === "with" ? { k: "s", v: text } : word(text));
        else if (text) throw new Mistake(`“${text.slice(0, 20)}” can’t be read here.`);
      } else if (name === "placeholder") {
        const [, next] = group(latex, latex.indexOf("{", i) < 0 ? latex.length : latex.indexOf("{", i));
        i = next;
        out.push({ k: "gap", v: "" });
      } else if (name === "square" || name === "blacksquare") out.push({ k: "gap", v: "" });
      else if (name === "infty") out.push({ k: "num", v: Infinity, text: "∞" });
      else if (name === "pi" || name === "exponentialE" || name === "differentialD" || name === "imaginaryI")
        out.push({ k: "name", v: { pi: "pi", exponentialE: "e", differentialD: "d", imaginaryI: "i" }[name] });
      else if (Object.hasOwn(SYMBOLS, name)) out.push({ k: "s", v: SYMBOLS[name] });
      else if (BUILT.has(name)) out.push({ k: "s", v: "\\" + name.replace(/^[dtc]frac$/, "frac") });
      else if (GREEK.has(SAME[name] ?? name) || functionName(name)) out.push(word(name));
      else throw new Mistake(`“\\${name}” isn’t something this can read.`);
    } else {
      const sign = /^(?:\.\.\.|<=|>=|!=|->|[-+*/^_=<>~()[\]{},:;|'!%.])/.exec(rest)?.[0];
      const char = String.fromCodePoint(latex.codePointAt(i)!);
      i += (sign ?? char).length;
      if (sign) out.push({ k: "s", v: sign });
      else if (Object.hasOwn(PASTED, char)) out.push({ k: "s", v: PASTED[char] });
      else if (char === "π") out.push({ k: "name", v: "pi" });
      else if (char === "θ") out.push({ k: "name", v: "theta" });
      else if (char === "∞") out.push({ k: "num", v: Infinity, text: "∞" });
      else if (/[a-zA-Z]/.test(char)) out.push({ k: "name", v: char });
      else throw new Mistake(`“${char}” isn’t something this can read.`);
    }
  }
  return out;
}

const RELATIONS = new Set(["=", "<", ">", "<=", ">=", "!=", "~"]);
const END: Token = { k: "s", v: "" };
const num = (v: number): Node => ({ t: "num", v });
const op = (o: "+" | "-" | "*" | "/" | "^", a: Node, b: Node): Node => ({ t: "op", op: o, a, b });

/** 1 where a condition holds. */
const asNumber = (when: Node): Node => (when.t === "rel" ? { t: "cases", cases: [{ when, then: num(1) }, { then: num(0) }] } : when);

class Reader {
  private at = 0;
  private depth = 0;
  /** Inside an integral, dx ends what is integrated. */
  private inIntegral = 0;
  private openBars = 0;
  constructor(
    private readonly all: Token[],
    /** Names with a row of their own that makes them functions: f(x) is a product otherwise. */
    private readonly functions: ReadonlySet<string>,
  ) {}

  private get next() {
    return this.all[this.at] ?? END;
  }
  private is(v: string) {
    const token = this.next;
    return token.k === "s" && token.v === v;
  }
  private take(v: string) {
    if (!this.is(v)) return false;
    this.at++;
    return true;
  }
  private close(v: string) {
    if (this.take(v)) return;
    if (this.next === END) throw unfinished("A bracket is still open.");
    throw new Mistake(`${this.said()} is in a place where it can’t be read.`);
  }
  private said(token = this.next) {
    if (token.k === "num") return `“${token.text}”`;
    const shown: Record<string, string> = { "{:": "{", ":}": "}", "|(": "|", ")|": "|", "\\frac": "a fraction", "{": "{", "}": "}" };
    return token.k === "gap" ? "An empty box" : `“${(shown[token.v] ?? token.v).replace("\\", "")}”`;
  }

  /** a → a + 1, b → 2: with cases {a < 5: a → a + 1, a → 0}, or several in brackets. */
  acts(end = ""): Act {
    const all: Act[] = [];
    do all.push(this.act());
    while (this.take(","));
    if (!this.is(end)) {
      if (this.next === END) throw unfinished("A bracket is still open.");
      throw new Mistake(`${this.said()} is in a place where it can’t be read.`);
    }
    return all.length > 1 ? { all } : all[0];
  }
  private act(): Act {
    if (this.take("(")) {
      const act = this.acts(")");
      this.close(")");
      return act;
    }
    if (this.take("{:")) {
      const cases: { when?: Node; then: Act }[] = [];
      do {
        // The last may have no condition. Looking ahead can cut a number in two, which is put back.
        const [at, before] = [this.at, [...this.all]];
        const bare = this.is("{:") || (!!this.name() && this.is("->"));
        this.at = at;
        this.all.splice(0, Infinity, ...before);
        if (bare) cases.push({ then: this.act() });
        else {
          const when = this.relation();
          if (when.t !== "rel" || !this.take(":")) throw unfinished("Write a condition and what to do then: {a < 5: a → a + 1}.");
          cases.push({ when, then: this.act() });
        }
      } while (this.take(","));
      this.close(":}");
      return { cases };
    }
    const set = this.name();
    if (!set || !this.take("->")) throw unfinished("An action gives a name a new value: a → a + 1.");
    if (this.next === END) throw unfinished("Write something after “→”.");
    return { set, to: this.with(this.sum()) };
  }
  row(): Node {
    const node = this.with(this.relation());
    if (this.next === END) return node;
    if (this.is(")") || this.is("]") || this.is("}") || this.is(":}")) throw new Mistake(`There is a ${this.said()} too many.`);
    if (this.is(",")) throw new Mistake("Put a point in brackets, like (1, 2), and a list in square ones, like [1, 2, 3].");
    throw new Mistake(`${this.said()} is in a place where it can’t be read.`);
  }

  /** a² with a = 3: the same with 3 in the place of a. */
  private with(node: Node): Node {
    while (this.take("with")) {
      do {
        const name = this.name();
        if (!name || !this.take("=")) throw unfinished("After “with”, write a name and what it is: with a = 3.");
        if (this.next === END) throw unfinished("Write something after “=”.");
        node = put(node, name, this.sum());
      } while (this.take(","));
    }
    return node;
  }

  relation(): Node {
    const args = [this.sum()];
    const ops: Rel[] = [];
    while (this.next.k === "s" && RELATIONS.has(this.next.v)) {
      ops.push(this.next.v as Rel);
      this.at++;
      if (this.next === END) throw unfinished(`Write something after “${sign(ops.at(-1)!)}”.`);
      args.push(this.sum());
    }
    return ops.length ? { t: "rel", ops, args } : args[0];
  }

  private sum(): Node {
    if (++this.depth > MAX_DEPTH) throw new Mistake("There are too many brackets inside each other to read this.");
    let node = this.product();
    for (;;) {
      const o = this.is("+") ? "+" : this.is("-") ? "-" : undefined;
      if (!o) break;
      this.at++;
      if (this.next === END) throw unfinished(`Write something after “${o === "-" ? "−" : o}”.`);
      node = op(o, node, this.product());
    }
    this.depth--;
    return node;
  }

  private product(): Node {
    if (this.take("-")) return { t: "neg", a: this.product() };
    if (this.take("+")) return this.product();
    let node = this.power();
    for (;;) {
      if (this.is("*") || this.is("/")) {
        const o = this.next.v as "*" | "/";
        this.at++;
        if (this.next === END) throw unfinished(`Write something after “${o === "*" ? "×" : "/"}”.`);
        node = op(o, node, this.take("-") ? { t: "neg", a: this.power() } : this.power());
      } else if (this.startsFactor()) node = op("*", node, this.power());
      else return node;
    }
  }

  /** Whether what follows is another factor, with no sign written between. */
  private startsFactor() {
    const token = this.next;
    if (token.k !== "s") return !this.atDifferential();
    if (token.v === "|") return !this.openBars;
    // After anything but a number, "[" has been taken for a place in a list.
    return ["(", "[", "{:", "{", "|(", "floor(", "ceil(", "\\frac", "\\sqrt", "\\sum", "\\prod", "\\int"].includes(token.v);
  }
  private atDifferential() {
    const after = this.all[this.at + 1];
    return this.inIntegral > 0 && this.next.k === "name" && this.next.v === "d" && after?.k === "name";
  }

  private power(): Node {
    const base = this.postfix(this.primary());
    return this.raised(base);
  }
  private raised(base: Node): Node {
    if (!this.is("^")) return base;
    this.at++;
    const to = this.argument();
    // Another one is as good as brackets: x^2^3.
    return this.raised(this.postfix(op("^", base, to)));
  }

  private postfix(node: Node): Node {
    for (;;) {
      if (this.take("!")) node = { t: "fn", fn: "factorial", args: [node] };
      else if (this.take("%")) node = op("/", node, num(100));
      else if (this.is("[") && node.t !== "num") {
        this.at++;
        // L[2...4] and L[1, 3] are lists of places.
        const index = this.listed("]");
        node = { t: "at", list: node, index: index.t === "list" && index.items.length === 1 ? index.items[0] : index };
      } else if (this.is(".")) {
        const part = this.all[this.at + 1];
        if (part?.k === "fn") {
          // L.mean and D.cdf(1) are mean(L) and cdf(D, 1).
          this.at += 2;
          const more = this.take("(") && !this.take(")") ? this.args(")") : [];
          node = this.counted(part.v, [node, ...more]);
          continue;
        }
        const which = part?.k === "name" ? "xyz".indexOf(part.v) : -1;
        if (which < 0) throw unfinished("After a point, write x or y.");
        this.at += 2;
        node = { t: "part", of: node, part: which };
      } else return node;
    }
  }

  /** What stands in the braces of LaTeX, or the one sign that may stand without them. */
  private argument(): Node {
    if (this.take("{")) {
      if (this.take("}")) throw unfinished("Fill in the empty box.");
      const node = this.sum();
      this.close("}");
      return node;
    }
    const token = this.next;
    if (token.k === "num" && token.text.length > 1 && token.v !== Infinity) {
      // x^23 is x²·3, as LaTeX reads it.
      const [first, ...more] = token.text;
      this.all[this.at] = { k: "num", v: Number(more.join("")), text: more.join("") };
      return num(Number(first));
    }
    if (this.take("-")) return { t: "neg", a: this.argument() };
    return this.primary();
  }

  private primary(): Node {
    const token = this.next;
    if (token === END) throw unfinished(this.at ? "This isn’t finished yet." : "Write something here.");
    this.at++;
    if (token.k === "gap") throw unfinished("Fill in the empty box.");
    if (token.k === "num") return num(token.v);
    if (token.k === "fn") return this.applied(token.v);
    if (token.k === "name") {
      if (this.inIntegral && token.v === "d" && this.next.k === "name") throw new Mistake("Write dx at the end of the integral, after what is integrated.");
      return this.named(this.subscripted(token.v));
    }
    switch (token.v) {
      case "(":
        return this.brackets();
      case "{": {
        if (this.take("}")) throw unfinished("Fill in the empty box.");
        const node = this.sum();
        this.close("}");
        return node;
      }
      case "[":
        return this.listed("]");
      case "{:":
        return this.cases();
      case "|(":
      case "|": {
        const bare = token.v === "|";
        const before = this.openBars;
        this.openBars = bare ? before + 1 : 0;
        const node = this.sum();
        this.openBars = before;
        this.close(bare ? "|" : ")|");
        return { t: "fn", fn: "abs", args: [node] };
      }
      case "floor(":
      case "ceil(": {
        const fn = token.v.slice(0, -1);
        const node = this.sum();
        this.close(")" + fn);
        return { t: "fn", fn, args: [node] };
      }
      case "\\frac":
        return this.fraction();
      case "\\sqrt": {
        if (!this.take("[")) return { t: "fn", fn: "sqrt", args: [this.argument()] };
        const degree = this.sum();
        this.close("]");
        return { t: "fn", fn: "root", args: [this.argument(), degree] };
      }
      case "\\sum":
      case "\\prod":
        return this.repeated(token.v === "\\sum" ? "sum" : "prod");
      case "\\int":
        return this.integral();
      case "+":
      case "*":
      case "/":
      case "^":
      case "=":
      case "<":
      case ">":
      case "<=":
      case ">=":
      case "~":
        throw unfinished(`Something is missing before ${this.said(token)}.`);
      case ")":
      case "]":
      case "}":
      case ":}":
      case ")|":
        if (this.at > 1) throw unfinished("Something is missing inside the brackets.");
    }
    throw new Mistake(`${this.said(token)} is in a place where it can’t be read.`);
  }

  /** The name that comes next, if one does. */
  private name() {
    const token = this.next;
    if (token.k !== "name") return;
    this.at++;
    return this.subscripted(token.v);
  }
  /** a_1 and a_{max}: letters and digits only. */
  private subscripted(name: string) {
    if (!this.take("_")) return name;
    let below = "";
    if (this.take("{")) {
      while (!this.is("}")) {
        const token = this.next;
        if (token === END) throw unfinished("A bracket is still open.");
        if (token.k === "gap") throw unfinished("Fill in the empty box.");
        if (token.k === "s") throw new Mistake("Only letters and numbers can stand below a name.");
        below += token.k === "num" ? token.text : token.v;
        this.at++;
      }
      this.at++;
    } else {
      const token = this.next;
      if (token.k === "num") {
        below = token.text[0];
        if (token.text.length > 1) this.all[this.at] = { k: "num", v: Number(token.text.slice(1)), text: token.text.slice(1) };
        else this.at++;
      } else if (token.k === "name" || token.k === "fn") {
        below = token.v;
        this.at++;
      } else throw unfinished("Fill in the empty box.");
    }
    if (!below) throw unfinished("Fill in the empty box.");
    return name + "_" + below;
  }

  private named(name: string): Node {
    let primes = 0;
    for (;;) {
      if (this.take("'")) primes++;
      else if (this.is("^") && this.isPrimes(this.at + 1)) {
        this.at++;
        const braces = this.take("{");
        while (this.take("'")) primes++;
        if (braces) this.close("}");
      } else break;
    }
    if (primes > MAX_PRIMES) throw new Mistake("That is too many primes.");
    const isFunction = this.functions.has(name);
    if ((isFunction || primes) && this.is("(")) {
      this.at++;
      const args = this.args(")");
      if (primes && args.length !== 1) throw new Mistake("Only a function of one thing can have a prime.");
      return { t: "call", name, args, d: args.map(() => primes) };
    }
    if (primes) throw unfinished(`Write ${shownName(name)}′(x), with what it depends on.`);
    if (isFunction) throw unfinished(`${shownName(name)} is a function: write ${shownName(name)}(x).`);
    return { t: "name", name };
  }
  private isPrimes(at: number) {
    const token = (i: number) => (this.all[i]?.k === "s" ? this.all[i].v : undefined);
    if (token(at) !== "{") return token(at) === "'";
    let end = at + 1;
    while (token(end) === "'") end++;
    return end > at + 1 && token(end) === "}";
  }

  private args(end: string): Node[] {
    if (this.is(end)) throw unfinished("Something is missing inside the brackets.");
    const args = [this.sum()];
    while (this.take(",")) args.push(this.sum());
    this.close(end);
    return args;
  }

  private brackets(): Node {
    const bars = this.openBars;
    this.openBars = 0;
    let items: Node[];
    if (this.is(")")) items = this.args(")");
    else {
      items = [this.sum()];
      if (this.is("with")) items = [this.with(items[0])];
      else while (this.take(",")) items.push(this.sum());
      this.close(")");
    }
    this.openBars = bars;
    if (items.length > 3) throw new Mistake("A point has two numbers, or three in 3D. A list goes in square brackets.");
    return items.length > 1 ? { t: "point", items } : items[0];
  }

  /** [1, 2, 3], [1...10], [0, 0.5...5] and [n² for n = [1...5]]. */
  private listed(end: string): Node {
    if (this.take(end)) return { t: "list", items: [] };
    const items = [this.with(this.relation())];
    if (this.take("for")) {
      let when: Node | undefined;
      const over: { name: string; list: Node }[] = [];
      do {
        const at = this.at;
        const name = this.name();
        if (name && this.take("=")) over.push({ name, list: this.sum() });
        else {
          // After the lists, what has to hold: for n = [1...9], n > 3.
          this.at = at;
          const holds = over.length && this.next !== END ? this.relation() : undefined;
          if (holds?.t !== "rel") throw unfinished(over.length ? "After the list, write what must hold: for n = [1...9], n > 3." : "After “for”, write a name and a list: for n = [1...5].");
          when = when ? op("*", asNumber(when), asNumber(holds)) : holds;
        }
      } while (this.take(","));
      this.close(end);
      return { t: "each", body: items[0], over, ...(when ? { when: when.t === "rel" ? when : { t: "rel", ops: [">"], args: [when, num(0)] } } : {}) };
    }
    for (;;) {
      const comma = this.take(",");
      if (this.take("...")) {
        this.take(",");
        if (items.length > 2) throw new Mistake("Before the dots, write one or two numbers: [1, 3...9].");
        if (this.is(end) || this.next === END) throw unfinished("Write where the list ends after the dots.");
        const to = this.sum();
        this.close(end);
        return { t: "range", from: items[0], ...(items[1] ? { next: items[1] } : {}), to };
      }
      if (!comma) break;
      items.push(this.relation());
    }
    this.close(end);
    return { t: "list", items };
  }

  /** {x > 0}, or {x < 0: −x, x ≥ 0: x², 5}. */
  private cases(): Node {
    if (this.is(":}")) throw unfinished("Write a condition in the brackets, like 0 < x < 3.");
    const cases: { when?: Node; then: Node }[] = [];
    do {
      const node = this.relation();
      if (this.take(":")) {
        if (node.t !== "rel") throw new Mistake("Before “:”, write a condition, like x < 0.");
        cases.push({ when: node, then: this.sum() });
      } else if (node.t === "rel") cases.push({ when: node, then: num(1) });
      else if (cases.length) cases.push({ then: node });
      else throw unfinished("Write a condition in the brackets, like 0 < x < 3.");
    } while (this.take(","));
    this.close(":}");
    return { t: "cases", cases };
  }

  private fraction(): Node {
    const derivative = this.derivative();
    if (derivative) return derivative;
    const above = this.argument();
    return op("/", above, this.argument());
  }

  /** d/dx, or d²/dx², before what it applies to. */
  private derivative(): Node | undefined {
    const at = this.at;
    const s = (v: string) => this.take(v);
    const power = () => {
      if (!s("^")) return 1;
      const braces = s("{");
      const token = this.next;
      if (token.k !== "num") return 0;
      this.at++;
      return !braces || s("}") ? token.v : 0;
    };
    const d = () => this.next.k === "name" && this.next.v === "d" && !!++this.at;
    const above = s("{") ? d() && power() : 0;
    const name = above && s("}") && s("{") && d() ? this.name() : undefined;
    if (name) {
      if (power() === above && s("}") && above <= MAX_PRIMES) {
        if (this.next === END) throw unfinished("Write what to derive after d/d" + shownName(name) + ".");
        return { t: "diff", name, times: above, body: this.term() };
      }
    }
    this.at = at;
    return undefined;
  }

  /** A product, as far as it goes: what a sum or a derivative applies to. */
  private term(): Node {
    if (++this.depth > MAX_DEPTH) throw new Mistake("There are too many brackets inside each other to read this.");
    const node = this.product();
    this.depth--;
    return node;
  }

  private repeated(t: "sum" | "prod"): Node {
    const what = t === "sum" ? "sum" : "product";
    if (!this.take("_")) throw unfinished(`Write where the ${what} starts below it: n = 1.`);
    const braces = this.take("{");
    if (this.next.k === "gap") throw unfinished("Fill in the empty box.");
    const name = this.name();
    if (!name) throw new Mistake(`Write where the ${what} starts below it: n = 1.`);
    if (!this.take("=")) throw new Mistake(`Write where the ${what} starts below it: ${shownName(name)} = 1.`);
    const from = this.sum();
    if (braces) this.close("}");
    if (!this.take("^")) throw unfinished(`Write where the ${what} ends above it.`);
    const to = this.argument();
    if (this.next === END) throw unfinished(`Write what to ${t === "sum" ? "add up" : "multiply"} after the sign.`);
    return { t, name, from, to, body: this.term() };
  }

  private integral(): Node {
    const [from, to] = this.is("_") || this.is("^") ? this.limits() : [];
    if (!from || !to) throw unfinished("Write the limits of the integral below and above it.");
    this.inIntegral++;
    // ∫dx is ∫1dx.
    const body = this.atDifferential() ? num(1) : this.sum();
    this.inIntegral--;
    if (!(this.next.k === "name" && this.next.v === "d")) throw unfinished("End the integral with dx.");
    this.at++;
    const name = this.name();
    if (!name) throw unfinished("End the integral with dx.");
    return { t: "int", name, from, to, body };
  }
  private limits(): (Node | undefined)[] {
    let from: Node | undefined;
    let to: Node | undefined;
    const outer = this.inIntegral;
    this.inIntegral = 0;
    while (this.is("_") || this.is("^")) {
      if (this.take("_")) from = this.argument();
      else if (this.take("^")) to = this.argument();
    }
    this.inIntegral = outer;
    return [from, to];
  }

  /** A function after its name: sin x, sin²(x), sin⁻¹x, log₂8. */
  private applied(fn: string): Node {
    let base: Node | undefined;
    let power: Node | undefined;
    for (;;) {
      if (this.is("_") && fn === "log") {
        this.at++;
        base = this.argument();
      } else if (this.is("^")) {
        this.at++;
        power = this.argument();
      } else break;
    }
    const inverse = power?.t === "neg" && power.a.t === "num" && power.a.v === 1 && Object.hasOwn(FUNCTIONS, "arc" + fn);
    const inverseHyperbolic = power?.t === "neg" && power.a.t === "num" && power.a.v === 1 && Object.hasOwn(FUNCTIONS, "ar" + fn);
    if (inverse || inverseHyperbolic) fn = (inverse ? "arc" : "ar") + fn;
    let args: Node[];
    const none = !FUNCTIONS[fn][0];
    if (this.take("(")) args = none && this.take(")") ? [] : this.args(")");
    else args = none ? [] : [this.bare(fn)];
    if (base) args = [args[0], base];
    const node = this.counted(fn, args);
    return power && !inverse && !inverseHyperbolic ? op("^", node, power) : node;
  }
  private counted(fn: string, args: Node[]): Node {
    const [least, most] = FUNCTIONS[fn];
    if (args.length < least || args.length > most)
      throw unfinished(least === most ? `${fn} works on ${least === 1 ? "one thing" : least + " things"}: ${fn}(${["a", "b", "c"].slice(0, least).join(", ")}).` : `${fn} can’t work on ${args.length} things.`);
    return { t: "fn", fn, args };
  }
  /** What a function without brackets takes: sin 2x cos x is sin(2x)·cos(x). */
  private bare(fn: string): Node {
    if (this.next === END || !this.startsFactor()) throw unfinished(`Write what ${fn} works on: ${fn}(x).`);
    if (++this.depth > MAX_DEPTH) throw new Mistake("There are too many functions inside each other to read this.");
    let node = this.power();
    while (this.startsFactor() && this.next.k !== "fn") node = op("*", node, this.power());
    this.depth--;
    return node;
  }
}

/** A relation as it is written. */
export const sign = (rel: Rel) => ({ "<=": "≤", ">=": "≥", "!=": "≠", "~": "~" })[rel as string] ?? rel;
const SHOWN: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν",
  xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ",
  Xi: "Ξ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const DIGITS = "₀₁₂₃₄₅₆₇₈₉";
/** A name in a sentence: x₁, θ, a_max. */
export function shownName(name: string) {
  const [first, ...rest] = name.split("_");
  const below = rest.join("_");
  return (SHOWN[first] ?? first) + (!below ? "" : /^\d+$/.test(below) ? [...below].map((d) => DIGITS[Number(d)]).join("") : "_" + below);
}
/** A name as LaTeX. */
export function nameLatex(name: string) {
  const [first, ...rest] = name.split("_");
  const below = rest.join("_");
  return (Object.hasOwn(SHOWN, first) ? "\\" + first : first.length > 1 ? `\\operatorname{${first}}` : first) + (below ? `_{${below}}` : "");
}

/** What is typed without a maths field, in a cell of a table or a label: words such as pi and sqrt are plain there. */
export const plain = (text: string) =>
  text
    .replace(/(?<![\\a-zA-Z{])[a-zA-Z]{2,}(?![a-zA-Z])/g, (word) => (functionName(word) ? `\\operatorname{${word}}` : word === "pi" || GREEK.has(word) ? `\\${word} ` : word))
    .replaceAll("−", "-");

/** Whether nothing is written. */
export const isBlank = (latex: string) => !latex.replace(/\\[,;:! ]|\\placeholder(\[[^\]]*\])?\{\}|\s/g, "");

/** The name a row makes a function of, from its beginning alone: f(x) = … */
export function functionOf(latex: string): string | undefined {
  let all: Token[];
  try {
    all = tokens(latex.split("=")[0] + "=");
  } catch {
    return;
  }
  if (!latex.includes("=")) return;
  const s = (i: number) => (all[i]?.k === "s" ? all[i].v : undefined);
  const text = (token?: Token) => (!token ? "" : token.k === "num" ? token.text : token.v);
  if (all[0]?.k !== "name") return;
  let i = 1;
  let name = all[0].v;
  if (s(i) === "_") {
    let below = "";
    i++;
    if (s(i) === "{") for (i++; all[i] && s(i) !== "}"; i++) below += text(all[i]);
    else below = text(all[i]);
    i++;
    name += "_" + below;
  }
  if (s(i) !== "(") return;
  // Only names between the brackets: a(x + 1) = 3 is an equation.
  for (i++; ; i += 2) {
    if (all[i]?.k !== "name") return;
    if (s(i + 1) === "_") i += s(i + 2) === "{" ? 1 + all.slice(i + 2).findIndex((t) => t.k === "s" && t.v === "}") + 1 : 2;
    if (s(i + 1) === ")") return s(i + 2) === "=" ? name : undefined;
    if (s(i + 1) !== ",") return;
  }
}

/** Whether a row is an action: a → a + 1. */
export const isAct = (latex: string) => /\\(to|rightarrow)(?![a-zA-Z])|->|→/.test(latex);
/** What an action does. Throws a Mistake. */
export const readAct = (latex: string, functions: ReadonlySet<string> = new Set()): Act => new Reader(tokens(latex), functions).acts();
/** The tree of a row. Throws a Mistake. */
export const read = (latex: string, functions: ReadonlySet<string> = new Set()): Node => new Reader(tokens(latex), functions).row();
