// Lines of words and formulas, set: what a text on the drawing pad carries
// beside its source, so that it can be drawn, moved and scaled without a
// typesetter. All lengths are in thousandths of the size of its letters.
import { z } from "zod";
import { Mistake } from "@/lib/diagram/expression";
import { partsOf } from "./find";
import { Formula } from "./formula";

const n = z.number().min(-1e6).max(1e6);
/** `nth`: which of the formulas in the source it is. */
const Part = z.union([z.object({ x: n, text: z.string().max(10_000) }), z.object({ x: n, nth: n, formula: Formula })]);
export const Typeset = z.object({ w: n, lines: z.array(z.object({ w: n, up: n, down: n, parts: z.array(Part).max(400) })).max(400) });
export type Typeset = z.infer<typeof Typeset>;
type Line = Typeset["lines"][number];

/** One formula by itself. */
export const alone = (formula: Formula): Typeset => ({ w: formula.w, lines: [{ w: formula.w, up: formula.up, down: formula.down, parts: [{ x: 0, nth: 0, formula }] }] });
export const heightOf = (set: Typeset) => set.lines.reduce((t, l) => t + l.up + l.down, 0);
/** The formulas in it by their place in the source, to lay it out again without the typesetter. */
export const formulasIn = (set: Typeset) => new Map(set.lines.flatMap((l) => l.parts.flatMap((p) => ("formula" in p ? [[p.nth, p.formula] as const] : []))));

type Hand = {
  /** How wide words are, in thousandths of their size. */
  measure: (words: string) => number;
  /** Of a line with words only, over and under the foot of its letters. */
  up: number;
  down: number;
};
/** Around what is higher or deeper than letters. */
const AIR = 110;

/**
 * The source set in lines, wrapped where they would be wider than `most`. A
 * formula that can't be set stays as it was typed; when none can, there is
 * nothing to set and this gives undefined.
 */
export function layLines(source: string, set: (tex: string, display: boolean, nth: number) => Formula | undefined, hand: Hand, most = Infinity): Typeset | undefined {
  let nth = 0;
  let any = false;
  type Piece = { w: number; text: string } | { w: number; nth: number; formula: Formula };
  const lines: Piece[][] = [[]];
  let w = 0;
  const wrap = () => {
    // The space at which it wraps isn't on either line.
    const last = lines.at(-1)!.at(-1);
    if (last && "text" in last && !last.text.trim()) lines.at(-1)!.pop();
    lines.push([]);
    w = 0;
  };
  const put = (piece: Piece) => {
    if (w && w + piece.w > most + 1) {
      wrap();
      if ("text" in piece && !piece.text.trim()) return;
    }
    lines.at(-1)!.push(piece);
    w += piece.w;
  };
  const say = (text: string) => {
    text.split("\n").forEach((line, i) => {
      if (i) {
        lines.push([]);
        w = 0;
      }
      for (const word of line.split(/( +)/)) {
        if (!word) continue;
        const long = hand.measure(word);
        if (long <= most) put({ w: long, text: word });
        else for (const letter of word) put({ w: hand.measure(letter), text: letter });
      }
    });
  };
  for (const part of partsOf(source)) {
    if ("text" in part) {
      say(part.text);
      continue;
    }
    let formula: Formula | undefined;
    try {
      formula = set(part.tex, part.display, nth);
    } catch (e) {
      if (!(e instanceof Mistake)) throw e;
    }
    if (formula) {
      any = true;
      put({ w: formula.w, nth, formula });
    } else say(part.source);
    nth++;
  }
  if (!any) return undefined;
  const done = lines.map((pieces): Line => {
    const line: Line = { w: 0, up: hand.up, down: hand.down, parts: [] };
    for (const p of pieces) {
      const last = line.parts.at(-1);
      const x = Math.round(line.w);
      if ("formula" in p) {
        line.parts.push({ x, nth: p.nth, formula: p.formula });
        line.up = Math.max(line.up, p.formula.up + AIR);
        line.down = Math.max(line.down, p.formula.down + AIR);
      } else if (last && "text" in last) last.text += p.text;
      else line.parts.push({ x, text: p.text });
      line.w += p.w;
    }
    return { ...line, w: Math.round(line.w), up: Math.round(line.up), down: Math.round(line.down) };
  });
  return { w: Math.max(...done.map((l) => l.w)), lines: done };
}
