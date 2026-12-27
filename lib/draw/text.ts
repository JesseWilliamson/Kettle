// Text for the whiteboard laid out without a browser, in the handwriting: how
// large it is, where it wraps, how its LaTeX is set, and where a part of it is.
// After loadTypesetter() when there is maths in it (lib/maths/load.ts).
import { holdsMaths, partsOf } from "@/lib/maths/find";
import { HAND } from "@/lib/maths/hand";
import { heightOf, layLines, type Typeset } from "@/lib/maths/lines";
import { setFormula } from "@/lib/maths/load";
import { widthOf } from "@/lib/sketch/font";
import type { Thing } from "./board";
import { around, type Box } from "./place";

export const LINE = 1.25;
/** How far the foot of its letters is below the top of a line, in thousandths of their size. */
const FOOT = 881;
const lay = (source: string, most?: number) => layLines(source, (tex, display) => setFormula(tex, display), { measure: (words) => widthOf(words, 1000), up: FOOT, down: LINE * 1000 - FOOT }, most);

/** Throws a Mistake when its LaTeX can't be set. */
export function laid(source: string, size: number): { width: number; height: number; typeset: Typeset | null } {
  for (const part of partsOf(source)) if ("tex" in part) setFormula(part.tex, part.display);
  const typeset = holdsMaths(source) ? lay(source) : undefined;
  if (typeset) return { width: (typeset.w * size) / 1000, height: (heightOf(typeset) * size) / 1000, typeset };
  const lines = source.split("\n");
  return { width: Math.max(...lines.map((l) => widthOf(l, size))), height: lines.length * size * LINE, typeset: null };
}

/** With line ends where it would be wider than that, but never within a formula. */
export function wrapped(source: string, size: number, most: number): string {
  let w = 0;
  let out = "";
  const put = (piece: string, wide: number) => {
    if (w && w + wide > most) {
      out = out.replace(/ +$/, "") + "\n";
      w = 0;
      if (!piece.trim()) return;
    }
    out += piece;
    w += wide;
  };
  for (const part of partsOf(source)) {
    if ("tex" in part) put(part.source, (setFormula(part.tex, part.display).w * size) / 1000);
    else
      for (const piece of part.text.split(/(\n| +)/)) {
        if (piece === "\n") [out, w] = [out + "\n", 0];
        else if (piece) put(piece, widthOf(piece, size));
      }
  }
  return out;
}

/** Where a few characters of a text are, or a part of one of its formulas. Undefined when they aren't in it. */
export function partIn(thing: Thing, wanted: string): Box | undefined {
  const { text = "", size = 20 } = thing;
  if (thing.turned) return;
  const plain = wanted.trim().replace(/^\$+|\$+$/g, "").trim();
  if (!plain) return;
  if (!thing.maths) {
    const lines = text.split("\n");
    const i = lines.findIndex((l) => l.includes(plain));
    if (i < 0) return;
    const high = thing.h / lines.length;
    // Text of the older fonts is wider or narrower than the handwriting.
    const k = thing.w / Math.max(1, ...lines.map((l) => widthOf(l, size)));
    const before = lines[i].slice(0, lines[i].indexOf(plain));
    return { x: thing.x + widthOf(before, size) * k, y: thing.y + i * high, w: widthOf(plain, size) * k, h: high };
  }
  const set = lay(text) && lay(text, lay(text)!.w <= (thing.w / size) * 1000 + 5 ? undefined : (thing.w / size) * 1000);
  if (!set) return;
  let codes: number[] | undefined;
  try {
    const { letters = [] } = setFormula(plain, false);
    codes = letters.filter((_, i) => i % 4 === 0);
  } catch {
    // It isn't LaTeX by itself.
  }
  const unit = size / 1000;
  let top = 0;
  for (const line of set.lines) {
    const foot = top + line.up;
    for (const part of line.parts) {
      if ("text" in part) {
        const at = part.text.indexOf(plain);
        if (at >= 0) return { x: thing.x + (part.x + widthOf(part.text.slice(0, at), 1000)) * unit, y: thing.y + (foot - 700) * unit, w: widthOf(plain, 1000) * unit, h: 800 * unit };
        continue;
      }
      const { letters = [] } = part.formula;
      const count = letters.length / 4;
      if (!codes?.length) continue;
      for (let i = 0; i + codes.length <= count; i++) {
        if (!codes.every((code, k) => letters[4 * (i + k)] === code)) continue;
        const boxes = codes.map((code, k): Box => {
          const [, x, y, s] = letters.slice(4 * (i + k), 4 * (i + k) + 4);
          const [, [left, bottom, right, high]] = HAND[code];
          return { x: x + (left * s) / 1000, y: y - (high * s) / 1000, w: ((right - left) * s) / 1000, h: ((high - bottom) * s) / 1000 };
        });
        const { x, y, w, h } = around(boxes)!;
        return { x: thing.x + (part.x + x) * unit, y: thing.y + (foot + y) * unit, w: w * unit, h: h * unit };
      }
    }
    top += line.up + line.down;
  }
}
