// From what the teacher asked for to elements of the whiteboard: rings, lines
// and arrows around what is there, and words and figures where there is room.
import type { TeachersMark } from "@/lib/draw/hand";
import type { Item, Made, Thing } from "@/lib/draw/board";
import { around, placeFor, pointFrom, type Box, type Side } from "@/lib/draw/place";
import { laid, LINE, wrapped } from "@/lib/draw/text";
import { newId } from "@/lib/plot/state";
import { teachersId } from "@/lib/plot/hand";
import { Invalid } from "./errors";
import type { COLORS, SHAPES } from "./whiteboard-prompt";

type Point = readonly [number, number];
/** Excalifont, by the number the engine has for it. */
const FONT = 5;
const FIGURE = 20;
/** Lines of a note, and of the few words at an arrow. */
const WIDE = { write: 380, arrow: 230 };
const MOST_ACROSS = 1200;

/** The elements of one step, as one group. */
export function pen(color: string, made: Made) {
  const group = "teacher" + newId();
  const base = (type: string) => ({
    id: teachersId(), type, angle: 0, strokeColor: color, backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100,
    roundness: null as object | null, groupIds: [group], seed: Math.floor(Math.random() * 2 ** 31), version: 1, versionNonce: Math.floor(Math.random() * 2 ** 31), isDeleted: false, locked: false, customData: made,
  });
  const as = (element: object) => element as unknown as TeachersMark;
  return {
    box: (type: "rectangle" | "ellipse", { x, y, w, h }: Box, more: object = {}) => as({ ...base(type), ...(type === "rectangle" ? { roundness: { type: 3 } } : {}), x, y, width: w, height: h, ...more }),
    line(type: "line" | "arrow", points: readonly Point[], more: object = {}) {
      const [[x, y]] = points;
      const own = points.map(([a, b]): Point => [a - x, b - y]);
      const reach = (k: 0 | 1) => Math.max(...own.map((p) => p[k])) - Math.min(...own.map((p) => p[k]));
      return as({ ...base(type), x, y, width: reach(0), height: reach(1), points: own, lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead: null, endArrowhead: type === "arrow" ? "arrow" : null, ...(type === "arrow" ? { elbowed: false } : {}), ...more });
    },
    text(source: string, size: number, { x, y }: Pick<Box, "x" | "y">, more: object = {}) {
      const { width, height, typeset } = laid(source, size);
      return as({ ...base("text"), x, y, width, height, text: source, originalText: source, typeset, fontSize: size, fontFamily: FONT, lineHeight: LINE, textAlign: "left", verticalAlign: "top", containerId: null, autoResize: true, ...more });
    },
  };
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1];
/** As large as they write, within reason. */
export function sizeOn(things: readonly Thing[], items: Item[]) {
  const typed = things.filter((t) => t.t === "text" && t.size).map((t) => t.size!);
  const written = items.filter((i) => i.kind === "ink").flatMap((i) => i.parts.map((p) => p.box.h));
  const usual = written.length ? median(written) * 0.8 : typed.length ? median(typed) : 20;
  return Math.round(Math.min(36, Math.max(18, usual)));
}
/** One that nothing of theirs has, so that it is plain whose a mark is. */
export function colorOn(things: readonly Thing[]) {
  const own = things.find((t) => t.made && t.color)?.color;
  if (own) return own;
  const theirs = new Set(things.filter((t) => !t.made).map((t) => t.color?.replace(/-\w+$/, "")));
  return ["$accent", "$purple", "$orange", "$teal"].find((c) => !theirs.has(c)) ?? "$accent";
}
export const colorOf = (name: (typeof COLORS)[number]) => (name === "black" ? "$ink" : name === "magenta" ? "$grape" : "$" + name);

export function ring(box: Box, color: string, made: Made) {
  const { box: draw } = pen(color, made);
  const [px, py] = [Math.max(7, Math.min(16, box.w * 0.16)), Math.max(7, Math.min(16, box.h * 0.2))];
  const out = { x: box.x - px, y: box.y - py, w: box.w + 2 * px, h: box.h + 2 * py };
  // An ellipse around something long would cut its ends off, or be far too high.
  return Math.max(out.w / out.h, out.h / out.w) > 2.6 ? draw("rectangle", out) : draw("ellipse", { x: out.x - out.w * 0.06, y: out.y - out.h * 0.06, w: out.w * 1.12, h: out.h * 1.12 });
}
export const under = (box: Box, color: string, made: Made) => pen(color, made).line("line", [[box.x - 3, box.y + box.h + 5], [box.x + box.w + 3, box.y + box.h + 4]], { strokeWidth: 3 });
export const strike = (box: Box, color: string, made: Made) =>
  pen(color, made).line("line", box.w > box.h * 2.2 ? [[box.x - 5, box.y + box.h * 0.62], [box.x + box.w + 5, box.y + box.h * 0.38]] : [[box.x - 4, box.y + box.h + 4], [box.x + box.w + 4, box.y - 4]], { strokeWidth: 3 });

export function arrow(to: Box, words: string | undefined, from: Box | undefined, { color, size, made, things, seen }: { color: string; size: number; made: Made; things: readonly Thing[]; seen?: Box }) {
  const draw = pen(color, made);
  const source = words && wrapped(words, size, WIDE.arrow * (size / 20));
  const { width, height } = source ? laid(source, size) : { width: 0, height: 0 };
  // Between two things the words stand beside the arrow.
  if (from) {
    const { arrow } = pointFrom(from, to, things, seen, from);
    const line = draw.line("arrow", arrow);
    if (!source) return [line];
    const [mx, my] = [(arrow[0][0] + arrow[1][0]) / 2, (arrow[0][1] + arrow[1][1]) / 2];
    const at = placeFor({ w: width, h: height }, "above", { x: mx - width / 2, y: my, w: width, h: 1 }, [...things, { ...box(arrow), t: "arrow", p: [arrow[0][0] - box(arrow).x, arrow[0][1] - box(arrow).y, arrow[1][0] - box(arrow).x, arrow[1][1] - box(arrow).y] }], seen)!;
    return [line, draw.text(source, size, at)];
  }
  const { box: at, arrow } = pointFrom({ w: width, h: height }, to, things, seen);
  return [draw.line("arrow", arrow), ...(source ? [draw.text(source, size, at)] : [])];
}
const box = (points: readonly Point[]) => around(points.map(([x, y]) => ({ x, y, w: 0, h: 0 })))!;

type Room = { place?: Side; of?: Box; things: readonly Thing[]; seen?: Box };
const roomFor = (size: Pick<Box, "w" | "h">, { place = "free", of, things, seen }: Room, name = "") => {
  const at = placeFor(size, place, of, things, seen);
  if (!at) throw new Invalid(`there is no room in ${name} for it. Put it beside, or make it smaller`);
  return at;
};
export function note(words: string, size: number, color: string, made: Made, room: Room, name?: string) {
  const most = room.place === "in" && room.of ? Math.min(WIDE.write, room.of.w - 24) : WIDE.write * (size / 20);
  const source = wrapped(words, size, Math.max(60, most));
  const { width, height } = laid(source, size);
  return pen(color, made).text(source, size, roomFor({ w: width, h: height }, room, name));
}

export type Shape = { kind: (typeof SHAPES)[number]; points: Point[]; text?: string; color?: (typeof COLORS)[number]; dashed?: boolean; filled?: boolean };
/** A figure in its own coordinates, put where there is room for all of it. */
export function figure(shapes: Shape[], color: string, made: Made, room: Room, name?: string): TeachersMark[] {
  const draw = pen(color, made);
  const all = around(shapes.flatMap((s) => s.points.map(([x, y]) => ({ x, y, w: 0, h: 0 }))))!;
  const k = Math.min(1, MOST_ACROSS / Math.max(all.w, all.h, 1));
  const marks = shapes.map((shape) => {
    const points = shape.points.map(([x, y]): Point => [x * k, y * k]);
    const own = shape.color ? colorOf(shape.color) : color;
    const look = { strokeColor: own, ...(shape.dashed ? { strokeStyle: "dashed" } : {}), ...(shape.filled ? { backgroundColor: own + "-soft" } : {}) };
    const [[x, y]] = points;
    if (shape.kind === "text") {
      if (!shape.text) throw new Invalid("a text needs its text");
      const { width, height } = laid(shape.text, FIGURE);
      return draw.text(shape.text, FIGURE, { x: x - width / 2, y: y - height / 2 }, { strokeColor: own });
    }
    if (shape.kind === "dot") return draw.box("ellipse", { x: x - 4, y: y - 4, w: 8, h: 8 }, { strokeColor: own, backgroundColor: own, roughness: 0 });
    if (points.length < 2) throw new Invalid(`a ${shape.kind} needs two points or more`);
    if (shape.kind === "rectangle" || shape.kind === "ellipse") {
      const { x, y, w, h } = box(points);
      if (w < 1 || h < 1) throw new Invalid(`the two corners of a ${shape.kind} have to be apart both ways`);
      return draw.box(shape.kind, { x, y, w, h }, { ...look, roundness: null });
    }
    if (box(points).w + box(points).h < 1) throw new Invalid(`the points of a ${shape.kind} have to be apart`);
    return draw.line(shape.kind === "arrow" ? "arrow" : "line", points, { ...look, roundness: shape.kind === "curve" ? { type: 2 } : null });
  });
  const reach = around(marks.map(reachOf))!;
  const at = roomFor(reach, room, name);
  return marks.map((m) => ({ ...m, x: m.x + at.x - reach.x, y: m.y + at.y - reach.y }));
}
function reachOf(m: TeachersMark): Box {
  const { points, width } = m as TeachersMark & { points?: Point[]; width: number };
  if (!points) return { x: m.x, y: m.y, w: width, h: m.height };
  const { x, y, w, h } = box(points);
  return { x: m.x + x, y: m.y + y, w, h };
}
