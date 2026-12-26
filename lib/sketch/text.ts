// Text in a sketch, laid out in the handwriting: words, and the simple maths a
// label needs, written as $TeX$. Each piece becomes text at a place and a size,
// and a fraction's bar or a root becomes strokes, so it all stays one drawing.
import { Mistake } from "@/lib/diagram/expression";
import { widthOf } from "./font";

type Run = { x: number; y: number; w: number; text: string; size: number };
type Stroke = number[];
/** Around its own middle: runs are centred on x, y. */
export type Laid = { w: number; h: number; runs: Run[]; strokes: Stroke[]; plain: string };
/** From its left, around the middle of its line. */
type Piece = { w: number; up: number; down: number; runs: Run[]; strokes: Stroke[] };

const SIGNS: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
  cdot: "·", times: "×", div: "÷", pm: "±", mp: "∓", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", sim: "~", equiv: "≡", propto: "∝", infty: "∞",
  to: "→", rightarrow: "→", leftarrow: "←", Rightarrow: "⇒", leftrightarrow: "↔", rightleftharpoons: "⇌", uparrow: "↑", downarrow: "↓",
  circ: "°", degree: "°", angle: "∠", parallel: "∥", perp: "⊥", triangle: "△", cong: "≅", sum: "∑", int: "∫", partial: "∂", nabla: "∇", in: "∈", ldots: "…", dots: "…", cdots: "…", prime: "′", hbar: "ħ", ell: "ℓ",
  sin: "sin", cos: "cos", tan: "tan", log: "log", ln: "ln", lim: "lim", max: "max", min: "min",
  quad: "  ", qquad: "    ", ",": " ", ";": " ", ":": " ", " ": " ", "!": "", "%": "%", "{": "{", "}": "}", $: "$", "&": "&", left: "", right: "", displaystyle: "",
};
const WRAPPERS = new Set(["text", "mathrm", "mathbf", "mathit", "operatorname", "boldsymbol", "textbf", "textit", "mbox"]);
/** Written as one letter, but not in the font. */
const RAISED: Record<string, string> = { "²": "2", "³": "3", "¹": "1", "⁰": "0", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "−", ⁿ: "n" };
const LOWERED: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "₊": "+", "₋": "−" };

const words = (text: string, size: number): Piece => {
  const w = widthOf(text, size);
  return { w, up: size * 0.58, down: size * 0.58, runs: text.trim() ? [{ x: w / 2, y: 0, w, text, size }] : [], strokes: [] };
};
const moved = (p: Piece, dx: number, dy: number): Piece => ({
  w: p.w, up: p.up - dy, down: p.down + dy,
  runs: p.runs.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })),
  strokes: p.strokes.map((s) => s.map((v, i) => v + (i % 2 ? dy : dx))),
});
function row(pieces: Piece[]): Piece {
  const out: Piece = { w: 0, up: 0, down: 0, runs: [], strokes: [] };
  for (const piece of pieces) {
    const p = moved(piece, out.w, 0);
    for (const r of p.runs) {
      const last = out.runs.at(-1);
      // Letters that follow on are one piece of text, so that they are spaced as one.
      const gap = last ? r.x - r.w / 2 - (last.x + last.w / 2) : NaN;
      const space = Math.abs(gap - widthOf(" ", r.size)) < 0.01;
      if (last && last.size === r.size && last.y === r.y && (space || Math.abs(gap) < 0.01)) {
        const w = last.w + gap + r.w;
        out.runs[out.runs.length - 1] = { ...last, text: last.text + (space ? " " : "") + r.text, w, x: last.x - last.w / 2 + w / 2 };
      } else out.runs.push(r);
    }
    out.strokes.push(...p.strokes);
    out.w += piece.w;
    out.up = Math.max(out.up, p.up);
    out.down = Math.max(out.down, p.down);
  }
  return out;
}

function maths(tex: string, size: number): Piece {
  let at = 0;
  const space = () => {
    while (tex[at] === " ") at++;
  };
  const group = (s: number): Piece => {
    space();
    if (tex[at] === "{") {
      at++;
      const inside = series(s, "}");
      if (tex[at] !== "}") throw new Mistake(`A “}” is missing in $${tex}$.`);
      at++;
      return inside;
    }
    return atom(s) ?? words("", s);
  };
  const raw = () => {
    space();
    const end = tex.indexOf("}", at);
    if (tex[at] !== "{" || end < 0) throw new Mistake(`A “{…}” is missing in $${tex}$.`);
    const inside = tex.slice(at + 1, end);
    at = end + 1;
    return inside;
  };
  const atom = (s: number): Piece | undefined => {
    const c = tex[at];
    if (c === undefined) return;
    if (c === "{") return group(s);
    at++;
    if (c === "\\") {
      const name = /^([A-Za-z]+|.)/.exec(tex.slice(at))?.[0] ?? "";
      at += name.length;
      if (WRAPPERS.has(name)) return words(raw(), s);
      if (/^[dt]?frac$/.test(name)) {
        const [top, bottom] = [group(s * 0.86), group(s * 0.86)];
        const w = Math.max(top.w, bottom.w) + s * 0.3;
        const [a, b] = [moved(top, (w - top.w) / 2, -top.down), moved(bottom, (w - bottom.w) / 2, bottom.up + 1)];
        return { w: w + s * 0.1, up: a.up, down: b.down, runs: [...a.runs, ...b.runs], strokes: [...a.strokes, ...b.strokes, [s * 0.05, 0, w - s * 0.05, 0]] };
      }
      if (name === "sqrt") {
        const inside = moved(group(s), s * 0.55, 0);
        const top = -inside.up - 1;
        return { w: inside.w + s * 0.65, up: inside.up + 3, down: inside.down, runs: inside.runs, strokes: [...inside.strokes, [s * 0.05, s * 0.05, s * 0.18, 0, s * 0.33, s * 0.45, s * 0.5, top, inside.w + s * 0.6, top]] };
      }
      if (["vec", "overrightarrow", "overline", "bar", "hat"].includes(name)) {
        const inside = group(s);
        const [y, end, tip] = [-s * 0.62, Math.max(inside.w, s * 0.5), s * 0.15];
        const over = name === "hat" ? [[inside.w * 0.2, y + tip, inside.w / 2, y, inside.w * 0.8, y + tip]] : name === "bar" || name === "overline" ? [[0, y, inside.w, y]] : [[0, y, end, y], [end - tip, y - tip * 0.8, end, y, end - tip, y + tip * 0.8]];
        return { ...inside, w: Math.max(inside.w, end), up: s * 0.75, strokes: [...inside.strokes, ...over] };
      }
      if (!Object.hasOwn(SIGNS, name)) throw new Mistake(`\\${name} can’t be drawn in a sketch. Use words, or draw_diagram for longer maths.`);
      return words(SIGNS[name], s);
    }
    if (c === " ") return words("", s);
    // Room around what stands between two things, none for a sign in front.
    if (/[=<>+-]/.test(c)) {
      const before = tex.slice(0, at - 1).trim();
      const between = /[=<>]/.test(c) || /[\w)}\].]$/.test(before);
      const sign = c === "-" ? "−" : c;
      return words(between && s === size ? ` ${sign} ` : sign, s);
    }
    if (c === "," && tex[at] === " ") return words(", ", s);
    return words(c === "'" ? "′" : c, s);
  };
  const series = (s: number, end?: string): Piece => {
    const out: Piece[] = [];
    while (at < tex.length && tex[at] !== end) {
      if (tex[at] === "}") throw new Mistake(`There is a “}” too many in $${tex}$.`);
      let base = tex[at] === "^" || tex[at] === "_" ? words("", s) : atom(s)!;
      const scripts: { up?: Piece; down?: Piece } = {};
      for (space(); tex[at] === "^" || tex[at] === "_"; space()) scripts[tex[at++] === "^" ? "up" : "down"] = group(s * 0.7);
      // 30^\circ is 30°, at full size.
      if (scripts.up?.runs.length === 1 && scripts.up.runs[0].text === "°") {
        base = row([base, words("°", s)]);
        delete scripts.up;
      }
      if (scripts.up || scripts.down) {
        const over = scripts.up && moved(scripts.up, base.w, -Math.max(s * 0.36, base.up - s * 0.36));
        const under = scripts.down && moved(scripts.down, base.w, Math.max(s * 0.3, base.down - s * 0.32));
        const both = [base, over, under].filter((p) => !!p);
        base = { w: base.w + Math.max(over?.w ?? 0, under?.w ?? 0) + s * 0.04, up: Math.max(...both.map((p) => p.up)), down: Math.max(...both.map((p) => p.down)), runs: both.flatMap((p) => p.runs), strokes: both.flatMap((p) => p.strokes) };
      }
      out.push(base);
    }
    return row(out);
  };
  return series(size);
}

/** Between $ signs, not amounts of money: “from $5 to $6” is no formula. */
const MATHS = /\$\$?(?!\s)([^$]*[^\s$])\$\$?(?!\d)/g;
/** Raised and lowered letters aren't in the font. */
const scripts = (text: string, size: number): Piece[] =>
  text.split(/([²³¹⁰⁴-⁹⁺⁻ⁿ]+|[₀-₉₊₋]+)/).filter(Boolean).map((part) => {
    if (part[0] in RAISED) return moved(words([...part].map((c) => RAISED[c]).join(""), size * 0.7), 0, -size * 0.36);
    if (part[0] in LOWERED) return moved(words([...part].map((c) => LOWERED[c]).join(""), size * 0.7), 0, size * 0.3);
    return words(part, size);
  });
/** A line cut where it may wrap: at spaces outside maths. */
function chunks(line: string, size: number): Piece[] {
  const out: Piece[][] = [[]];
  let from = 0;
  const say = (text: string) =>
    text.split(/( +)/).forEach((part) => (/^ +$/.test(part) ? out.push([]) : part && out.at(-1)!.push(...scripts(part, size))));
  for (const m of line.matchAll(MATHS)) {
    say(line.slice(from, m.index));
    out.at(-1)!.push(maths(m[1], size));
    from = m.index + m[0].length;
  }
  say(line.slice(from));
  return out.filter((c) => c.length).map(row);
}

/** The text laid out, wrapped where it would be wider than `most`. */
export function typeset(source: string, size: number, most = Infinity): Laid {
  const lines: Piece[] = [];
  const gap = words(" ", size);
  for (const line of source.split(/\s*(?:<br\s*\/?>|\\n(?![a-z])|\n)\s*/)) {
    let now: Piece[] = [];
    let w = 0;
    for (const piece of chunks(line, size)) {
      if (now.length && w + gap.w + piece.w > most) {
        lines.push(row(now));
        [now, w] = [[], 0];
      }
      now.push(...(now.length ? [gap, piece] : [piece]));
      w = now.reduce((t, p) => t + p.w, 0);
    }
    if (now.length) lines.push(row(now));
  }
  const w = Math.max(0, ...lines.map((l) => l.w));
  const h = lines.reduce((t, l) => t + l.up + l.down, 0);
  let y = -h / 2;
  const placed = lines.map((l) => {
    const at = moved(l, -l.w / 2, y + l.up);
    y += l.up + l.down;
    return at;
  });
  return { w, h, runs: placed.flatMap((l) => l.runs), strokes: placed.flatMap((l) => l.strokes), plain: source.replace(/<br\s*\/?>|\\n(?![a-z])/g, " ").replace(/[$\\{}]/g, "") };
}
