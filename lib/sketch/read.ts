// The language of a sketch (cloud/SKETCHES.md): one thing to draw on each line,
//
//     what  where  how it looks: label
//
// in the subject's own units, with named places. This reads it to numbers, or
// says all that is wrong with it. Where things go in pixels is lay.ts's.
import { compile, Mistake, parse, type Compiled, type Entry, type Memory, type Scope } from "@/lib/diagram/expression";
import { MATHS } from "@/lib/maths/find";
import { typeset } from "./text";

export type XY = [number, number];
/** A place; `box` when it is a box or an oval, which a line stops at. */
export type Spot = { at: XY; box?: string };
export type Side = "left" | "right" | "above" | "below" | "inside";
export type Style = {
  color?: string;
  muted?: boolean;
  weight?: "thick" | "thin";
  dash?: "dashed" | "dotted";
  fill?: boolean;
  extend?: boolean;
  curved?: boolean;
  both?: boolean;
  open?: boolean;
  ticks?: number;
  side?: Side;
};
/** What can be drawn: how many places and numbers each takes. Add one here and in lay.ts. */
export const KINDS = {
  line: { places: [2, 40], numbers: [0, 0], usage: "line A B" },
  arrow: { places: [2, 40], numbers: [0, 0], usage: "arrow A B" },
  polygon: { places: [3, 40], numbers: [0, 0], usage: "polygon A B C" },
  rect: { places: [2, 2], numbers: [0, 0], usage: "rect A C, two opposite corners" },
  circle: { places: [1, 1], numbers: [1, 1], usage: "circle O 3, the centre and the radius" },
  ellipse: { places: [1, 1], numbers: [2, 2], usage: "ellipse O 4 2, the centre and half the width and height" },
  arc: { places: [1, 1], numbers: [3, 3], usage: "arc O 3 0 90, the centre, the radius and two angles in degrees" },
  angle: { places: [3, 3], numbers: [0, 0], usage: "angle A V B, with the corner in the middle" },
  dot: { places: [1, 1], numbers: [0, 0], usage: "dot A" },
  text: { places: [1, 1], numbers: [0, 0], usage: "text (2, 3): words" },
  label: { places: [1, 1], numbers: [0, 0], usage: "label A: words" },
  battery: { places: [2, 2], numbers: [0, 0], usage: "battery A B" },
  resistor: { places: [2, 2], numbers: [0, 0], usage: "resistor A B" },
  lamp: { places: [2, 2], numbers: [0, 0], usage: "lamp A B" },
  switch: { places: [2, 2], numbers: [0, 0], usage: "switch A B" },
  axes: { places: [0, 0], numbers: [4, 4], usage: "axes -3 3 -1 9, from and to for x, then for y" },
  numberline: { places: [0, 0], numbers: [2, 3], usage: "numberline 0 10, and step 2 if you like" },
} as const;
export type Kind = keyof typeof KINDS;
const BOXES = ["box", "oval"] as const;

export type Item = { line: number; kind: Kind; spots: Spot[]; numbers: number[]; label?: string; style: Style };
export type Curve = { line: number; kind: "curve"; at: (x: number) => number; from?: number; to?: number; label?: string; style: Style };
export type Box = { line: number; name: string; oval: boolean; at: XY; label: string; style: Style };
export type Scene = { items: (Item | Curve)[]; boxes: Box[] };

const COLOURS: Record<string, string> = { ink: "$ink", black: "$ink", white: "$ink", accent: "$accent", red: "$red", green: "$green", blue: "$blue", orange: "$orange", yellow: "$yellow", purple: "$purple", pink: "$pink", teal: "$teal", brown: "$brown" };
const WORDS: Record<string, Style> = {
  thick: { weight: "thick" }, bold: { weight: "thick" }, thin: { weight: "thin" },
  dashed: { dash: "dashed" }, dotted: { dash: "dotted" }, muted: { muted: true }, gray: { muted: true }, grey: { muted: true },
  fill: { fill: true }, filled: { fill: true }, extend: { extend: true }, extended: { extend: true },
  curved: { curved: true }, both: { both: true }, open: { open: true }, tick: { ticks: 1 }, ticks: { ticks: 1 },
  left: { side: "left" }, right: { side: "right" }, above: { side: "above" }, below: { side: "below" }, inside: { side: "inside" },
};
export const LIMITS = Object.freeze({ source: 5000, lines: 80, label: 160, boxes: 24 });
const NAME = /^[A-Za-z][\w']{0,19}$/;
const isKind = (word: string): word is Kind => Object.hasOwn(KINDS, word);
const reserved = (word: string) => isKind(word) || word === "curve" || BOXES.includes(word as "box") || Object.hasOwn(WORDS, word) || Object.hasOwn(COLOURS, word) || ["mid", "at", "step"].includes(word);

/** Maths with its signs hidden, one letter for each, so that nothing in it cuts a line. */
const veiled = (text: string) => text.replace(MATHS, (all) => "\uE000".repeat(all.length));
/** Cuts at a separator outside brackets and maths. */
export function cut(text: string, at: RegExp) {
  const out: string[] = [""];
  let depth = 0;
  const hidden = veiled(text);
  for (let i = 0; i < text.length; i++) {
    const c = hidden[i];
    if (c === "(") depth++;
    if (c === ")") depth--;
    if (!depth && at.test(c)) out.push("");
    else out[out.length - 1] += text[i];
  }
  return out;
}
/** Split as text.split would, but never in maths. */
function pieces(text: string, at: RegExp) {
  const out: string[] = [];
  let from = 0;
  for (const m of veiled(text).matchAll(at)) {
    out.push(text.slice(from, m.index));
    from = m.index + m[0].length;
  }
  return [...out, text.slice(from)];
}
/** The words of a line up to its label, and the label: after a colon, or in quotes. */
function labelled(text: string): { head: string; label?: string } {
  const hidden = veiled(text);
  const quote = hidden.indexOf('"');
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (hidden[i] === "(") depth++;
    if (hidden[i] === ")") depth--;
    if (hidden[i] === ":" && !depth && (quote < 0 || i < quote)) {
      const label = text.slice(i + 1).trim();
      return { head: text.slice(0, i), label: /^"[^"]*"$/.test(label) ? label.slice(1, -1) : label };
    }
  }
  const m = /"([^"]*)"/.exec(hidden);
  return m ? { head: text.slice(0, m.index) + " " + text.slice(m.index + m[0].length), label: text.slice(m.index + 1, m.index + m[0].length - 1) } : { head: text };
}

export function read(source: string): { scene: Scene; problems: string[] } {
  const problems: string[] = [];
  const memory: Memory = [];
  const names = new Map<string, Spot>();
  const entries = new Map<string, Entry>();
  const scope: Scope = { get: (n) => entries.get(n), slot: () => memory.push(0) - 1 };
  const scene: Scene = { items: [], boxes: [] };

  const tidy = (expr: string) => expr.replace(/°/g, "*deg").trim();
  const number = (expr: string): number => {
    let v: number;
    try {
      v = compile(parse(tidy(expr)), scope).run(memory);
    } catch (e) {
      throw e instanceof Mistake ? new Mistake(`“${expr}”: ${e.message}`) : e;
    }
    if (!Number.isFinite(v) || Math.abs(v) > 1e9) throw new Mistake(`“${expr}” isn’t a finite number.`);
    return v;
  };
  const pair = (inside: string): XY => {
    const polar = /^(.+?)\s+at\s+(.+?)°?$/.exec(inside);
    if (polar) {
      const [r, a] = [number(polar[1]), (number(polar[2]) * Math.PI) / 180];
      return [r * Math.cos(a), r * Math.sin(a)];
    }
    const parts = cut(inside, /,/);
    if (parts.length !== 2) throw new Mistake(`“(${inside})” must be (x, y), or (length at angle).`);
    return [number(parts[0]), number(parts[1])];
  };
  /** A name, (x, y), (length at angle), mid(A, B), or one of these + or − a pair. */
  const place = (text: string): Spot => {
    let rest = text.trim();
    let spot: Spot | undefined;
    let sign = 1;
    while (rest) {
      const m = /^(mid\s*)?\(/.exec(rest);
      let next: Spot;
      if (m) {
        let [depth, end] = [1, m[0].length];
        while (end < rest.length && depth) depth += rest[end] === "(" ? 1 : rest[end] === ")" ? -1 : 0, end++;
        if (depth) throw new Mistake(`A “)” is missing in “${text}”.`);
        const inside = rest.slice(m[0].length, end - 1);
        if (m[1]) {
          const [a, b] = cut(inside, /,/).map((p) => place(p).at);
          if (!a || !b) throw new Mistake("Write mid(A, B).");
          next = { at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
        } else next = { at: pair(inside) };
        rest = rest.slice(end).trim();
      } else {
        const name = /^[A-Za-z][\w']*/.exec(rest)?.[0] ?? rest;
        const known = names.get(name);
        if (!known) throw new Mistake(`There is no place called ${name}. Define it above, like ${NAME.test(name) ? name : "A"} = (0, 0).`);
        next = known;
        rest = rest.slice(name.length).trim();
      }
      spot = spot ? { at: [spot.at[0] + sign * next.at[0], spot.at[1] + sign * next.at[1]] } : next;
      if (!rest) break;
      if (!/^[+-]/.test(rest)) throw new Mistake(`“${text}” isn’t a place.`);
      sign = rest[0] === "-" ? -1 : 1;
      rest = rest.slice(1).trim();
    }
    if (!spot) throw new Mistake("A place is missing.");
    return spot;
  };
  const name = (n: string) => {
    if (!NAME.test(n)) throw new Mistake(`${n || "Nothing"} can’t be a name. Use letters and digits, starting with a letter.`);
    if (reserved(n)) throw new Mistake(`${n} is a word of the language. Choose another name.`);
    if (names.has(n)) throw new Mistake(`${n} is defined twice.`);
    return n;
  };
  const keep = (n: string, spot: Spot) => {
    names.set(n, spot);
    const slot = memory.push(...spot.at) - 2;
    entries.set(n, { kind: "point", slot });
  };
  const text = (label: string | undefined) => {
    if (!label) return undefined;
    // A formula has a limit of its own, as its LaTeX is longer than what it shows.
    const long = label.replace(MATHS, "$").length;
    if (long > LIMITS.label) throw new Mistake(`The label has ${long} characters; keep it to ${LIMITS.label}.`);
    typeset(label, 20);
    const late = /\s(thick|thin|dashed|dotted|muted|accent|extend|curved|fill)$/.exec(label);
    if (late) throw new Mistake(`“${late[1]}” would be shown as part of the label. Write how it looks before the colon.`);
    return label;
  };

  const statement = (raw: string, line: number) => {
    const { head, label } = labelled(raw);
    const named = /^\s*([A-Za-z][\w']*)\s*=(?!=)\s*(.+)$/.exec(head);
    if (named) {
      const n = name(named[1]);
      const spot = place(named[2]);
      keep(n, { at: spot.at });
      if (label) scene.items.push({ line, kind: "dot", spots: [spot], numbers: [], label: text(label), style: { weight: "thin" } });
      return;
    }
    const [, kind, tail] = /^\s*(\S+)\s*(.*)$/.exec(head)!;
    if (kind === "curve") return curve(tail, text(label), line);
    const box = BOXES.includes(kind as "box");
    if (!isKind(kind) && !box) {
      const all = [...Object.keys(KINDS), "curve", ...BOXES].join(", ");
      throw new Mistake(`“${kind}” isn’t something to draw. A line starts with a name and =, or with one of ${all}.`);
    }
    const spots: Spot[] = [];
    const numbers: number[] = [];
    const style: Style = {};
    // One word each, with brackets and what is added to a place kept whole.
    const parts = cut(tail.replace(/->|-->|\.\./g, " ").replace(/([\w')])\s*([+-])\s*(?=\(|[A-Za-z(])/g, "$1$2").replace(/\s*=\s*/g, " "), /[\s,]/).filter(Boolean);
    let own: string | undefined;
    for (const [i, part] of parts.entries()) {
      if (box && i === 0) own = name(part);
      else if (names.has(part)) spots.push(place(part));
      else if (Object.hasOwn(WORDS, part)) Object.assign(style, WORDS[part]);
      else if (Object.hasOwn(COLOURS, part)) style.color = COLOURS[part];
      else if (["x", "y", "to", "from", "step", "r"].includes(part)) continue;
      else if (/^(mid)?\(.*[,\s]/.test(part) || (/^[A-Za-z][\w']*[+-]/.test(part) && names.has(/^[\w']+/.exec(part)![0]))) spots.push(place(part));
      else if (/^[-+.\d(]|\(/.test(part)) {
        const v = number(part);
        if (style.ticks && /ticks?/.test(parts[i - 1])) style.ticks = Math.max(1, Math.min(4, Math.round(v)));
        else numbers.push(v);
      } else throw new Mistake(NAME.test(part) && /^[A-Z]/.test(part) ? `There is no place called ${part}. Define it above, like ${part} = (0, 0).` : `“${part}” isn’t a place defined above or a word for how it looks: ${[...Object.keys(WORDS).filter((w) => !["bold", "gray", "grey", "filled", "extended", "ticks"].includes(w)), ...Object.keys(COLOURS).slice(3)].join(", ")}.`);
    }
    const words = text(label);
    if (box) {
      if (spots.length !== 1 || numbers.length) throw new Mistake(`Write ${kind} name (x, y): words. Its size follows from the words.`);
      if (!words) throw new Mistake("A box needs words after a colon. For an empty one use rect.");
      scene.boxes.push({ line, name: own!, oval: kind === "oval", at: spots[0].at, label: words, style });
      return keep(own!, { at: spots[0].at, box: own! });
    }
    const { places, numbers: many, usage } = KINDS[kind as Kind];
    if (spots.length < places[0] || spots.length > places[1] || numbers.length < many[0] || numbers.length > many[1]) throw new Mistake(`Write ${usage}.`);
    if ((kind === "text" || kind === "label") && !words) throw new Mistake(`Write ${usage}.`);
    if ((kind === "circle" || kind === "ellipse" || kind === "arc") && !(numbers[0] > 0 && (kind !== "ellipse" || numbers[1] > 0))) throw new Mistake("The radius must be more than 0.");
    if (kind === "axes" && !(numbers[0] < numbers[1] && numbers[2] < numbers[3])) throw new Mistake(`Write ${usage}.`);
    if (kind === "numberline" && (!(numbers[0] < numbers[1]) || (numbers[2] !== undefined && !(numbers[2] > 0 && (numbers[1] - numbers[0]) / numbers[2] <= 60)))) throw new Mistake(`Write ${usage}.`);
    if ((kind === "axes" || kind === "numberline") && scene.items.some((i) => i.kind === "axes" || i.kind === "numberline")) throw new Mistake("A sketch has one pair of axes or one number line.");
    scene.items.push({ line, kind: kind as Kind, spots, numbers, ...(words ? { label: words } : {}), style });
  };
  function curve(tail: string, label: string | undefined, line: number) {
    const style: Style = {};
    let rest = tail.replace(/^\s*(y|[a-z]\(x\))\s*=\s*/, "").trim();
    for (;;) {
      const word = /(?:^|[\s,])([a-z]+)$/.exec(rest)?.[1];
      if (word && Object.hasOwn(WORDS, word)) Object.assign(style, WORDS[word]);
      else if (word && Object.hasOwn(COLOURS, word)) style.color = COLOURS[word];
      else break;
      rest = rest.slice(0, -word.length).trim();
    }
    const range = /^(.*?)\s+(?:for\s+x\s+)?from\s+(.+?)\s+to\s+(.+)$/.exec(rest);
    const slot = scope.slot();
    entries.set("x", { kind: "number", slot });
    let body: Compiled;
    try {
      body = compile(parse(tidy(range?.[1] ?? rest)), scope);
    } catch (e) {
      throw e instanceof Mistake ? new Mistake(`${e.message} Write curve x^2 - 1 from -2 to 2: label.`) : e;
    } finally {
      entries.delete("x");
    }
    const at = (x: number) => ((memory[slot] = x), body.run(memory));
    const [from, to] = range ? [number(range[2]), number(range[3])] : [];
    if (from !== undefined && !(from < to!)) throw new Mistake("A curve goes from a smaller x to a bigger one.");
    scene.items.push({ line, kind: "curve", at, ...(range ? { from, to } : {}), ...(label ? { label } : {}), style });
  }

  if (source.length > LIMITS.source) return { scene, problems: [`It has ${source.length} characters; keep it to ${LIMITS.source}.`] };
  const lines = source.split(/\r?\n/);
  let count = 0;
  lines.forEach((raw, i) => {
    if (!raw.trim() || /^\s*(#|\/\/)/.test(raw)) return;
    // Several places on one line: A = (0, 0); B = (5, 0)
    const each = /^\s*[A-Za-z][\w']*\s*=/.test(raw) ? pieces(raw, /[;,]?\s+(?=[A-Za-z][\w']*\s*=(?!=))|;\s*/g) : [raw];
    for (const one of each) {
      if (!one.trim()) continue;
      count++;
      try {
        statement(one, i + 1);
      } catch (e) {
        if (!(e instanceof Mistake)) throw e;
        problems.push(`line ${i + 1}, “${one.trim().slice(0, 60)}”: ${e.message}`);
      }
    }
  });
  if (count > LIMITS.lines) problems.push(`It has ${count} things; keep it to ${LIMITS.lines}.`);
  if (scene.boxes.length > LIMITS.boxes) problems.push(`It has ${scene.boxes.length} boxes; keep it to ${LIMITS.boxes}.`);
  const plane = scene.items.some((i) => i.kind === "axes");
  for (const i of scene.items) if (i.kind === "curve" && i.from === undefined && !plane) problems.push(`line ${i.line}: a curve needs axes, or “from -2 to 2”.`);
  if (!problems.length && !scene.boxes.length && !scene.items.length) problems.push("Nothing is drawn. Naming a place doesn’t show it.");
  return { scene, problems };
}
