// The whiteboard in words and boxes: what of its elements goes with a message
// (Thing), and what the teacher reads of it. Strokes of handwriting are joined
// into lines with their symbols, so that each has a short name: b3 is a line,
// b3.2 its second symbol. Used on both sides, so nothing of the page is in it.
import { z } from "zod";
import { isTeachers } from "@/lib/plot/hand";
import { across, around, holds, type Box } from "./place";
import type { Mark } from "./pads";

const n = z.number().min(-1e7).max(1e7);
const id = z.string().min(1).max(60);
/** An element of the board, as little of it as says what it is and where. The box is what it covers, turned or not. */
export const Thing = z.object({
  id,
  t: z.string().max(20),
  x: n,
  y: n,
  w: n.min(0),
  h: n.min(0),
  text: z.string().max(4000).optional(),
  /** Its LaTeX is set. */
  maths: z.literal(true).optional(),
  /** Of its letters. */
  size: n.optional(),
  /** It is turned, so places in its text can't be worked out. */
  turned: z.literal(true).optional(),
  color: z.string().max(30).optional(),
  fill: z.string().max(30).optional(),
  /** Where a line goes, one number after the other, from the corner of its box. */
  p: z.array(n).max(60).optional(),
  /** The shape it is the text of. */
  in: id.optional(),
  /** What an arrow is tied to at its start and end. */
  ties: z.tuple([id.nullable(), id.nullable()]).optional(),
  /** The teacher's: which step made it, what that was, and what it is about. */
  group: id.optional(),
  made: z.string().max(200).optional(),
  on: z.array(id).max(200).optional(),
  hidden: z.literal(true).optional(),
});
export type Thing = z.infer<typeof Thing>;

/** What is kept of the teacher's marks beside what the engine knows. */
export type Made = { made: string; on?: string[]; hidden?: number };
/** An element as far as this looks at it. */
type Element = Mark & {
  width: number;
  angle?: number;
  points?: readonly (readonly [number, number])[];
  strokeColor?: string;
  backgroundColor?: string;
  fontSize?: number;
  typeset?: unknown;
  containerId?: string | null;
  groupIds?: readonly string[];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  customData?: Partial<Made>;
};

/** Fewer points with nearly the same way. */
function fewer(points: readonly (readonly [number, number])[], near: number): (readonly [number, number])[] {
  if (points.length < 3) return [...points];
  const [a, b] = [points[0], points.at(-1)!];
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  let [far, at] = [0, 0];
  points.forEach(([x, y], i) => {
    const off = long < 1e-6 ? Math.hypot(x - a[0], y - a[1]) : Math.abs((b[0] - a[0]) * (a[1] - y) - (a[0] - x) * (b[1] - a[1])) / long;
    if (off > far) [far, at] = [off, i];
  });
  if (far <= near) return [a, b];
  return [...fewer(points.slice(0, at + 1), near).slice(0, -1), ...fewer(points.slice(at), near)];
}
/** Smaller strokes are handwriting, of which only the box counts. */
const BIG = 80;

export function thingOf(element: Mark): Thing {
  const e = element as Element;
  const angle = e.angle ?? 0;
  const points = e.points?.length ? e.points : undefined;
  const xs = points ? points.map((p) => p[0]) : [0, e.width];
  const ys = points ? points.map((p) => p[1]) : [0, e.height];
  const [left, top, right, bottom] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
  const turn = (x: number, y: number): [number, number] => {
    const [dx, dy] = [x - cx, y - cy];
    return [e.x + cx + dx * Math.cos(angle) - dy * Math.sin(angle), e.y + cy + dx * Math.sin(angle) + dy * Math.cos(angle)];
  };
  const reach = (points ?? [[left, top], [right, top], [right, bottom], [left, bottom]]).map(([x, y]) => turn(x, y));
  const [x, y] = [Math.min(...reach.map((p) => p[0])), Math.min(...reach.map((p) => p[1]))];
  const [w, h] = [Math.max(...reach.map((p) => p[0])) - x, Math.max(...reach.map((p) => p[1])) - y];
  const long = Math.max(w, h);
  const way = points && (e.type !== "freedraw" || long > BIG) ? fewer(reach, long * 0.04).slice(0, 30) : undefined;
  const { made, on, hidden } = e.customData ?? {};
  const text = e.type === "text" ? (e.typeset ? e.originalText : e.text) : undefined;
  const ties = e.startBinding || e.endBinding ? ([e.startBinding?.elementId ?? null, e.endBinding?.elementId ?? null] as [string | null, string | null]) : undefined;
  return {
    id: e.id,
    t: e.type,
    x: Math.round(x),
    y: Math.round(y),
    w: Math.round(w),
    h: Math.round(h),
    ...(text ? { text: text.slice(0, 4000) } : {}),
    ...(e.typeset ? { maths: true as const } : {}),
    ...(e.type === "text" && e.fontSize ? { size: Math.round(e.fontSize) } : {}),
    ...(angle && !points ? { turned: true as const } : {}),
    ...(e.strokeColor && e.strokeColor !== "$ink" ? { color: e.strokeColor } : {}),
    ...(e.backgroundColor && e.backgroundColor !== "transparent" ? { fill: e.backgroundColor } : {}),
    ...(way ? { p: way.flatMap(([a, b]) => [Math.round(a - x), Math.round(b - y)]) } : {}),
    ...(e.containerId ? { in: e.containerId } : {}),
    ...(ties ? { ties } : {}),
    ...(isTeachers(e) ? { ...(e.groupIds?.[0] ? { group: e.groupIds.at(-1)! } : {}), ...(made ? { made } : {}), ...(on ? { on: on.slice(0, 200) } : {}), ...(hidden !== undefined ? { hidden: true as const } : {}) } : {}),
  };
}

// Items ---------------------------------------------------------------------------------
export type Item = {
  box: Box;
  /** "ink" is handwriting, "drawn" a longer stroke by hand; otherwise the engine's own name, or "made" for the teacher's. */
  kind: string;
  things: Thing[];
  /** What can be named in it: the symbols of a line of handwriting, or the parts of a figure of the teacher's. */
  parts: { box: Box; things: Thing[] }[];
  /** Written in or as it. */
  text?: Thing;
  teachers: boolean;
};
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;
const share = (a0: number, a1: number, b0: number, b1: number) => (Math.min(a1, b1) - Math.max(a0, b0)) / Math.max(1, Math.min(a1 - a0, b1 - b0));
/** Lines that are nearly straight run from one end to the other. */
const straight = (t: Thing) => t.p?.length === 4;

/** Which belong together, as lists. */
function joined<T>(list: T[], together: (a: T, b: T) => boolean): T[][] {
  const group = list.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i])));
  for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) if (root(i) !== root(j) && together(list[i], list[j])) group[Math.max(root(i), root(j))] = Math.min(root(i), root(j));
  const out = new Map<number, T[]>();
  list.forEach((t, i) => out.set(root(i), [...(out.get(root(i)) ?? []), t]));
  return [...out.values()];
}

function lines(ink: Thing[]): Thing[][] {
  const size = Math.max(8, middle(ink.map((t) => Math.max(t.w, t.h))));
  return joined(ink, (a, b) => {
    const beside = Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w);
    const under = Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h);
    // On a line: beside each other at the same height, which a small sign such as − or · shares with the letters around it.
    if (beside > 0 && beside < size * 1.7 && share(a.y, a.y + Math.max(a.h, size * 0.4), b.y, b.y + Math.max(b.h, size * 0.4)) > 0.3) return true;
    // Over each other: an equals sign, and with some distance a dot, or a fraction and its bar.
    const apart = (t: Thing, o: Thing) => (t.w > 3 * t.h && t.w > o.w) || Math.max(t.w, t.h) < size * 0.3;
    return beside <= size * 0.15 && under < size * (apart(a, b) || apart(b, a) ? 0.6 : 0.3);
  });
}
const symbols = (line: Thing[]) =>
  joined(line, (a, b) => {
    // An upright stroke has hardly any width of its own.
    const over = share(a.x - 2, a.x + a.w + 2, b.x - 2, b.x + b.w + 2);
    return over > 0.45 || (over > 0 && (a.w < 4 || b.w < 4));
  })
    .map((things) => ({ things, box: around(things)! }))
    .sort((a, b) => a.box.x - b.box.x);

/** Everything on the board that has a name, in the order it came. The first is b1. */
export function itemsOf(things: readonly Thing[]): Item[] {
  const place = new Map(things.map((t, i) => [t.id, i]));
  const texts = new Map(things.filter((t) => t.in && place.has(t.in)).map((t) => [t.in!, t]));
  const out: Item[] = [];
  const ink: Thing[] = [];
  const made = new Map<string, Thing[]>();
  const strokes = things.filter((t) => t.t === "freedraw" && !isTeachers(t));
  const usual = middle(strokes.map((t) => t.h));
  for (const t of things) {
    if (t.in && place.has(t.in)) continue;
    if (isTeachers(t)) {
      const key = t.group ?? t.id;
      made.set(key, [...(made.get(key) ?? []), t]);
    } else if (t.t === "freedraw") {
      const big = t.h > Math.max(120, usual * 3.5) || (t.w > 160 && (straight(t) || t.w > usual * 12));
      if (big) out.push({ box: t, kind: "drawn", things: [t], parts: [], teachers: false });
      else ink.push(t);
    } else {
      const text = t.t === "text" ? t : texts.get(t.id);
      out.push({ box: t, kind: t.t, things: text && text !== t ? [t, text] : [t], parts: [], text, teachers: false });
    }
  }
  for (const line of lines(ink)) out.push({ box: around(line)!, kind: "ink", things: line, parts: symbols(line), teachers: false });
  for (const group of made.values())
    out.push({ box: around(group)!, kind: "made", things: group, parts: group.length > 2 ? group.map((t) => ({ box: t, things: [t] })) : [], text: group.length === 1 && group[0].t === "text" ? group[0] : undefined, teachers: true });
  return out.sort((a, b) => place.get(a.things[0].id)! - place.get(b.things[0].id)!);
}
export const nameOf = (i: number, part?: number) => `b${i + 1}` + (part === undefined ? "" : `.${part + 1}`);

// In words -------------------------------------------------------------------------------
/** Where the newest picture of the board begins on it, and how many of its pixels a unit takes. */
export type Frame = [x: number, y: number, scale: number];
const MOST_ITEMS = 120;
const MOST_CHARS = 14_000;
const NAMES: Record<string, string> = { $ink: "", $grape: "magenta", $surface: "white", $accent: "in the accent colour" };
const colorName = (color?: string) => (!color ? "" : (NAMES[color.replace(/-\w+$/, "")] ?? (color[1] === "#" ? color.slice(1) : color.replace(/^\$|-\w+$/g, ""))));
const said = (t: Thing) => `“${t.text!.replace(/\s*\n\s*/g, " ⏎ ")}”`;

/** What is on the board, a line for each item. The same board always gives the same text. */
export function describe(things: readonly Thing[], frame?: Frame): string {
  const items = itemsOf(things);
  const all = around(things);
  if (!all) return "";
  const [x0, y0, scale] = frame ?? [all.x, all.y, 1];
  const px = (v: number) => Math.round((v - x0) * scale);
  const py = (v: number) => Math.round((v - y0) * scale);
  const at = (t: Thing, k: number) => `(${px(t.x + t.p![2 * k])}, ${py(t.y + t.p![2 * k + 1])})`;
  const area = ({ x, y, w, h }: Box) => `x ${px(x)}–${px(x + w)}, y ${py(y)}–${py(y + h)}`;
  const owner = new Map(items.flatMap((item, i) => item.things.map((t) => [t.id, i] as const)));
  const partOf = (ids: readonly string[]) => {
    const names = new Set<string>();
    for (const id of ids) {
      const i = owner.get(id);
      if (i === undefined) continue;
      const k = items[i].parts.findIndex((p) => p.things.some((t) => t.id === id));
      const whole = k < 0 || items[i].things.every((t) => ids.includes(t.id));
      names.add(whole ? nameOf(i) : nameOf(i, k));
    }
    return [...names].join(", ");
  };
  /** Other items near a point, the smallest first. */
  const near = (i: number, x: number, y: number) =>
    items.map((o, k) => ({ o, k })).filter(({ o, k }) => k !== i && holds(o.box, { x, y, w: 0, h: 0 }, 18)).sort((a, b) => a.o.box.w * a.o.box.h - b.o.box.w * b.o.box.h)[0]?.k;
  const way = (item: Item, i: number) => {
    const [t] = item.things;
    const count = t.p!.length / 2;
    const closed = Math.hypot(t.p![0] - t.p!.at(-2)!, t.p![1] - t.p!.at(-1)!) < Math.max(t.w, t.h) * 0.15;
    const corners = count > 7 ? `, ${area(t)}` : ` ${closed ? "with corners" : "through"} ${Array.from({ length: closed ? count - 1 : count }, (_, k) => at(t, k)).join(" ")}`;
    const shape = item.kind === "drawn" ? (count === 2 ? "straight line" : closed ? "closed shape" : "curve") : closed && item.kind === "line" ? "closed line" : item.kind;
    const ends = t.ties ? t.ties.map((id) => (id ? owner.get(id) : undefined)) : [near(i, t.x + t.p![0], t.y + t.p![1]), near(i, t.x + t.p!.at(-2)!, t.y + t.p!.at(-1)!)];
    const [from, to] = ends.map((k) => (k === undefined || closed ? undefined : nameOf(k)));
    const through = items.flatMap((o, k) => (k !== i && !ends.includes(k) && (o.kind === "ink" || o.text) && across(t, o.box) ? [nameOf(k)] : []));
    return `${shape}${count === 2 ? ` from ${at(t, 0)} to ${at(t, 1)}` : corners}${from ? `, begins at ${from}` : ""}${to ? `, ${item.kind === "arrow" ? "points to" : "ends at"} ${to}` : ""}${through.length ? `, goes through ${through.slice(0, 4).join(", ")}` : ""}`;
  };
  const list = items.map((item, i) => {
    const [t] = item.things;
    const look = [colorName(t.color), t.fill && !t.p ? `filled ${colorName(t.fill) || "black"}` : ""].filter(Boolean).join(", ");
    const inside = ["rectangle", "ellipse", "diamond", "drawn", "line"].includes(item.kind) && !(t.p && t.p.length < 8) ? items.flatMap((o, k) => (k !== i && !o.teachers && holds(item.box, o.box) ? [nameOf(k)] : [])) : [];
    const ring = inside.length ? `, around ${inside.slice(0, 8).join(", ")}` : "";
    let what: string;
    if (item.kind === "ink") what = `handwriting, ${area(item.box)}${item.parts.length > 1 ? `, ${item.parts.length} symbols: ${item.parts.slice(0, 40).map((p, k) => `.${k + 1} at x ${px(p.box.x)}–${px(p.box.x + p.box.w)}`).join(", ")}` : ""}`;
    else if (item.kind === "made") {
      const about = t.on?.length ? partOf(t.on) : "";
      const parts = item.parts.length ? `, its parts: ${item.things.slice(0, 40).map((p, k) => `.${k + 1} ${p.text ? said(p) : p.t === "rectangle" || p.t === "ellipse" ? p.t : p.p ? `${p.t} ${Array.from({ length: Math.min(6, p.p.length / 2) }, (_, k) => at(p, k)).join(" ")}` : p.t}`).join("; ")}` : "";
      const words = item.parts.length ? "" : item.things.filter((p) => p.text).map(said).join(" ");
      what = `${t.made ?? t.t}${words ? " " + words : ""}${about ? ` on ${about}` : ""}, ${area(item.box)}${parts}${t.hidden ? ", hidden by them" : ""}`;
    } else if (item.kind === "text") what = `typed ${said(t)}, ${area(t)}`;
    else if (t.p) what = `${item.kind === "drawn" ? "drawn by hand: " : ""}${way(item, i)}${ring}${item.text ? `, with ${said(item.text)} on it` : ""}`;
    else what = `${item.kind}, ${area(t)}${item.text ? `, with ${said(item.text)} in it` : ""}${ring}`;
    return `${nameOf(i)}${item.teachers ? " (yours)" : ""}: ${what}${look ? `, ${look}` : ""}`;
  });
  const shown: string[] = [];
  let chars = 0;
  for (const line of list.slice(0, MOST_ITEMS)) {
    chars += line.length + 1;
    if (chars > MOST_CHARS) break;
    shown.push(line);
  }
  if (shown.length < list.length) shown.push(`…and ${list.length - shown.length} more.`);
  return shown.join("\n");
}
