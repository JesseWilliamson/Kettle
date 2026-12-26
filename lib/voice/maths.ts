// LaTeX in words, for reading aloud: "x squared plus 1, all over, 2". It covers
// what teachers write; what it doesn't know it says by name.

type Token = { kind: "command" | "number" | "letter" | "sign"; text: string };
const TOKEN = /\\([a-zA-Z]+)\*?|\\(.)|(\d+(?:[.,]\d+)*)|([a-zA-Z])|(\S)/gsu;
function tokens(tex: string): Token[] {
  return [...tex.matchAll(TOKEN)].map(([, name, escaped, number, letter, sign]) =>
    name ? { kind: "command", text: name } : escaped !== undefined ? { kind: "command", text: escaped } : number ? { kind: "number", text: number } : letter ? { kind: "letter", text: letter } : { kind: "sign", text: sign },
  );
}

const greek = "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega".split(" ");
/** Between two things. */
const relations: Record<string, string> = {
  "+": "plus", "-": "minus", "−": "minus", "=": "equals", "<": "is less than", ">": "is greater than", "/": "over", "*": "times", "×": "times", "·": "times", "÷": "divided by",
  "±": "plus or minus", "≈": "is approximately", "≤": "is at most", "≥": "is at least", "≠": "is not equal to", "→": "goes to", ":": "such that",
  times: "times", cdot: "times", ast: "times", div: "divided by", pm: "plus or minus", mp: "minus or plus", ne: "is not equal to", neq: "is not equal to",
  le: "is at most", leq: "is at most", ge: "is at least", geq: "is at least", lt: "is less than", gt: "is greater than", ll: "is much less than", gg: "is much greater than",
  approx: "is approximately", simeq: "is approximately", sim: "is similar to", cong: "is congruent to", equiv: "is equivalent to", propto: "is proportional to",
  to: "goes to", rightarrow: "goes to", longrightarrow: "goes to", mapsto: "maps to", Rightarrow: "implies", implies: "implies", Longrightarrow: "implies", iff: "if and only if", Leftrightarrow: "if and only if", leftrightarrow: "if and only if",
  in: "is in", notin: "is not in", ni: "contains", subset: "is a subset of", subseteq: "is a subset of", supset: "contains", supseteq: "contains", cup: "union", cap: "intersection", setminus: "without",
  land: "and", wedge: "and", lor: "or", vee: "or", mid: "given", nmid: "does not divide", parallel: "is parallel to", perp: "is perpendicular to", circ: "of", bmod: "mod", oplus: "plus", otimes: "tensor",
};
const words: Record<string, string> = {
  infty: "infinity", "∞": "infinity", partial: "partial", nabla: "del", forall: "for all", exists: "there exists", neg: "not", lnot: "not", emptyset: "the empty set", varnothing: "the empty set",
  dots: "and so on", ldots: "and so on", cdots: "and so on", vdots: "and so on", "…": "and so on", therefore: "therefore", because: "because", ell: "l", hbar: "h bar", Re: "the real part of", Im: "the imaginary part of", angle: "angle", triangle: "triangle",
  "%": "percent", "°": "degrees", "!": "factorial", "'": "prime", prime: "prime", "&": "", "~": "", "$": "dollars", "#": "number", "√": "the square root of", "π": "pi",
  varepsilon: "epsilon", vartheta: "theta", varphi: "phi", varrho: "rho", varsigma: "sigma", degree: "degrees", checkmark: "", square: "", qed: "",
};
const functions: Record<string, string> = {
  sin: "sine", cos: "cosine", tan: "tangent", sec: "secant", csc: "cosecant", cot: "cotangent", sinh: "hyperbolic sine", cosh: "hyperbolic cosine", tanh: "hyperbolic tangent",
  arcsin: "arc sine", arccos: "arc cosine", arctan: "arc tangent", ln: "natural log", log: "log", lg: "log", exp: "e to the", det: "the determinant", dim: "the dimension", ker: "the kernel", gcd: "the greatest common divisor", deg: "the degree",
  max: "the maximum", min: "the minimum", sup: "the supremum", inf: "the infimum", Pr: "the probability", arg: "the argument",
};
const sums: Record<string, string> = { sum: "the sum", prod: "the product", int: "the integral", iint: "the double integral", oint: "the integral around a loop", bigcup: "the union", bigcap: "the intersection", lim: "the limit" };
const sets: Record<string, string> = { R: "the real numbers", N: "the natural numbers", Z: "the integers", Q: "the rational numbers", C: "the complex numbers", P: "the primes" };
const accents: Record<string, string> = { hat: "hat", widehat: "hat", bar: "bar", overline: "bar", tilde: "tilde", widetilde: "tilde", dot: "dot", ddot: "double dot" };
const plainGroups = new Set(["mathrm", "mathbf", "mathit", "mathsf", "mathcal", "mathfrak", "mathscr", "boldsymbol", "bm", "operatorname", "displaystyle", "textstyle", "boxed", "underline", "underbrace", "overbrace", "cancel", "pmod"]);
const texts = new Set(["text", "textbf", "textit", "textrm", "mbox"]);
const silent = new Set(["left", "right", "big", "Big", "bigg", "Bigg", "bigl", "bigr", "Bigl", "Bigr", "biggl", "biggr", "middle", "quad", "qquad", "limits", "nolimits", "displaystyle", "textstyle", "scriptstyle", ",", ";", "!", " ", "nonumber", "hline"]);
const ordinals: Record<string, string> = { "2": "half", "3": "third", "4": "quarter", "5": "fifth", "6": "sixth", "7": "seventh", "8": "eighth", "9": "ninth", "10": "tenth" };
const counts = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
/** Letters that are functions when something in brackets follows. */
const FUNCTION = /[fghFGHPE]/;
const closing: Record<string, string> = { "(": ")", "[": "]" };

/** Whether an expression is more than one thing, and needs its ends heard. */
const compound = (said: string) => /\b(plus|minus|times|over|equals|is|divided)\b/.test(said);

export function sayMaths(tex: string): string {
  // In an environment rows follow each other; a matrix has no order to say.
  if (/\\begin\s*\{[a-zA-Z]*matrix\}/.test(tex)) tex = tex.replace(/\\begin\s*\{([a-zA-Z]*matrix)\}[\s\S]*?\\end\s*\{\1\}/g, "\\text{the matrix on the screen}");
  tex = tex.replace(/\\(begin|end)\s*\{[^}]*\}(\s*\{[lcr| ]*\})?/g, " ").replace(/\\\\(\[[^\]]*\])?/g, " , ");
  const list = tokens(tex);
  // Text keeps its spaces, which the tokens don't have.
  const quoted = [...tex.matchAll(/\\(?:text|textbf|textit|textrm|mbox|operatorname)\*?\s*\{([^{}]*)\}/g)].map((m) => m[1]);
  let at = 0;
  const peek = (offset = 0) => list[at + offset];
  const is = (text: string, kind?: Token["kind"]) => peek()?.text === text && (!kind || peek().kind === kind);
  /** The words up to a closing sign, which is taken too. */
  function until(end?: string): string {
    const out: string[] = [];
    while (at < list.length) {
      const next = peek();
      if (end && next.text === end && (next.kind === "sign" || end === "right")) {
        at++;
        break;
      }
      if (!end && next.kind === "sign" && next.text === "}") {
        at++;
        continue;
      }
      const before = at;
      item(out);
      if (at === before) at++;
    }
    return tidy(out.join(" "));
  }
  /** One argument: a group or a single thing. */
  function argument(): string {
    if (is("{", "sign")) {
      at++;
      return until("}");
    }
    const next = peek();
    if (!next) return "";
    if (next.kind === "number" && next.text.length > 1) {
      // x^23 is x squared, 3.
      list.splice(at, 1, { kind: "number", text: next.text[0] }, { kind: "number", text: next.text.slice(1) });
    }
    const out: string[] = [];
    atom(out);
    return tidy(out.join(" "));
  }
  function power(raised: string, base: string): string {
    const all = compound(base) ? ", all" : "";
    if (raised === "2") return all + " squared";
    if (raised === "3") return all + " cubed";
    if (raised === "of" || raised === "degrees") return " degrees";
    if (/^(prime ?)+$/.test(raised)) return " " + raised;
    if (raised === "times") return " star";
    if (raised === "plus" || raised === "minus") return " " + raised;
    if (raised === "T" || raised === "top") return " transpose";
    return all + " to the " + (raised.includes(" ") && !/^minus \S+$/.test(raised) ? "power of " + raised + "," : raised);
  }
  /** What stands under and over: "from i equals 1 to n". */
  function limits(): { under?: string; over?: string } {
    const found: { under?: string; over?: string } = {};
    while (is("_", "sign") || is("^", "sign") || is("limits", "command")) {
      const sign = list[at++].text;
      if (sign === "limits") continue;
      found[sign === "_" ? "under" : "over"] = argument();
    }
    return found;
  }
  function item(out: string[]) {
    const first = peek();
    atom(out);
    const plainly = at;
    while (is("^", "sign") || is("_", "sign") || is("'", "sign")) {
      const sign = list[at++].text;
      const base = out.pop() ?? "";
      if (sign === "'") out.push(base + " prime");
      else if (sign === "_") out.push(base + " sub " + argument());
      else out.push(base + power(argument(), base));
    }
    if (at > plainly && first.kind === "letter" && FUNCTION.test(first.text) && is("(", "sign")) out.push("of");
  }
  function atom(out: string[]) {
    const token = list[at++];
    if (!token) return;
    const { kind, text } = token;
    if (kind === "number") return void out.push(text);
    if (kind === "letter") {
      out.push(text);
      // f(x) is "f of x"; n(n + 1) is a product.
      if (FUNCTION.test(text) && is("(", "sign")) out.push("of");
      return;
    }
    if (text === "{" && kind === "sign") return void out.push(until("}"));
    if (text === "{" && kind === "command") {
      const inside = until2("}");
      return void out.push("the set of " + inside + ",");
    }
    if (kind === "sign" && closing[text]) {
      const inside = until(closing[text]);
      const before = out.at(-1);
      const product = before && /^[\w. ]*[\w,]$/.test(before) && !/\b(of|plus|minus|times|over|equals|log|sine|cosine|tangent|to|than|most|least|in)$/.test(before) && !before.endsWith(",");
      if (product) out.push("times");
      return void out.push(compound(inside) && before && !/\bof$/.test(before) ? "the quantity " + inside + "," : inside);
    }
    if ((text === "|" && kind === "sign") || ((text === "vert" || text === "lvert") && kind === "command")) {
      const end = list.findIndex((t, i) => i >= at && (t.text === "|" || t.text === "vert" || t.text === "rvert"));
      const before = out.at(-1);
      if (end < 0 || (before && /\w$/.test(before) && !relationEnd(before))) return void out.push("given");
      const inside = list.slice(at, end);
      at = end + 1;
      return void out.push("the absolute value of " + sayTokens(inside));
    }
    if (kind === "command") {
      if (silent.has(text)) {
        // \left. has nothing to show.
        if ((text === "left" || text === "right") && is(".", "sign")) at++;
        return;
      }
      if (texts.has(text) || text === "operatorname") {
        argument();
        return void out.push((quoted.shift() ?? "").trim());
      }
      if (/^[dtc]?frac$/.test(text)) return void out.push(fraction(argument(), argument()));
      if (text === "binom" || text === "dbinom") return void out.push(argument() + " choose " + argument());
      if (text === "sqrt") {
        let root = "square";
        if (is("[", "sign")) {
          at++;
          const n = until("]");
          root = n === "3" ? "cube" : n === "2" ? "square" : /^\d+$/.test(n) ? (ordinals[n] && n !== "4" ? ordinals[n] : n + "th") : n + "th";
        }
        const inside = argument();
        return void out.push("the " + root + " root of " + inside + (compound(inside) ? "," : ""));
      }
      if (sums[text]) {
        const { under, over } = limits();
        const range = text === "lim" ? (under ? " as " + under : "") : under && over ? " from " + under + " to " + over : under ? " over " + under : "";
        return void out.push(sums[text] + range + " of");
      }
      if (functions[text]) {
        let name = functions[text];
        const { under, over } = limits();
        if (under) name += text === "log" ? " base " + under : " over " + under;
        if (over) name += over === "minus 1" ? " inverse" : power(over, "");
        return void out.push(name + (text === "exp" ? "" : " of"));
      }
      if (text === "mathbb") {
        const set = argument();
        return void out.push(sets[set] ?? set);
      }
      if (text === "vec" || text === "overrightarrow") return void out.push("vector " + argument());
      if (accents[text]) return void out.push(argument() + " " + accents[text]);
      if (plainGroups.has(text)) return void out.push(argument());
      if (greek.includes(text.toLowerCase())) return void out.push(text.toLowerCase());
    }
    const said = relations[text] ?? words[text];
    if (said !== undefined) return void (said && out.push(said));
    if (/^[,.;]$/.test(text)) return void out.push(",");
    if (kind === "command" && /^[a-zA-Z]+$/.test(text)) out.push(text);
  }
  /** Up to an escaped closing brace. */
  function until2(end: string): string {
    const stop = list.findIndex((t, i) => i >= at && t.kind === "command" && t.text === end);
    const inside = list.slice(at, stop < 0 ? undefined : stop);
    at = stop < 0 ? list.length : stop + 1;
    return sayTokens(inside);
  }
  function sayTokens(some: Token[]): string {
    const rest = list.splice(0, list.length, ...some);
    const place = at;
    at = 0;
    const said = until();
    list.splice(0, list.length, ...rest);
    at = place;
    return said;
  }
  return until();
}

const relationEnd = (said: string) => /\b(plus|minus|times|over|equals|than|most|least|to|of|approximately|implies|if|and|or|for all|exists|therefore|because)$/.test(said);
function fraction(top: string, bottom: string) {
  if (/^[1-9]$/.test(top) && ordinals[bottom]) {
    if (top === "1") return "one " + ordinals[bottom];
    return counts[Number(top)] + " " + (bottom === "2" ? "halves" : ordinals[bottom] + "s");
  }
  return top + (compound(top) ? ", all over " : " over ") + (compound(bottom) ? "the quantity " + bottom + "," : bottom);
}
const tidy = (said: string) => said.replace(/\s+/g, " ").replace(/\s+,/g, ",").replace(/,(\s*,)+/g, ",").trim();
