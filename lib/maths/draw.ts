// Draws a set formula on a canvas, as paths: as sharp at any size and turn, and
// the same everywhere, with no font to wait for.
import type { Formula } from "./formula";
import { HAND } from "./hand";

type Paths = { fill?: Path2D; bold?: Path2D; strokes: [number, Path2D][]; shapes: [number, Path2D][] };
const outlines = new Map<number, Path2D>();
const outline = (code: number) => {
  let path = outlines.get(code);
  if (!path && HAND[code]) outlines.set(code, (path = new Path2D(HAND[code][2])));
  return path;
};
/** All the letters as one path, so that they are painted at once. */
function together(letters: number[] | undefined) {
  if (!letters?.length) return undefined;
  const all = new Path2D();
  for (let i = 0; i < letters.length; i += 4) {
    const [code, x, y, size] = letters.slice(i, i + 4);
    const path = outline(code);
    if (path) all.addPath(path, new DOMMatrix([size / 1000, 0, 0, size / 1000, x, y]));
  }
  return all;
}
const made = new WeakMap<Formula, Paths>();
function pathsOf(formula: Formula): Paths {
  let paths = made.get(formula);
  if (!paths) {
    const each = (list: [number, string][] = []) => list.map(([width, d]): [number, Path2D] => [width, new Path2D(d)]);
    paths = { fill: together(formula.letters), bold: together(formula.bold), strokes: each(formula.strokes), shapes: each(formula.shapes) };
    made.set(formula, paths);
  }
  return paths;
}

/** How much thicker a bold letter is, all round. */
const BOLD = 48;
/** From its left, on the foot of the line, in the colour that the canvas fills with. */
export function paintFormula(context: CanvasRenderingContext2D, formula: Formula, x: number, y: number, size: number) {
  const { fill, bold, strokes, shapes } = pathsOf(formula);
  context.save();
  context.translate(x, y);
  context.scale(size / 1000, size / 1000);
  context.strokeStyle = context.fillStyle;
  context.lineCap = context.lineJoin = "round";
  context.setLineDash([]);
  const both = (path: Path2D, width: number) => {
    context.fill(path);
    context.lineWidth = width;
    if (width) context.stroke(path);
  };
  if (fill) context.fill(fill);
  if (bold) both(bold, BOLD);
  for (const [width, path] of shapes) both(path, width);
  for (const [width, path] of strokes) {
    context.lineWidth = width;
    context.stroke(path);
  }
  context.restore();
}
