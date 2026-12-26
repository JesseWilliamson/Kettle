// Text in a sketch, laid out in the handwriting: words, and maths written as
// $LaTeX$, which lib/maths sets. Words become text at a place and a size, a
// formula becomes one mark with its true size, and both stand on the same line.
import { spoken } from "@/lib/diagram/text";
import type { Formula } from "@/lib/maths/formula";
import { holdsMaths, partsOf } from "@/lib/maths/find";
import { loadTypesetter, setFormula, typesetterReady } from "@/lib/maths/load";
import { widthOf } from "./font";

type Run = { x: number; y: number; w: number; size: number } & ({ text: string } | { formula: Formula });
/** Around its own middle: runs are centred on x, y. `plain` is what the teacher hears of it, and `read` is as it looks, for the drawing lab. */
export type Laid = { w: number; h: number; runs: Run[]; plain: string; read: string };
/** From its left, around the middle of its line. */
type Piece = { w: number; up: number; down: number; runs: Run[] };

/** Before anything with maths is laid out. */
export const readyFor = async (source: string) => void (holdsMaths(source) && (await loadTypesetter()));

/** Written as one letter, but not in the font. */
const RAISED: Record<string, string> = { "²": "2", "³": "3", "¹": "1", "⁰": "0", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁺": "+", "⁻": "−", ⁿ: "n" };
const LOWERED: Record<string, string> = { "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4", "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9", "₊": "+", "₋": "−" };

/** How far the letters stand below the middle of their line. */
const FOOT = 0.256;
const words = (text: string, size: number): Piece => {
  const w = widthOf(text, size);
  return { w, up: size * 0.58, down: size * 0.58, runs: text.trim() ? [{ x: w / 2, y: 0, w, text, size }] : [] };
};
function maths(tex: string, display: boolean, size: number): Piece {
  const formula = setFormula(tex, display);
  const [w, up, down] = [formula.w, formula.up, formula.down].map((v) => (v * size) / 1000);
  const foot = size * FOOT;
  // What is higher than a letter gets a little air.
  const air = size * 0.12;
  return { w, up: Math.max(size * 0.58, up - foot + air), down: Math.max(size * 0.58, down + foot + air), runs: [{ x: w / 2, y: foot + (down - up) / 2, w, size, formula }] };
}
const moved = (p: Piece, dx: number, dy: number): Piece => ({ w: p.w, up: p.up - dy, down: p.down + dy, runs: p.runs.map((r) => ({ ...r, x: r.x + dx, y: r.y + dy })) });
function row(pieces: Piece[]): Piece {
  const out: Piece = { w: 0, up: 0, down: 0, runs: [] };
  for (const piece of pieces) {
    const p = moved(piece, out.w, 0);
    for (const r of p.runs) {
      const last = out.runs.at(-1);
      // Letters that follow on are one piece of text, so that they are spaced as one.
      const gap = last ? r.x - r.w / 2 - (last.x + last.w / 2) : NaN;
      const space = Math.abs(gap - widthOf(" ", r.size)) < 0.01;
      if (last && "text" in last && "text" in r && last.size === r.size && last.y === r.y && (space || Math.abs(gap) < 0.01)) {
        const w = last.w + gap + r.w;
        out.runs[out.runs.length - 1] = { ...last, text: last.text + (space ? " " : "") + r.text, w, x: last.x - last.w / 2 + w / 2 };
      } else out.runs.push(r);
    }
    out.w += piece.w;
    out.up = Math.max(out.up, p.up);
    out.down = Math.max(out.down, p.down);
  }
  return out;
}

/** Raised and lowered letters aren't in the font. */
const scripts = (text: string, size: number): Piece[] =>
  text.split(/([²³¹⁰⁴-⁹⁺⁻ⁿ]+|[₀-₉₊₋]+)/).filter(Boolean).map((part) => {
    if (part[0] in RAISED) return moved(words([...part].map((c) => RAISED[c]).join(""), size * 0.7), 0, -size * 0.36);
    if (part[0] in LOWERED) return moved(words([...part].map((c) => LOWERED[c]).join(""), size * 0.7), 0, size * 0.3);
    return words(part, size);
  });
/** Cut at line ends, but not within maths: \nu isn't one. */
function linesOf(source: string): string[] {
  const out = [""];
  for (const part of partsOf(source)) {
    const [first, ...rest] = "text" in part ? part.text.split(/\s*(?:<br\s*\/?>|\\n(?![a-z])|\n)\s*/) : [part.source.replace(/\s*\n\s*/g, " ")];
    out[out.length - 1] += first;
    out.push(...rest);
  }
  return out;
}
/** A line cut where it may wrap: at spaces outside maths. */
function chunks(line: string, size: number): Piece[] {
  const out: Piece[][] = [[]];
  const say = (text: string) =>
    text.split(/( +)/).forEach((part) => (/^ +$/.test(part) ? out.push([]) : part && out.at(-1)!.push(...scripts(part, size))));
  for (const part of partsOf(line)) {
    if ("text" in part || !typesetterReady()) say("text" in part ? part.text : part.source);
    else out.at(-1)!.push(maths(part.tex, part.display, size));
  }
  return out.filter((c) => c.length).map(row);
}

const GREEK: Record<string, string> = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", omega: "ω", Delta: "Δ", Sigma: "Σ", Omega: "Ω" };
/** Words with their maths as far as letters can show it: θ and 30°. */
const legible = (source: string) =>
  partsOf(source)
    .map((p) => ("text" in p ? p.text.replace(/<br\s*\/?>|\\n(?![a-z])/g, " ") : spoken(p.tex.replace(/\s*\^\s*\{?\s*\\circ\s*\}?/g, "°").replace(/\\([a-zA-Z]+)/g, (all, name: string) => GREEK[name] ?? all + " "))))
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/** The text laid out, wrapped where it would be wider than `most`. */
export function typeset(source: string, size: number, most = Infinity): Laid {
  const lines: Piece[] = [];
  const gap = words(" ", size);
  for (const line of linesOf(source)) {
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
  return { w, h, runs: placed.flatMap((l) => l.runs), plain: source.replace(/<br\s*\/?>|\\n(?![a-z])/g, " ").replace(/[$\\{}]/g, ""), read: legible(source) };
}
