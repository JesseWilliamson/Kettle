// Mermaid drawn as a sketch (cloud/SKETCHES.md). Mermaid 13 reads and lays out
// without a browser, so all of it happens here: what the teacher wrote never
// reaches one. Its drawing is plain shapes and words, and only those are taken
// from it, by position. Scripts, links, styles and HTML have no way through.
import { absolutize, normalize, parsePath } from "path-data-parser";
import { parseFragment } from "parse5";
import type { InitializeConfig, Mermaid, MermaidPlugin } from "mermaid";
import { Mistake } from "@/lib/diagram/expression";
import { Problems } from "@/lib/diagram/model";
import { fillName, parts, strokeName } from "@/lib/draw/palette";
import { style, type Style } from "@/lib/figures/style";
import type { Mark, Picture } from "@/lib/schema/sketch";
import { MATHS, partsOf } from "@/lib/maths/find";
import { loadTypesetter, setFormula } from "@/lib/maths/load";
import { HAND, widthOf } from "@/lib/sketch/font";
import { tooWide, type Pictures } from "@/lib/sketch/check";
import { framed, roomOf, wordMarks } from "@/lib/sketch/lay";
import { typeset } from "@/lib/sketch/text";

export const LIMITS = Object.freeze({ source: 5000, maxNodes: 40, maxEdges: 60, maxDepth: 4 });
/** Kinds that come out well in the hand; the others are charts, which draw_sketch and the calculator are for. */
const KINDS = /^(flowchart|graph|swimlane|swimlane-beta|sequenceDiagram|stateDiagram|stateDiagram-v2|classDiagram|classDiagram-v2|erDiagram|mindmap|timeline)$/;
const NAMES = "flowchart, swimlane, sequenceDiagram, stateDiagram-v2, classDiagram, erDiagram, mindmap or timeline";

let made: Promise<Mermaid> | undefined;
/** Large, so loaded with the first one. */
const load = () =>
  (made ??= import("mermaid").then(async (m) => {
    const mermaid = m.createMermaid();
    await mermaid.registerPlugins([maths]);
    return mermaid;
  }));

/** Maths that can't be set, and where it is. */
class Unset extends Error {
  constructor(
    readonly mistake: Mistake,
    readonly source: string,
  ) {
    super(mistake.message);
  }
}
const setIn = (source: string) => {
  const [part] = partsOf(source);
  if (!part || "text" in part) return undefined;
  try {
    return setFormula(part.tex, part.display);
  } catch (e) {
    throw e instanceof Mistake ? new Unset(e, source) : e;
  }
};
/**
 * Mermaid leaves room for a formula as big as it is, and puts a rectangle there
 * that names it; `convert` finds it by that.
 */
const maths: MermaidPlugin = {
  kind: "extension",
  id: "learnbetter-maths",
  inline: [
    {
      pattern: new RegExp(MATHS.source),
      box(source, { font: { size } }) {
        const formula = setIn(source);
        if (!formula) return undefined;
        const air = size * 0.1;
        const [width, up, down] = [(formula.w * size) / 1000, (formula.up * size) / 1000 + air, (formula.down * size) / 1000 + air];
        return { width, height: up + down, baseline: up, node: { tag: "rect", attrs: { width, height: up + down, class: MATHS_HERE, "data-id": source } } };
      },
    },
  ],
};
const MATHS_HERE = "learnbetter-maths";

type Size = { text: number; width: number };
const sizes = (look: Style["boxes"]) => ({
  wide: { text: look.text, width: 600 },
  narrow: { text: look.phoneText, width: 330 },
});
const config = (size: "wide" | "narrow", look: Style["boxes"]): InitializeConfig => {
  const [{ text }, narrow] = [sizes(look)[size], size === "narrow"];
  /** On a phone everything is closer together, by as much as it usually is. */
  const room = (value: number, phone: number, usual: number) => (narrow ? Math.round((value * phone) / usual) : value);
  const around = { nodeSpacing: room(look.beside, 22, 36), rankSpacing: room(look.below, 34, 46), padding: room(look.padding, 9, 13), wrappingWidth: room(look.wrap, 96, 170) };
  return {
    startOnLoad: false,
    securityLevel: "strict",
    deterministic: true,
    theme: "base",
    look: "classic",
    fontTables: [HAND],
    fontFamily: "Excalifont",
    fontSize: text,
    themeVariables: { fontSize: text + "px", fontFamily: "Excalifont" },
    limits: LIMITS,
    flowchart: { ...around, minNodeWidth: narrow ? 56 : 80, htmlLabels: false },
    state: around,
    class: around,
    er: { ...around, rankSpacing: 80, minEntityWidth: 60, entityPadding: narrow ? 8 : 12 },
    mindmap: { padding: narrow ? 8 : 12, maxNodeWidth: narrow ? 100 : 170 },
    sequence: { mirrorActors: false, wrap: narrow, width: narrow ? 98 : 120, height: 44, actorMargin: narrow ? 24 : 56, messageFontSize: text, actorFontSize: text, noteFontSize: text, diagramMarginX: 8, diagramMarginY: 8, boxTextMargin: 4 },
    timeline: { disableMulticolor: false },
  } as InitializeConfig;
};

/** What is wrong with it, in the lines of what was written. */
function problemsOf(e: unknown, source: string): string[] {
  const unset = e instanceof Unset ? e : (e as { cause?: unknown }).cause;
  if (unset instanceof Unset) {
    // All that are wrong, not only the first that was met.
    const wrong = source.split("\n").flatMap((line, i) =>
      partsOf(line).flatMap((part) => {
        if ("text" in part) return [];
        try {
          setIn(part.source);
          return [];
        } catch (e) {
          return [`line ${i + 1}, “${part.source.slice(0, 60)}”: ${(e as Error).message}`];
        }
      }),
    );
    return wrong.length ? wrong.slice(0, 8) : [`“${unset.source.slice(0, 60)}”: ${unset.message}`];
  }
  const { diagnostics, message, shortMessage, line, code } = e as { diagnostics?: { severity: string; message: string; range?: { start: number }; expected?: string[] }[]; message?: string; shortMessage?: string; line?: number; code?: string };
  if (!code) {
    console.error("mermaid", e);
    return ["It can’t be laid out. Write it more simply."];
  }
  const lines = source.split("\n");
  const at = (n: number | undefined, what: string) => (n ? `line ${n}, “${(lines[n - 1] ?? "").trim().slice(0, 60)}”: ${what}` : what);
  const found = (diagnostics ?? []).filter((d) => d.severity === "error").map((d) => at(d.range && source.slice(0, d.range.start).split("\n").length, d.message));
  return found.length ? [...new Set(found)].slice(0, 8) : [at(line, shortMessage ?? message ?? "It can’t be read.")];
}

/** What the first line of a source says it is, if it is Mermaid. */
export const kindOf = (source: string) => {
  const first = source.split("\n").find((l) => l.trim() && !l.trim().startsWith("%%"));
  const kind = /^\s*([\w-]+)/.exec(first ?? "")?.[1] ?? "";
  return KINDS.test(kind) ? kind : undefined;
};
/** Refused before Mermaid sees it, and `swimlane` spelled as Mermaid does. */
function prepared(source: string): string {
  if (source.length > LIMITS.source) throw new Problems([`It has ${source.length} characters; keep it to ${LIMITS.source}.`]);
  if (/^\s*---/.test(source) || /%%\s*\{/.test(source)) throw new Problems(["Leave out front matter and %%{init}%%: the app chooses the look."]);
  const lines = source.split("\n");
  const first = lines.findIndex((l) => l.trim() && !l.trim().startsWith("%%"));
  const kind = /^\s*([\w-]+)/.exec(lines[first] ?? "")?.[1] ?? "";
  if (!KINDS.test(kind)) throw new Problems([`It must start with ${NAMES}${kind ? `, not ${kind}` : ""}.`]);
  if (kind === "swimlane") lines[first] = lines[first].replace("swimlane", "swimlane-beta");
  // Downwards it reads as well, and fits beside words and on a phone.
  if (kind === "timeline") lines[first] = lines[first].replace(/timeline(\s+(LR|TD)\b)?/, "timeline TD");
  return lines.join("\n");
}

export async function drawMermaid(written: string, look: Style["boxes"] = style().boxes): Promise<Pictures> {
  const SIZES: Record<"wide" | "narrow", Size> = sizes(look);
  const source = prepared(written);
  const mermaid = await load();
  if (written.includes("$")) await loadTypesetter();
  const draw = async (size: "wide" | "narrow"): Promise<Picture> => {
    if (size === "narrow" && /^\s*(mindmap|timeline)/m.test(source)) {
      const { parse } = await mermaid.prepare(source, { config: config(size, look) });
      const root = treeOf(parse.model);
      if (root) return framed(outline(root, SIZES.narrow.text));
    }
    const drawn = async (text: string) => {
      const { svg } = await mermaid.render("sketch", text, { config: config(size, look), availableWidth: SIZES[size].width });
      const marks = convert(svg, SIZES[size].text);
      if (!marks.some((m) => m.type !== "text")) throw new Problems(["Nothing is drawn."]);
      const lanes = /^\s*swimlane/m.test(source);
      const flows = /^\s*(flowchart|graph|state)/m.test(source);
      const wider = size === "narrow" && framed(marks).w > SIZES.narrow.width;
      return framed(lanes || (flows && wider) ? squeezed(marks, size === "narrow" ? 26 : 44) : marks);
    };
    const first = await drawn(source);
    // On a phone lanes may fit better side by side, with time going down.
    const turned = size === "narrow" && first.w > SIZES.narrow.width ? source.replace(/^(\s*swimlane-beta\s+)(LR|RL)\b/m, "$1TB") : source;
    if (turned === source) return first;
    const second = await drawn(turned);
    return second.w < first.w ? second : first;
  };
  try {
    const [wide, narrow] = [await draw("wide"), await draw("narrow")];
    return { wide, narrow, ...(tooWide(narrow) ? { advice: ["It is too wide for a phone. Use fewer steps or lanes, shorter words, or TD instead of LR."] } : {}) };
  } catch (e) {
    if (e instanceof Problems) throw e;
    throw new Problems(problemsOf(e, source));
  }
}

type Idea = { text: string; children: Idea[] };
/** What a mind map or a timeline holds, as a tree. Undefined if a new Mermaid keeps it in another form: then its own drawing is used. */
function treeOf(model: unknown): Idea | undefined {
  const { nodes, periods, sections = [], title } = model as {
    nodes?: { label?: string; children?: number[] }[];
    title?: string;
    sections?: { text: string }[];
    periods?: { text: string; section?: number; events: { text: string }[] }[];
  };
  if (periods) {
    const each = periods.map((p) => ({ section: p.section, idea: { text: p.text, children: p.events.map((e) => ({ text: e.text, children: [] })) } }));
    const grouped = sections.length ? sections.map(({ text }, i) => ({ text, children: each.filter((e) => e.section === i).map((e) => e.idea) })) : each.map((e) => e.idea);
    return { text: title ?? "", children: grouped };
  }
  const read = (i: number, depth: number): Idea | undefined => {
    const n = nodes?.[i];
    if (typeof n?.label !== "string" || !Array.isArray(n.children) || depth > 12) return undefined;
    const children = n.children.map((c) => read(c, depth + 1));
    return children.every((c) => !!c) ? { text: n.label, children } : undefined;
  };
  return read(0, 0);
}
/** Laid out, and what is wrong with maths in it said with where it is. */
function wordsOf(text: string, size: number, most?: number) {
  try {
    return typeset(text, size, most);
  } catch (e) {
    throw e instanceof Mistake ? new Unset(e, text) : e;
  }
}
/** A mind map or a timeline for a phone: what belongs together under one another, each level further in. */
function outline(root: Idea, size: number): Mark[] {
  const marks: Mark[] = [];
  const words: Mark[] = [];
  let y = 0;
  const put = (idea: Idea, depth: number, tint: string): number => {
    const text = wordsOf(idea.text, size, 230 - depth * 20);
    const box = { x: depth * 26, y, w: text.w + 22, h: text.h + 13 };
    marks.push({ type: "rect", round: true, ...box, color: tint, fill: tint + "-faint", width: 2 });
    words.push(...wordMarks(text, box.x + box.w / 2, box.y + box.h / 2, "$ink"));
    y += box.h + 9;
    for (const [i, child] of idea.children.entries()) {
      const own = depth ? tint : TINTS[i % TINTS.length];
      const middle = put(child, depth + 1, own);
      marks.unshift({ type: "path", points: [box.x + 12, box.y + box.h, box.x + 12, middle, box.x + 26, middle], color: depth ? own : "$ink-half", width: 2 });
    }
    return box.y + box.h / 2;
  };
  if (root.text.trim()) put(root, 0, "$ink");
  else root.children.forEach((c, i) => put(c, 0, TINTS[i % TINTS.length]));
  return [...marks, ...words];
}

// --- from Mermaid's drawing to marks ----------------------------------------------
type Node = { tagName?: string; value?: string; nodeName: string; attrs?: { name: string; value: string }[]; childNodes?: Node[] };
type XY = [number, number];
/** The colours of lanes, groups and branches, in turn. */
const TINTS = ["$accent", "$green", "$orange", "$purple", "$teal", "$pink"];
type Context = { x: number; y: number; classes: string; tint?: string; stroke?: string; fill?: string; dash?: string; anchor: string; size: number; /** Degrees, and the point around which it is turned. */ turn?: [number, number, number] };

const numbers = (text: string | undefined) => (text?.match(/-?\d+(?:\.\d+)?(?:e-?\d+)?/gi) ?? []).map(Number);
const turned = ([x, y]: XY, turn: number, cx: number, cy: number): XY => {
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)];
  return [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
};
const isHex = (c: string | undefined): c is string => /^#[0-9a-f]{3,8}$/i.test(c ?? "");

/**
 * Without the empty strips that go all the way across or down: lines get
 * shorter there, and nothing else changes. Lanes in particular are laid out
 * with more air than a phone has.
 */
function squeezed(marks: Mark[], most: number): Mark[] {
  const along = (axis: 0 | 1) => {
    const taken: XY[] = [];
    for (const m of marks) {
      if (m.type === "text" || m.type === "maths") {
        const [w, h] = roomOf(m);
        const across = !!m.turn === (axis === 1) ? w : h;
        taken.push([(axis ? m.y : m.x) - across / 2, (axis ? m.y : m.x) + across / 2]);
      } else if (m.type === "path") {
        const of = m.points.filter((_, i) => i % 2 === axis);
        if (m.close) taken.push([Math.min(...of), Math.max(...of)]);
        else if (m.curve) for (let i = 1; i < of.length; i++) taken.push([Math.min(of[i], of[i - 1]), Math.max(of[i], of[i - 1])]);
        else taken.push(...of.map((v): XY => [v, v]));
      } else if (m.color === "$ink-half") {
        // A lane or a group: only its edges take room.
        const [from, to] = axis ? [m.y, m.y + m.h] : [m.x, m.x + m.w];
        taken.push([from, from], [to, to]);
      } else taken.push(axis ? [m.y, m.y + m.h] : [m.x, m.x + m.w]);
    }
    taken.sort((a, b) => a[0] - b[0]);
    const cuts: { at: number; by: number; over: number }[] = [];
    let end = taken[0]?.[1] ?? 0;
    for (const [from, to] of taken) {
      if (from - end > most) cuts.push({ at: end, over: from - end, by: from - end - most });
      end = Math.max(end, to);
    }
    return (v: number) => v - cuts.reduce((sum, c) => sum + c.by * Math.min(1, Math.max(0, (v - c.at) / c.over)), 0);
  };
  const [x, y] = [along(0), along(1)];
  return marks.map((m) => {
    if (m.type === "text" || m.type === "maths") return { ...m, x: x(m.x), y: y(m.y) };
    if (m.type === "path") return { ...m, points: m.points.map((v, i) => (i % 2 ? y(v) : x(v))) };
    return { ...m, x: x(m.x), y: y(m.y), w: x(m.x + m.w) - x(m.x), h: y(m.y + m.h) - y(m.y) };
  });
}

/** A box with round ends. */
const pill = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }) =>
  [1, 0].flatMap((right) =>
    Array.from({ length: 7 }, (_, i) => {
      const t = (right ? -Math.PI / 2 : Math.PI / 2) + (i * Math.PI) / 6;
      return [(right ? x + w - h / 2 : x + h / 2) + (h / 2) * Math.cos(t), y + h / 2 + (h / 2) * Math.sin(t)];
    }).flat(),
  );

function convert(svg: string, size: number): Mark[] {
  const marks: Mark[] = [];
  let lanes = 0;
  const words: Mark[] = [];
  const colorOf = (at: Context) => (/cluster-label|loopText|sectionTitle|labelText/.test(at.classes) ? "$ink-strong" : "$ink");
  /** Maths, in the room that was left for it. */
  const show = (source: string, { x, y, w, h }: { x: number; y: number; w: number; h: number }, at: Context) => {
    const formula = setIn(source);
    if (!formula) return;
    if (/messageText/.test(at.classes)) marks.push({ type: "rect", x: x - 3, y, w: w + 6, h, color: "$surface", fill: "$surface", width: 1 });
    const { turn: [turn, cx, cy] = [0, 0, 0] } = at;
    const middle = turned([x + w / 2, y + h / 2], turn, cx, cy);
    words.push({ type: "maths", x: middle[0], y: middle[1], size: Math.min(size * 1.3, (w * 1000) / formula.w), ...(turn ? { turn } : {}), color: colorOf(at), ...formula });
  };
  const say = (text: string, x: number, y: number, at: Context, turn = 0) => {
    if (!text.trim()) return;
    const laid = wordsOf(text, at.size);
    // Beside maths a piece may begin with a space.
    const spaces = widthOf(/^\s*/.exec(text)![0], at.size);
    const middle = at.anchor === "middle" ? x : at.anchor === "end" ? x - laid.w / 2 : x + spaces + laid.w / 2;
    // A message keeps the lines of those it passes from running through it.
    if (/messageText/.test(at.classes)) marks.push({ type: "rect", x: middle - laid.w / 2 - 3, y: y - at.size * 0.33 - laid.h * 0.42, w: laid.w + 6, h: laid.h * 0.84, color: "$surface", fill: "$surface", width: 1 });
    // An SVG places the foot of the letters, a mark their middle.
    const color = colorOf(at);
    if (turn) words.push(...wordMarks(laid, x, y, color, turn));
    else words.push(...wordMarks(laid, middle, y - at.size * 0.33, color));
  };

  /** How a shape looks, by what it is and not by Mermaid's colours: those of the page are used. */
  const lookOf = (at: Context) => {
    const { classes, tint } = at;
    const thick = / edge-thickness-thick/.test(classes);
    const dash = /edge-pattern-dotted/.test(classes) ? ("dotted" as const) : /edge-pattern-dashed|messageLine1/.test(classes) || (at.dash && !/^0/.test(at.dash)) ? ("dashed" as const) : undefined;
    const base = { width: thick ? 4 : 2, ...(dash ? { dash } : {}) };
    if (/ edgeLabel/.test(classes)) return { color: "$surface", fill: "$surface", width: 1 };
    if (/ (cluster|statediagram-cluster)/.test(classes)) return { color: "$ink-half", width: 1, fill: (tint ?? "$ink") + "-faint" };
    if (/loopLine|labelBox|actor-line|divider|timeline-line/.test(classes)) return { ...base, color: "$ink-half", width: 1, ...(/labelBox/.test(classes) ? { fill: "$surface" } : {}) };
    if (/ note/.test(classes)) return { color: "$orange", width: 1, fill: "$orange-faint" };
    if (/activation/.test(classes)) return { color: "$ink", width: 1, fill: "$surface" };
    if (/state-start|end-state-inner/.test(classes)) return { color: "$ink", width: 1, fill: "$ink" };
    if (/row-rect/.test(classes)) return undefined;
    // Colours the teacher gave a node are taken by their name.
    if (/ node/.test(classes) && (isHex(at.stroke) || isHex(at.fill)) && !tint) {
      const fill = isHex(at.fill) ? fillName(at.fill) : undefined;
      return { ...base, color: isHex(at.stroke) ? strokeName(at.stroke) : fill ? parts(fill)[0] : "$ink", ...(fill && fill !== "$surface" ? { fill } : {}) };
    }
    if (/mindmap-node|timeline-node/.test(classes)) return { ...base, color: tint ?? "$ink", fill: (tint ?? "$ink") + "-faint" };
    if (/mindmap-edges|section-edge/.test(classes)) return { ...base, color: tint ?? "$ink-half" };
    return { ...base, color: "$ink", ...(tint && / node/.test(classes) ? { fill: tint + "-faint" } : {}) };
  };

  /** The line that a head belongs to: the one that ends where the head begins. */
  const giveHead = (head: XY[], filled: boolean) => {
    const tips = head.map((tip, i) => {
      const others = head.filter((_, k) => k !== i);
      const foot: XY = [(others[0][0] + others[1][0]) / 2, (others[0][1] + others[1][1]) / 2];
      return { tip, foot, flat: Math.abs(Math.hypot(tip[0] - others[0][0], tip[1] - others[0][1]) - Math.hypot(tip[0] - others[1][0], tip[1] - others[1][1])) };
    });
    let best: { mark: Extract<Mark, { type: "path" }>; end: 0 | 1; tip: XY; off: number } | undefined;
    for (const mark of marks.slice(-3)) {
      if (mark.type !== "path" || mark.close) continue;
      const p = mark.points;
      for (const { tip, foot, flat } of tips.filter((t) => t.flat < 1.5))
        for (const [end, at] of [[0, [p[0], p[1]]], [1, [p.at(-2)!, p.at(-1)!]]] as const) {
          const off = Math.min(Math.hypot(at[0] - foot[0], at[1] - foot[1]), Math.hypot(at[0] - tip[0], at[1] - tip[1])) + flat;
          if (off < 12 && (!best || off < best.off)) best = { mark, end, tip, off };
        }
    }
    if (!best) return false;
    const { mark, end, tip } = best;
    const ends = mark.ends ?? [null, null];
    ends[end] = filled ? "arrow" : "triangle_outline";
    const points = [...mark.points];
    points.splice(end ? points.length - 2 : 0, 2, ...tip);
    marks[marks.indexOf(mark)] = { ...mark, points, ends: [...ends] as typeof ends };
    return true;
  };

  const path = (d: string, at: Context) => {
    const look = lookOf(at);
    if (!look) return;
    let now: XY[] = [];
    let curves = 0;
    let closed = false;
    const finish = () => {
      if (now.length > 1) {
        const points = now;
        const { fill: _none, ...base } = look;
        if (/marker|arrowhead/.test(at.classes)) {
          const filled = at.fill !== "none" && !/extension/.test(at.classes);
          if (points.length === 3 && closed && giveHead(points, filled)) return void (now = []);
          marks.push({ type: "path", points: points.flat(), ...(closed ? { close: true } : {}), ...look, width: 2, ...(closed ? { fill: filled ? look.color : "$surface" } : {}) });
        } else marks.push({ type: "path", points: points.flat(), ...(closed ? { close: true } : {}), ...(curves && curves >= now.length / 5 - 1 && !closed ? { curve: true } : {}), ...(closed ? look : base) });
      }
      now = [];
      [curves, closed] = [0, false];
    };
    const put = (x: number, y: number) => {
      const p: XY = [x + at.x, y + at.y];
      const last = now.at(-1);
      if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > 0.5) now.push(p);
    };
    let [x, y] = [0, 0];
    for (const { key, data } of normalize(absolutize(parsePath(d)))) {
      if (key === "Z") {
        if (now.length > 2 && Math.hypot(now[0][0] - now.at(-1)![0], now[0][1] - now.at(-1)![1]) < 1) now.pop();
        closed = true;
        finish();
        continue;
      }
      if (key === "M") finish();
      if (key === "C") {
        const [ax, ay, bx, by, ex, ey] = data;
        // A rounded corner: the hand rounds it by itself.
        if (Math.hypot(ex - x, ey - y) < 14) {
          put(x + 1.5 * (ax - x), y + 1.5 * (ay - y));
          if (Math.hypot(ex - x, ey - y) > 6) put(ex, ey);
        } else {
          curves++;
          for (let i = 1; i <= 5; i++) {
            const [t, u] = [i / 5, 1 - i / 5];
            put(u ** 3 * x + 3 * u * u * t * ax + 3 * u * t * t * bx + t ** 3 * ex, u ** 3 * y + 3 * u * u * t * ay + 3 * u * t * t * by + t ** 3 * ey);
          }
        }
      } else put(data[0], data[1]);
      [x, y] = data.slice(-2);
    }
    finish();
  };

  const visit = (node: Node, above: Context) => {
    const { tagName: tag } = node;
    if (!tag) return;
    const attrs = Object.fromEntries((node.attrs ?? []).map((a) => [a.name, a.value]));
    const n = (name: string) => Number(attrs[name] ?? 0);
    const at: Context = { ...above, classes: above.classes + (attrs.class ? " " + attrs.class : "") };
    const css = Object.fromEntries((attrs.style ?? "").split(";").map((s) => s.split(":").map((v) => v.trim())));
    at.stroke = css.stroke ?? attrs.stroke ?? above.stroke;
    at.fill = css.fill ?? attrs.fill ?? above.fill;
    at.dash = attrs["stroke-dasharray"] ?? above.dash;
    at.anchor = attrs["text-anchor"] ?? above.anchor;
    if (Number(attrs["font-size"]) > 0) at.size = Math.min(size * 1.3, Number(attrs["font-size"]));
    // A timeline's colours count from the first period, a mind map's from its root.
    const group = attrs["data-color-id"] ?? /section-(?:edge-)?(\d+)/.exec(attrs.class ?? "")?.[0];
    if (group) at.tint = TINTS[(numbers(group).map(Math.abs)[0] ?? 0) % TINTS.length];
    if (/\bswimlane$/.test(attrs.class ?? "")) at.tint = TINTS[lanes++ % TINTS.length];
    const spun = /rotate\(([^)]*)\)/.exec(attrs.transform ?? "");
    if (spun && tag === "g") {
      const [turn, cx = 0, cy = 0] = numbers(spun[1]);
      at.turn = [turn, cx + above.x, cy + above.y];
    }
    const move = /translate\(([^)]*)\)/.exec(attrs.transform ?? "");
    if (move) {
      const [dx, dy = 0] = numbers(move[1]);
      [at.x, at.y] = [above.x + dx, above.y + dy];
    }
    if (tag === "rect" && attrs.class === MATHS_HERE) show(attrs["data-id"] ?? "", { x: at.x, y: at.y, w: n("width"), h: n("height") }, at);
    else if (tag === "rect") {
      const look = lookOf(at);
      const box = { x: n("x") + at.x, y: n("y") + at.y, w: n("width"), h: n("height") };
      if (look && attrs.stroke !== "none") {
        if (/ edgeLabel/.test(at.classes)) {
          // Covers the line behind it with what is behind the line.
          const [cx, cy] = [box.x + box.w / 2, box.y + box.h / 2];
          const under = marks.findLast((m) => m.type === "rect" && m.color === "$ink-half" && m.fill && cx > m.x && cx < m.x + m.w && cy > m.y && cy < m.y + m.h) as { fill: string } | undefined;
          marks.push({ type: "rect", ...box, ...look, ...(under ? { color: under.fill, fill: under.fill } : {}) });
        } else if (n("rx") > 1 && n("rx") >= box.h / 2 - 1) marks.push({ type: "path", close: true, points: pill(box), ...look });
        else marks.push({ type: "rect", ...box, ...(!/outer-path|cluster|swimlane/.test(at.classes) && / (node|actor|mindmap-node|timeline-node)/.test(at.classes) ? { round: true } : {}), ...look });
      }
    } else if (tag === "circle" || tag === "ellipse") {
      const look = lookOf(at);
      const [rx, ry] = [n("r") || n("rx"), n("r") || n("ry")];
      if (look) marks.push({ type: "ellipse", x: n("cx") - rx + at.x, y: n("cy") - ry + at.y, w: 2 * rx, h: 2 * ry, ...look, ...(/marker/.test(at.classes) ? { fill: "$surface" } : {}) });
    } else if (tag === "line") path(`M${n("x1")},${n("y1")}L${n("x2")},${n("y2")}`, at);
    else if (tag === "path") path(attrs.d ?? "", at);
    else if (tag === "polygon" || tag === "polyline") {
      const p = numbers(attrs.points);
      if (p.length >= 4) path("M" + Array.from({ length: Math.floor(p.length / 2) }, (_, i) => `${p[2 * i]},${p[2 * i + 1]}`).join("L") + (tag === "polygon" ? "Z" : ""), at);
    } else if (tag === "text") {
      const lines = (node.childNodes ?? []).filter((c) => c.tagName === "tspan");
      const inside = (c: Node): string => c.value ?? (c.childNodes ?? []).map(inside).join("");
      if (spun) {
        const [turn, cx, cy] = numbers(spun[1]);
        const own = Object.fromEntries((lines[0]?.attrs ?? []).map((a) => [a.name, a.value]));
        // Beside maths it starts at a place of its own; alone it is in the middle.
        if (at.anchor === "start" && own.x !== undefined) {
          const w = widthOf(inside(node), at.size);
          const middle = turned([Number(own.x) + w / 2, Number(own.y ?? 0) - at.size * 0.33], turn, cx, cy);
          say(inside(node), middle[0] + at.x, middle[1] + at.y, at, turn);
        } else say(inside(node), (cx ?? n("x")) + at.x, (cy ?? n("y")) + at.y, at, turn);
      } else if (lines.length) {
        let [x, y] = [n("x"), n("y")];
        // Pieces of one line follow on; a new x or y begins another.
        let line = "";
        // [missing] keeps its brackets on one line.
        const guard = /loopText|sectionTitle/.test(at.classes);
        const end = () => (say(line, x + at.x, y + at.y, at), (line = ""));
        for (const t of lines) {
          const own = Object.fromEntries((t.attrs ?? []).map((a) => [a.name, a.value]));
          if (line && !guard && (own.x !== undefined || own.y !== undefined || own.dy !== undefined)) end();
          if (own.x !== undefined) x = Number(own.x);
          if (own.y !== undefined && !(guard && line)) y = Number(own.y);
          if (own.dy !== undefined && !(guard && line)) y += Number(own.dy.replace("em", "")) * (own.dy.endsWith("em") ? at.size : 1);
          line += inside(t);
        }
        end();
      } else say(inside(node), n("x") + at.x, n("y") + at.y, at);
    } else if (tag === "g" || tag === "svg") for (const c of node.childNodes ?? []) visit(c, at);
  };
  const root = (parseFragment(svg) as unknown as Node).childNodes?.find((c) => c.tagName === "svg");
  if (root) visit(root, { x: 0, y: 0, classes: "", anchor: "start", size });
  // Words last: nothing is drawn over them.
  return [...marks, ...words];
}
