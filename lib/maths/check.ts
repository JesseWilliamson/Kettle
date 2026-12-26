// What may be typeset. LaTeX comes from the model and from people, so only
// commands that put signs on the page are let through: nothing that defines,
// loads, links, runs, colours or measures, and no more than a formula needs.
// Whatever is refused is said in words the writer can act on.
import { Mistake } from "@/lib/diagram/expression";

export const LIMITS = Object.freeze({ length: 600, depth: 12, tokens: 400, cells: 100, rows: 20 });

const list = (text: string) => text.trim().split(/\s+/);
const COMMANDS = new Set([
  // Letters
  ...list(`alpha beta gamma delta epsilon varepsilon zeta eta theta vartheta iota kappa varkappa lambda mu nu xi omicron pi varpi rho varrho sigma varsigma tau
    upsilon phi varphi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega hbar ell Re Im wp aleph beth imath jmath partial nabla`),
  // Signs
  ...list(`cdot times div pm mp ast star circ bullet oplus otimes odot ominus le leq leqslant ge geq geqslant ne neq approx sim simeq cong equiv propto ll gg
    prec succ preceq succeq infty in notin ni subset subseteq subsetneq supset supseteq supsetneq cup cap setminus smallsetminus emptyset varnothing
    forall exists nexists neg lnot land lor wedge vee therefore because angle measuredangle parallel nparallel perp mid nmid triangle square Box degree prime backprime
    vdash dashv models top bot dagger ddagger S P checkmark`),
  ...list(`to gets rightarrow leftarrow leftrightarrow Rightarrow Leftarrow Leftrightarrow longrightarrow longleftarrow Longrightarrow Longleftarrow Longleftrightarrow
    longleftrightarrow implies impliedby iff mapsto longmapsto uparrow downarrow updownarrow Uparrow Downarrow nearrow searrow swarrow nwarrow rightleftharpoons
    leftrightharpoons hookrightarrow hookleftarrow rightharpoonup rightharpoondown xrightarrow xleftarrow`),
  ...list(`ldots cdots vdots ddots dots dotsb dotsc dotsm lbrace rbrace langle rangle lfloor rfloor lceil rceil vert Vert lvert rvert lVert rVert backslash colon`),
  // Functions and big signs
  ...list(`sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh coth log ln lg exp lim limsup liminf max min sup inf det dim ker deg gcd arg hom Pr
    sum prod coprod int iint iiint oint bigcup bigcap bigoplus bigotimes bigvee bigwedge limits nolimits substack operatorname mod bmod pmod pod`),
  // What is built from others
  ...list(`frac dfrac tfrac cfrac binom dbinom tbinom sqrt overline underline overbrace underbrace overset underset stackrel vec overrightarrow overleftarrow overleftrightarrow
    hat widehat bar tilde widetilde dot ddot dddot check breve acute grave mathring cancel bcancel xcancel boxed not phantom vphantom hphantom`),
  ...list(`left right middle big Big bigg Bigg bigl bigr bigm Bigl Bigr Bigm biggl biggr Biggl Biggr`),
  // Letters of another kind, and size
  ...list(`text textrm textbf textit textsf texttt textnormal mbox mathrm mathbf mathit mathsf mathtt mathbb mathcal mathscr mathfrak mathnormal boldsymbol bm
    displaystyle textstyle scriptstyle quad qquad thinspace medspace thickspace negthinspace enspace space hline begin end nonumber notag`),
  ...[",", ":", ";", "!", " ", ">", "{", "}", "|", "\\", "$", "%", "&", "#", "_", "-"],
]);
const PLACES = new Set(list("matrix pmatrix bmatrix Bmatrix vmatrix Vmatrix smallmatrix cases array aligned alignedat gathered split align* align gather* gather"));
/** Said instead of only “no”, where there is another way. */
const INSTEAD: Record<string, string> = {
  color: "Colour the label or the line instead.",
  textcolor: "Colour the label or the line instead.",
  newcommand: "Write the formula out.",
  def: "Write the formula out.",
  href: "A picture has no links.",
  url: "A picture has no links.",
  ce: "Write \\mathrm{H_2O} for a molecule.",
};

const RAISED: Record<string, string> = { "²": "2", "³": "3", "¹": "1", "⁰": "0", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "-", ⁿ: "n" };
const LOWERED: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "₊": "+", "₋": "-" };
/** A % would hide the rest, and # means nothing in a formula. */
const PLAIN: Record<string, string> = { "%": "\\%", "#": "\\#", "°": "^\\circ ", "−": "-", "·": "\\cdot ", "×": "\\times ", "→": "\\to ", "√": "\\sqrt " };

const quoted = (tex: string) => `$${tex.length > 60 ? tex.slice(0, 57) + "…" : tex}$`;

/** The formula as it goes to the typesetter. Throws a Mistake that says what is wrong with it. */
export function checked(source: string): string {
  const tex = source.trim();
  if (!tex) throw new Mistake("A formula is empty.");
  if (tex.length > LIMITS.length) throw new Mistake(`A formula has ${tex.length} characters; keep it to ${LIMITS.length}.`);
  let [out, depth, tokens, cells, rows, at] = ["", 0, 0, 0, 0, 0];
  const open: string[] = [];
  /** How deep the braces of a \text are: in them are words, which stay as they are. */
  let words = 0;
  /** What follows here, taken. */
  const take = (what: RegExp) => {
    const found = what.exec(tex.slice(at));
    if (found) at += found[0].length;
    return found;
  };
  const place = (name: "begin" | "end") => {
    const kind = take(/^\s*\{([^{}]*)\}/)?.[1] ?? "";
    if (!PLACES.has(kind)) throw new Mistake(`\\${name}{${kind}} can’t be used here. There are pmatrix, bmatrix, vmatrix, matrix, cases, aligned, gathered and array.`);
    if (name === "begin") {
      open.push(kind);
      depth++;
    } else {
      if (open.pop() !== kind) throw new Mistake(`\\end{${kind}} doesn’t belong to the \\begin before it.`);
      depth--;
    }
    // Numbers down the side mean nothing in a picture.
    out += `\\${name}{${kind.replace(/^(align|gather)$/, "$1*")}}`;
    if (name === "begin" && (kind === "array" || kind === "alignedat")) {
      const columns = take(/^\s*\{([lcr|\s]{1,24}|\d)\}/);
      if (!columns) throw new Mistake("The columns of an array are written like {lcr}, with | for a line.");
      out += columns[0].trim();
    }
  };
  while (at < tex.length) {
    if (++tokens > LIMITS.tokens) throw new Mistake(`${quoted(tex)} is too long for a picture. Show less of it.`);
    if (depth > LIMITS.depth) throw new Mistake(`${quoted(tex)} is nested too deeply.`);
    const c = tex[at];
    if (c === "\\") {
      const name = /^(?:[A-Za-z]+|[\s\S])/.exec(tex.slice(at + 1))?.[0];
      if (!name) throw new Mistake(`${quoted(tex)} ends with a \\.`);
      if (!COMMANDS.has(name)) throw new Mistake(`\\${name} can’t be used here. ${INSTEAD[name] ?? "Write it with other commands, or in words outside the $ signs."}`);
      at += 1 + name.length;
      if (name === "begin" || name === "end") place(name);
      else if (name === "\\") {
        rows++;
        // No star or height after it, and a [ in the next line isn't one.
        take(/^\s*(?:\*|\[\s*-?[\d.]+\s*[a-z]+\s*\])/);
        out += /^\s*\[/.test(tex.slice(at)) ? "\\\\{}" : "\\\\ ";
      } else out += "\\" + (name === "bm" ? "boldsymbol" : name) + (/^[a-z]/i.test(name) && !/^\s*\{/.test(tex.slice(at)) ? " " : "");
      if (!words && /^(text\w*|mbox)$/.test(name) && /^\s*\{/.test(tex.slice(at))) words = depth + 1;
      continue;
    }
    const raised = words ? undefined : take(/^[²³¹⁰⁴-⁹⁺⁻ⁿ]+/);
    const lowered = raised || words ? undefined : take(/^[₀-₉₊₋]+/);
    if (raised) out += `^{${[...raised[0]].map((s) => RAISED[s]).join("")}}`;
    else if (lowered) out += `_{${[...lowered[0]].map((s) => LOWERED[s]).join("")}}`;
    else {
      at++;
      if (c === "{") depth++;
      else if (c === "}") {
        if (words === depth) words = 0;
        if (--depth < open.length) throw new Mistake(`There is a “}” too many in ${quoted(tex)}.`);
      }
      else if (c === "&") cells++;
      else if (c === "$") throw new Mistake(`${quoted(tex)} has a $ inside. Write \\$ for a dollar.`);
      out += Object.hasOwn(PLAIN, c) && (!words || c === "%" || c === "#") ? PLAIN[c] : c;
    }
  }
  if (open.length) throw new Mistake(`\\end{${open.at(-1)}} is missing.`);
  if (depth) throw new Mistake(`A “}” is missing in ${quoted(tex)}.`);
  if (cells > LIMITS.cells || rows > LIMITS.rows) throw new Mistake("That table is too big for a picture. Show a smaller one.");
  return out;
}
