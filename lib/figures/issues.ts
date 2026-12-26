// What is hard to read in a drawing, found from where its words, lines and dots
// ended up. It only looks: nothing is changed or refused because of it.
import { through, type Line, type Rect, type Word } from "@/lib/diagram/labels";
import { placedAt, type Seen } from "@/lib/diagram/lay";
import type { Model, State } from "@/lib/diagram/model";
import { typeset } from "@/lib/diagram/text";
import { layoutIn, LEAST_SCALE, type Mark, type Picture } from "@/lib/schema/sketch";
import { roomOf, type LaidOut, type Placed } from "@/lib/sketch/lay";
import type { Style } from "./style";

export const KINDS = {
  touching: "Words run into each other",
  struck: "A line goes through words",
  dot: "Words on a dot",
  cut: "Cut off at the edge",
  out: "No room for a label",
  small: "Too small to read",
  code: "Code shows instead of words",
  wide: "Too wide for a phone",
  room: "Most of the room is empty",
} as const;
export type Kind = keyof typeof KINDS;
export type Issue = {
  kind: Kind;
  /** The words it is about, or how much. */
  what: string;
  /** Where, in the drawing's own pixels. */
  at?: Rect;
  /** How its controls are set there, if not as it starts: in words, and for the model. */
  when?: string;
  state?: State;
};

/** The room a reply has for a drawing on a computer, and on a phone 340 px wide. */
export const ROOM = { wide: 680, narrow: 308 } as const;
export type Layout = keyof typeof ROOM;
/** Smaller than this is hard to read. */
const SMALLEST = 10;

const said = (w: { text: string }) => `“${w.text.length > 32 ? w.text.slice(0, 30) + "…" : w.text}”`;
const both = (a: Rect, b: Rect): Rect => {
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
/** The letters themselves, without the air above and below them. */
const letters = (w: Word): Rect => ({ x: w.x + 1, y: w.y + w.size * 0.17, w: Math.max(1, w.w - 2), h: Math.max(1, w.h - w.size * 0.34) });
/** LaTeX, Markdown, escapes and entities that somebody was meant not to see. */
const CODE = /\\["'\\]?|\$[^\d\s]|\*\*|[_^]\{|&(?:[a-z]+|#\d+);|<\/?[a-z]+\s*\/?>/i;
export const showsCode = (text: string) => CODE.test(text);

function clashes({ words, lines, dots }: Placed): Issue[] {
  const out: Issue[] = [];
  const boxes = words.map(letters);
  for (const [i, a] of boxes.entries())
    for (let k = i + 1; k < boxes.length; k++) {
      const b = boxes[k];
      const across = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const down = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      const beside = down > 0.55 * Math.min(a.h, b.h) && across > -0.32 * Math.max(words[i].size, words[k].size);
      if ((across > 2 && down > 2) || beside) out.push({ kind: "touching", what: `${said(words[i])} and ${said(words[k])}`, at: both(words[i], words[k]) });
    }
  for (const [i, box] of boxes.entries()) {
    // Across the letters, not only past their edge.
    const inner = { x: box.x + 2, y: box.y + 1, w: Math.max(1, box.w - 4), h: Math.max(1, box.h - 2) };
    if (lines.some((l) => through(l, inner) > 0.6 * Math.min(inner.h, inner.w))) out.push({ kind: "struck", what: said(words[i]), at: words[i] });
    const under = dots.find((d) => Math.min(box.x + box.w, d.x + d.r) - Math.max(box.x, d.x - d.r) > 0.5 * d.r && Math.min(box.y + box.h, d.y + d.r) - Math.max(box.y, d.y - d.r) > 0.5 * d.r);
    if (under) out.push({ kind: "dot", what: said(words[i]), at: words[i] });
    if (showsCode(words[i].text)) out.push({ kind: "code", what: said(words[i]), at: words[i] });
  }
  return out;
}
const leftOut = (labels: string[]): Issue[] => labels.map((text) => ({ kind: "out", what: said({ text }) }));

/** The picture of the two that a reply shows there. */
export const shownOf = (pictures: Record<Layout, Picture>, layout: Layout) => pictures[layoutIn(ROOM[layout], pictures.wide)];
/** How big a picture is shown in a reply: as big as it is, or as small as it can be read. */
export const shownAt = (picture: Picture, layout: Layout) => Math.max(LEAST_SCALE, Math.min(1, ROOM[layout] / picture.w));

/** About a still picture. `hope` is the size it was laid out for. */
function inPicture(picture: Picture, placed: Placed, layout: Layout, hope: { width: number; height: number }): Issue[] {
  const out = clashes(placed);
  const scale = shownAt(picture, layout);
  const least = placed.words.reduce<Word | undefined>((a, b) => (a && a.size <= b.size ? a : b), undefined);
  if (least && least.size * scale < SMALLEST) out.push({ kind: "small", what: `${said(least)} is ${Math.round(least.size * scale)} px high`, at: least });
  if (layout === "narrow" && picture.w * scale > ROOM.narrow * 1.02) out.push({ kind: "wide", what: `${Math.round(picture.w * scale)} px, so it scrolls sideways` });
  // A small sketch is fine. One that is high and thin was meant to be bigger.
  if (layout === "wide" && picture.h > hope.height * 0.7 && picture.w < hope.width * 0.38) out.push({ kind: "room", what: `It takes ${Math.round((100 * picture.w) / hope.width)} % of the width` });
  return out;
}
export const sketchIssues = (laid: LaidOut, layout: Layout, look: Style["sketch"]): Issue[] => [
  ...inPicture(laid.picture, laid.placed, layout, { width: look.width, height: look.height }),
  ...leftOut(laid.crowded),
];
export const boxIssues = (picture: Picture, layout: Layout): Issue[] => inPicture(picture, placedIn(picture), layout, { width: Infinity, height: Infinity });

/** Read back from a picture, whose words are in pieces and whose lines may be covered. */
function placedIn({ marks }: Picture): Placed {
  type Piece = Word & { end: number };
  const words: Piece[] = [];
  let open: Piece | undefined;
  for (const [i, m] of marks.entries()) {
    if (m.type !== "text" && m.type !== "maths") continue;
    const [w, h] = roomOf(m);
    const [across, high] = m.turn ? [h, w] : [w, h];
    const text = m.type === "text" ? m.text : "…";
    const box = { x: m.x - across / 2, y: m.y - high / 2, w: across, h: high };
    // Pieces of one label follow each other: along the line, or on the next.
    const on = open && !m.turn && Math.abs(open.y + open.h / 2 - m.y) < m.size * 0.6 && box.x >= open.x + open.w - 2 && box.x - (open.x + open.w) < m.size * 0.5;
    const under = open && !m.turn && Math.abs(open.x + open.w / 2 - m.x) < 2 && box.y - (open.y + open.h) < m.size * 0.3 && box.y > open.y;
    if (open && (on || under)) Object.assign(open, both(open, box), { text: open.text + " " + text, end: i });
    else words.push((open = { ...box, text, size: m.size, end: i }));
  }
  const inside = (a: Rect, b: Rect) => a.x >= b.x - 2 && a.y >= b.y - 2 && a.x + a.w <= b.x + b.w + 2 && a.y + a.h <= b.y + b.h + 2;
  const linesOf = (m: Mark): Line[] => {
    if (m.type !== "path" || m.close) return [];
    const out: Line[] = [];
    for (let k = 2; k < m.points.length; k += 2) out.push([m.points[k - 2], m.points[k - 1], m.points[k], m.points[k + 1]]);
    return out;
  };
  // What something filled lies on can't be seen there: a label on a line has the paper's colour behind it.
  const covers = marks.map((m, i) => ({ m, i })).filter(({ m }) => m.type !== "text" && m.type !== "maths" && m.fill && (m.type !== "path" || m.close));
  const boxOf = (m: Mark): Rect => {
    if (m.type !== "path") return m as Rect;
    const [xs, ys] = [m.points.filter((_, k) => k % 2 === 0), m.points.filter((_, k) => k % 2)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
  const cuts: Line[] = [];
  for (const w of words) {
    const from = covers.findLast(({ m }) => inside(letters(w), boxOf(m)))?.i ?? -1;
    const box = letters(w);
    for (const [i, m] of marks.entries()) if (i > from) for (const l of linesOf(m)) if (through(l, box) > 0) cuts.push(l);
  }
  return { words, lines: cuts, dots: [] };
}

const written = (v: number) => String(Number(v.toPrecision(4))).replace("-", "−");
/** Words outside the drawing itself: its title, its notes, and at its controls. */
function around(model: Model, title: string): Issue[] {
  const { alt, controls } = model.diagram;
  const words = [title, alt, ...controls.flatMap((c) => [c.label ?? "", ...(c.options ?? [])]).map((text) => typeset(text).plain), ...model.evaluate(model.start).notes.map((n) => n?.plain ?? "")];
  return words.filter(showsCode).map((text) => ({ kind: "code", what: said({ text }) }));
}
/** The border of the card an interactive one is in. */
const EDGE = 2;
/** An interactive one at how it starts, and with each control at its ends and in the middle. `size` is what the places are measured in. */
export function liveIssues(model: Model, layout: Layout, live: Style["live"], title = "", seen?: Seen): { size: { w: number; h: number }; issues: Issue[] } {
  const { controls } = model.diagram;
  const states: { state: State; when?: string }[] = [
    { state: model.start },
    ...controls.flatMap((c) => [c.min, (c.min + c.max) / 2, c.max].map((v) => (c.kind === "slider" ? c.min + Math.round((v - c.min) / c.step) * c.step : Math.round(v))).map((v) => ({ state: { ...model.start, [c.name]: v }, when: `${c.name} = ${c.kind === "choice" ? (c.options?.[v] ?? v) : written(v)}` }))),
  ];
  const at = (state: State) => placedAt(model, state, ROOM[layout] - EDGE, live, seen);
  const { width: w, height: h } = at(model.start).view;
  const issues = around(model, title);
  for (const { state, when } of states) {
    const placed = at(state);
    const found = [...clashes(placed), ...leftOut(placed.left)];
    for (const word of placed.words) if (word.x < -2 || word.x + word.w > w + 2 || word.y < -3 || word.y + word.h > h + 3) found.push({ kind: "cut", what: said(word), at: word });
    if (!when) {
      const used = [...placed.words, ...placed.dots.map((d) => ({ x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r })), ...[...placed.lines, ...placed.edges].map(([a, b, c, d]) => ({ x: Math.min(a, c), y: Math.min(b, d), w: Math.abs(a - c), h: Math.abs(b - d) }))].reduce<Rect | undefined>((all, r) => (all ? both(all, r) : r), undefined);
      const share = (from: number, size: number, most: number) => Math.max(0, Math.min(most, from + size) - Math.max(0, from)) / most;
      const [across, down] = used ? [share(used.x, used.w, w), share(used.y, used.h, h)] : [0, 0];
      if (across < 0.55 || down < 0.5) found.push({ kind: "room", what: across < 0.55 ? `It takes ${Math.round(100 * across)} % of the width` : `It takes ${Math.round(100 * down)} % of the height` });
    }
    // Said once, for the first setting it is seen with.
    for (const issue of found) if (!issues.some((i) => isSame(i, issue))) issues.push(when ? { ...issue, when, state } : issue);
  }
  if (live.number < SMALLEST && model.diagram.view.axes) issues.push({ kind: "small", what: `The numbers on the axes are ${live.number} px high` });
  return { size: { w, h }, issues };
}
export const isSame = (a: Issue, b: Issue) => a.kind === b.kind && a.what === b.what;
