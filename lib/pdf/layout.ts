// From where the letters of a page stand to blocks in reading order: columns,
// paragraphs, lists, tables, code and notes at the foot. A PDF knows none of
// these, only letters and their places. Places count from the top left.

/** Letters set in one go, as pdf.js gives them; `y` is the line they stand on. */
export type Run = { text: string; x: number; y: number; width: number; size: number; font: string; angle?: number };
export type Box = { x: number; y: number; width: number; height: number };
export type RawPage = {
  page: number;
  width: number;
  height: number;
  runs: Run[];
  /** Where pictures are. */
  images: Box[];
  /** Small round or square shapes: the bullets of lists that a browser printed. */
  dots?: Box[];
  /** Small filled shapes, as letters are when they come as outlines. */
  outlines: number;
  /** Lines and shapes of any size. */
  paths: number;
  /** How many of its letters are drawn invisibly, as over a scan. */
  hidden: number;
  /** Whether its lines run from top to bottom. */
  sideways?: boolean;
};

/** Letters next to each other on one line. */
export type Segment = { text: string; x0: number; x1: number; y: number; size: number; bold: boolean; mono: boolean; raised: boolean };
export type Line = { segments: Segment[]; x0: number; x1: number; y: number; size: number; bold: boolean; mono: boolean };
export type Block = {
  kind: "text" | "item" | "table" | "code" | "note" | "caption";
  /** Its lines; a table's rows of cells are in `rows` instead. */
  lines: string[];
  rows?: string[][];
  x0: number;
  y0: number;
  y1: number;
  size: number;
  bold: boolean;
  /** Whether its last line reaches the right edge, so that it may go on elsewhere. */
  full: boolean;
  /** Whether its first line is set in. */
  indented: boolean;
  /** An item's bullet or number. */
  marker?: string;
};

const BOLD = /bold|black|heavy|demi(?!\w*light)|medi\b|cmbx|cmssbx|sfbx|-b$|,b\b/i;
const MONO = /mono|nimbusmonl?|courier|consol|menlo|monaco|typewriter|cmtt|sftt|lmtt|inconsolata|andale|letter-?gothic|iosevka|(?:source|fira|cascadia)-?code/i;
/** Little pictures that come as letters. */
const ICONS = /awesome|icon|octicon/i;
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
/** The number most of the letters have. */
function usual(list: [value: number, weight: number][], step = 0.25) {
  const count = new Map<number, number>();
  for (const [value, weight] of list) {
    const key = Math.round(value / step) * step;
    count.set(key, (count.get(key) ?? 0) + weight);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

// ---- letters ---------------------------------------------------------------

const LIGATURES: Record<string, string> = { "ﬀ": "ff", "ﬁ": "fi", "ﬂ": "fl", "ﬃ": "ffi", "ﬄ": "ffl", "ﬅ": "st", "ﬆ": "st" };
/** Bullets of symbol fonts, which stand in the range for private use. */
const BULLETS = /[]/g;
const ACCENTS: Record<string, string> = { "´": "́", "¨": "̈", "ˆ": "̂", "˜": "̃", "ˇ": "̌", "˘": "̆", "˚": "̊" };
export function cleanText(text: string) {
  return (
    text
      .replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c])
      .replace(BULLETS, "•")
      .replace(/c\s?©/g, "©")
      // Older TeX fonts set an accent and its letter one after the other.
      .replace(/([´¨ˆ˜ˇ˘˚])\s?(\p{L})/gu, (all, accent: string, letter: string) => {
        const one = ((letter === "ı" ? "i" : letter) + ACCENTS[accent]).normalize("NFC");
        return [...one].length === 1 ? one : all;
      })
      .normalize("NFC")
      .replace(/[​‎‏⁠﻿]|(?![\n\t])\p{Cc}/gu, "")
      .replace(/[  -  　\s]+/g, " ")
  );
}
const UP: Record<string, string> = { 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "+": "⁺", "-": "⁻", "−": "⁻", "–": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", n: "ⁿ", ",": "˒" };
const DOWN: Record<string, string> = { 0: "₀", 1: "₁", 2: "₂", 3: "₃", 4: "₄", 5: "₅", 6: "₆", 7: "₇", 8: "₈", 9: "₉", "+": "₊", "-": "₋", "−": "₋", "=": "₌", "(": "₍", ")": "₎" };
const mapped = (text: string, to: Record<string, string>) => (/\d|^[−+n-]+$/.test(text) && [...text].every((c) => to[c]) ? [...text].map((c) => to[c]).join("") : text);

const RTL = /[֐-ࣿיִ-﷿ﹰ-﻿]/g;
const rightToLeft = (text: string) => (text.match(RTL)?.length ?? 0) > (text.match(/\p{L}/gu)?.length ?? 0) / 2;

/** A page whose text is turned, turned back. */
export function upright(page: RawPage): RawPage {
  const letters = new Map<number, number>();
  for (const r of page.runs) {
    const a = ((Math.round((r.angle ?? 0) / 90) * 90) % 360 + 360) % 360;
    letters.set(a, (letters.get(a) ?? 0) + r.text.length);
  }
  const [angle, most] = [...letters].sort((a, b) => b[1] - a[1])[0] ?? [0, 0];
  if (!angle || most < 0.6 * sum([...letters.values()])) return page;
  const { width: w, height: h } = page;
  const turn = (x: number, y: number): [number, number] => (angle === 90 ? [y, w - x] : angle === 270 ? [h - y, x] : [w - x, h - y]);
  const boxes = page.images.map((b) => {
    const [[ax, ay], [bx, by]] = [turn(b.x, b.y), turn(b.x + b.width, b.y + b.height)];
    return { x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(ax - bx), height: Math.abs(ay - by) };
  });
  return {
    ...page,
    ...(angle === 180 ? {} : { width: h, height: w }),
    images: boxes,
    runs: page.runs.map((r) => {
      const [x, y] = turn(r.x, r.y);
      return { ...r, x, y, angle: (r.angle ?? 0) - angle };
    }),
  };
}

// ---- lines -----------------------------------------------------------------

type Row = { y: number; size: number; runs: (Run & { before: boolean })[] };
/** The runs that stand on one line, whatever column they are in. Smaller ones
    beside a line, raised or lowered, belong to it. */
function rowsOf(page: RawPage): Row[] {
  const seen = new Set<string>();
  const runs: Row["runs"] = [];
  let before = false;
  for (const r of page.runs) {
    if (!r.text.trim()) {
      before = true;
      continue;
    }
    const angle = Math.abs((((r.angle ?? 0) % 360) + 540) % 360 - 180);
    if (angle > 5 || r.size <= 0 || r.y < -2 || ICONS.test(r.font) || r.y > page.height + 2 || r.x > page.width || r.x + r.width < 0) continue;
    // Some programs set a word twice, a hair apart, to make it bold.
    const place = [r.text, Math.round(r.x / r.size / 0.15), Math.round(r.y / r.size / 0.15)];
    const twice = [0, 1, -1].some((d) => seen.has([place[0], (place[1] as number) + d, place[2]].join("\n")));
    seen.add(place.join("\n"));
    if (twice) continue;
    runs.push({ ...r, before });
    before = false;
  }
  const rows: Row[] = [];
  for (const r of [...runs].sort((a, b) => a.y - b.y)) {
    const row = rows.findLast((o) => Math.abs(o.y - r.y) < 0.22 * Math.min(o.size, r.size));
    if (row) {
      row.runs.push(r);
      row.size = Math.max(row.size, r.size);
    } else rows.push({ y: r.y, size: r.size, runs: [r] });
  }
  for (const row of rows) {
    row.runs = row.runs.filter((r) => {
      const host = rows.find(
        (o) =>
          o !== row &&
          r.size <= 0.9 * o.size &&
          r.y - o.y > -0.75 * o.size &&
          r.y - o.y < 0.4 * o.size &&
          o.runs.some((n) => n.size > r.size && Math.max(r.x - (n.x + n.width), n.x - (r.x + r.width)) < 0.55 * n.size),
      );
      if (host) host.runs.push(r);
      return !host;
    });
  }
  return rows.filter((r) => r.runs.length).sort((a, b) => a.y - b.y);
}

/** Splits lines where there is more room than between words. */
function segmentsOf(rows: Row[]): Segment[] {
  const out: Segment[] = [];
  for (const row of rows) {
    const size = usual(row.runs.map((r) => [r.size, r.text.length]));
    const rtl = rightToLeft(row.runs.map((r) => r.text).join(""));
    const runs = [...row.runs].sort((a, b) => a.x - b.x);
    let group: typeof runs = [];
    const flush = () => {
      if (!group.length) return;
      const ordered = rtl ? [...group].reverse() : group;
      let text = "";
      let last: Run | undefined;
      for (const r of ordered) {
        const shift = r.size <= 0.9 * size ? row.y - r.y : 0;
        const own = shift > 0.12 * size ? mapped(r.text.trim(), UP) : shift < -0.04 * size ? mapped(r.text.trim(), DOWN) : r.text;
        const gap = last ? (rtl ? last.x - (r.x + r.width) : r.x - (last.x + last.width)) : 0;
        const apart = last && !/\s$/.test(text) && !/^\s/.test(own) && (gap > 0.17 * size || (r.before && gap > 0.05 * size));
        text += (apart ? " " : "") + own;
        last = r;
      }
      text = cleanText(text).trim();
      const letters = sum(group.map((r) => r.text.length));
      const share = (test: RegExp) => sum(group.filter((r) => test.test(r.font)).map((r) => r.text.length)) / letters;
      const first = ordered[0];
      if (text)
        out.push({
          text,
          x0: Math.min(...group.map((r) => r.x)),
          x1: Math.max(...group.map((r) => r.x + r.width)),
          y: row.y,
          size: usual(group.map((r) => [r.size, r.text.length])),
          bold: share(BOLD) > 0.8,
          mono: share(MONO) > 0.8,
          raised: first.size <= 0.9 * size && row.y - first.y > 0.12 * size,
        });
      group = [];
    };
    let edge = -Infinity;
    for (const r of runs) {
      if (group.length && r.x - edge > Math.max(size, 6)) flush();
      group.push(r);
      edge = Math.max(group.length > 1 ? edge : -Infinity, r.x + r.width);
    }
    flush();
  }
  return out;
}

/** The first letter of a chapter, set as high as several lines. */
export function dropCaps(segments: Segment[], body: number) {
  for (const cap of segments.filter((s) => s.size > 1.8 * body && /^\p{Lu}$/u.test(s.text))) {
    const next = segments
      .filter((s) => s !== cap && s.x0 >= cap.x1 - 2 && s.x0 - cap.x1 < 2 * body && s.y <= cap.y + 2 && s.y > cap.y - 1.1 * cap.size)
      .sort((a, b) => a.y - b.y)[0];
    if (!next) continue;
    next.text = cap.text + next.text;
    next.x0 = cap.x0;
    segments = segments.filter((s) => s !== cap);
  }
  return segments;
}

export function segments(page: RawPage): Segment[] {
  const list = segmentsOf(rowsOf(page));
  for (const dot of page.dots ?? []) {
    const [x, y] = [dot.x + dot.width, dot.y + dot.height / 2];
    const beside = list.find((s) => s.x0 > x && s.x0 - x < 2.2 * s.size && y < s.y && y > s.y - 0.75 * s.size && dot.width < 0.7 * s.size);
    if (!beside || ITEM.test(beside.text)) continue;
    beside.text = "• " + beside.text;
    beside.x0 = dot.x;
  }
  return list;
}
export const bodySize = (all: Segment[]) => usual(all.map((s) => [s.size, s.text.length]));

// ---- columns ---------------------------------------------------------------

/** Parts of the page one after another, each a single column. */
export function columns(all: Segment[], body: number): Segment[][] {
  if (all.length < 6) return all.length ? [all] : [];
  const [left, right] = [Math.min(...all.map((s) => s.x0)), Math.max(...all.map((s) => s.x1))];
  const sorted = [...all].sort((a, b) => a.y - b.y || a.x0 - b.x0);
  let best: { x: number; score: number } | undefined;
  const scores: { x: number; score: number }[] = [];
  for (let x = left + 3 * body; x < right - 3 * body; x += body / 4) {
    let score = 0;
    for (const band of bandsAt(sorted, x, body)) if (band.split && prose(band.segments, x, body)) score += Math.min(...sides(band.segments, x).map((s) => new Set(s.map((o) => Math.round(o.y))).size));
    scores.push({ x, score });
    if (score >= 4 && score > (best?.score ?? 0)) best = { x, score };
  }
  if (!best) return [sorted];
  // The middle of the first white strip with this score.
  const from = scores.findIndex((s) => s.score === best.score);
  let to = from;
  while (scores[to + 1]?.score === best.score) to++;
  const x = (scores[from].x + scores[to].x) / 2;
  const parts: Segment[][] = [];
  let whole: Segment[] = [];
  const flush = () => {
    if (whole.length) parts.push(...(whole.length < all.length ? columns(whole, body) : [whole]));
    whole = [];
  };
  for (const band of bandsAt(sorted, x, body))
    if (band.split && sides(band.segments, x).every((s) => s.length)) {
      flush();
      for (const side of sides(band.segments, x)) parts.push(...columns(side, body));
    } else whole.push(...band.segments);
  flush();
  return parts;
}
const sides = (list: Segment[], x: number) => [list.filter((s) => s.x1 <= x), list.filter((s) => s.x1 > x)];
/** The page cut from top to bottom into what crosses `x` and what doesn't. */
function bandsAt(sorted: Segment[], x: number, body: number) {
  const bands: { split: boolean; segments: Segment[] }[] = [];
  for (const s of sorted) {
    const split = !(s.x0 < x + 0.2 * body && s.x1 > x - 0.2 * body);
    if (bands.at(-1)?.split === split) bands.at(-1)!.segments.push(s);
    else bands.push({ split, segments: [s] });
  }
  // The short last line of a paragraph over the whole width stays with it.
  bands.forEach((band, i) => {
    const over = bands[i - 1];
    if (!band.split || !over) return;
    for (let [s, next] = band.segments; s; [s, next] = band.segments) {
      const last = over.segments.at(-1)!;
      const goesOn = Math.abs(s.size - last.size) < 0.3 && s.y - last.y < 1.45 * s.size && over.segments.some((o) => Math.abs(o.x0 - s.x0) < 2);
      if (!goesOn || (next && next.y - s.y < 0.6 * s.size)) break;
      over.segments.push(band.segments.shift()!);
    }
  });
  return bands.filter((b) => b.segments.length);
}
/** Whether both sides are running text and not the cells of a table. */
function prose(band: Segment[], x: number, body: number) {
  return sides(band, x).every((side) => {
    const width = Math.max(...side.map((s) => s.x1)) - Math.min(...side.map((s) => s.x0));
    if (width <= 9 * body || new Set(side.map((s) => Math.round(s.y))).size < 2) return false;
    // By letters: a formula is many small pieces, and says nothing against it.
    const letters = (list: Segment[]) => list.reduce((n, s) => n + s.text.length, 0);
    // Typewritten pages are set out with spaces, and rarely in columns.
    if (letters(side.filter((s) => s.mono)) > 0.5 * letters(side)) return false;
    return letters(side.filter((s) => s.x1 - s.x0 > 0.72 * width && s.text.length >= 20)) >= 0.5 * letters(side);
  });
}

// ---- blocks ----------------------------------------------------------------

function linesOf(column: Segment[]): Line[] {
  const lines: Line[] = [];
  for (const s of [...column].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
    const line = lines.at(-1);
    if (line && Math.abs(line.y - s.y) < 0.2 * s.size) line.segments.push(s);
    else lines.push({ segments: [s], x0: s.x0, x1: s.x1, y: s.y, size: s.size, bold: s.bold, mono: s.mono });
  }
  for (const l of lines) {
    if (rightToLeft(l.segments.map((s) => s.text).join(""))) l.segments.sort((a, b) => b.x0 - a.x0);
    else l.segments.sort((a, b) => a.x0 - b.x0);
    l.x0 = Math.min(...l.segments.map((s) => s.x0));
    l.x1 = Math.max(...l.segments.map((s) => s.x1));
    l.size = usual(l.segments.map((s) => [s.size, s.text.length]));
    l.bold = l.segments.every((s) => s.bold);
    l.mono = l.segments.every((s) => s.mono);
  }
  return lines;
}
const wordsOf = (line: Line) => line.segments.map((s) => s.text).join(" ");

/** The rows of a table that starts with this line, and how many lines they take. */
function tableAt(lines: Line[], from: number, leading: number): { rows: string[][]; taken: number } | null {
  let end = from;
  const several = (l: Line) => l.segments.length > 1 && !LEADERS.test(wordsOf(l));
  if (!several(lines[from]) || lines[from].mono) return null;
  while (end + 1 < lines.length) {
    const [line, next] = [lines[end], lines[end + 1]];
    if (next.y - line.y > 2.6 * Math.max(leading, 1.2 * line.size)) break;
    const cell = !several(next) && next.y - line.y < 1.5 * leading && lines[from].segments.some((s) => Math.abs(s.x0 - next.x0) < 0.5 * s.size) && !!lines[end + 2] && several(lines[end + 2]) && lines[end + 2].y - next.y < 2 * leading;
    if (!several(next) && !cell) break;
    end++;
  }
  const part = lines.slice(from, end + 1);
  if (part.length < 2) return null;
  // Its columns: where the cells of the fullest rows stand above each other.
  const most = Math.max(...part.map((l) => l.segments.length));
  const strips: { x0: number; x1: number }[] = [];
  const full = part.filter((l) => l.segments.length === most);
  for (const s of full.flatMap((l) => l.segments).sort((a, b) => a.x0 - b.x0)) {
    const last = strips.at(-1);
    if (last && s.x0 < last.x1 + 0.3 * s.size) last.x1 = Math.max(last.x1, s.x1);
    else strips.push({ x0: s.x0, x1: s.x1 });
  }
  if (strips.length !== most || (part.length < 3 && most < 3) || (full.length < 2 && part.length < 4)) return null;
  const column = (s: Segment) => {
    const shared = strips.map((c) => Math.min(c.x1, s.x1) - Math.max(c.x0, s.x0));
    const at = shared.indexOf(Math.max(...shared));
    return { at, over: shared.filter((v) => v > 0.5 * s.size).length };
  };
  // A heading over several columns stands above the table.
  if (part[0].segments.some((s) => column(s).over > 1)) return null;
  const rows: string[][] = [];
  let y = part[0].y;
  for (const line of part) {
    const cells = Array<string>(most).fill("");
    for (const s of line.segments) {
      const { at } = column(s);
      cells[at] = cells[at] ? cells[at] + " " + s.text : s.text;
    }
    // A cell that goes on in the next line.
    if (rows.length > 0 && !cells[0] && line.y - y < 1.35 * leading) for (const [i, c] of cells.entries()) rows.at(-1)![i] = joinWords(rows.at(-1)![i], c);
    else rows.push(cells);
    y = line.y;
  }
  return rows.length < 2 ? null : { rows, taken: part.length };
}

const ITEM = /^([•◦▪■●○‣∙·*–—➢✓❖-]|\(?(?:\d{1,2}|[a-zA-Z]|[ivx]{1,4})[.)])\s+(?=\S)/;
export const CAPTION = /^(?:fig(?:ure|\.)|table|listing|algorithm|scheme|plate|abb(?:ildung|\.)|tab(?:elle|\.)|tableau|hình|bảng|图|圖|表|図)\s*(?:[A-Z]\.?)?\d+(?:[.\-–]\d+)*\s*(?:[.:|–—-]|\s\p{Lu}|$)/iu;
const NOTE = /^(?:[⁰¹²³⁴⁵⁶⁷⁸⁹]+|\d{1,3}|[*†‡§¶]+)(?=\s*\S)/;
const LEADERS = /(?:\s?[.·…]){4,}\s*/;
const hasWordEnd = (text: string) => /[.!?:;…。！？"”’)\]]$/.test(text);

/** The blocks of one column. */
export function blocks(column: Segment[], body: number, foot: number): Block[] {
  const lines = linesOf(column);
  const out: Block[] = [];
  if (!lines.length) return out;
  const steps = lines.slice(1).map((l, i) => (Math.abs(l.size - lines[i].size) < 0.5 && l.y - lines[i].y < 2.2 * l.size ? l.y - lines[i].y : 0));
  const leading = median(steps.filter((s) => s > 0.8 * body)) || 1.2 * body;
  const left = usual(lines.filter((l) => !l.mono).map((l) => [l.x0, l.x1 - l.x0]), 1);
  const right = [...lines].map((l) => l.x1).sort((a, b) => a - b)[Math.floor(0.9 * (lines.length - 1))];
  let step = 0;
  let last: Line | undefined;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const block = out.at(-1);
    const gap = last ? line.y - last.y : Infinity;
    const table = tableAt(lines, i, leading);
    if (table) {
      const end = lines[i + table.taken - 1];
      out.push({ kind: "table", lines: [], rows: table.rows, x0: line.x0, y0: line.y - line.size, y1: end.y, size: line.size, bold: false, full: false, indented: false });
      i += table.taken - 1;
      last = undefined;
      continue;
    }
    if (line.mono && !ITEM.test(wordsOf(line))) {
      // Code keeps its lines and how far they are set in.
      const next = block?.kind === "code" && gap < 3.2 * line.size;
      const width = median(line.segments.map((s) => (s.x1 - s.x0) / Math.max(1, s.text.length))) || 0.6 * line.size;
      let text = "";
      for (const s of line.segments) text = text.padEnd(Math.max(text ? text.length + 1 : 0, Math.round((s.x0 - (next ? block.x0 : line.x0)) / width))) + s.text;
      if (next) {
        if (gap > 1.7 * (step || leading)) block.lines.push("");
        else step = gap;
        block.lines.push(text);
        block.y1 = line.y;
      } else out.push({ kind: "code", lines: [text], x0: line.x0, y0: line.y - line.size, y1: line.y, size: line.size, bold: false, full: false, indented: false });
      last = line;
      continue;
    }
    let text = wordsOf(line);
    const big = line.size > 1.12 * body;
    const sameKind = block && last && block.kind !== "table" && block.kind !== "code" && Math.abs(line.size - last.size) <= 0.08 * last.size && (line.bold === last.bold || (block.lines.length > 1 && !big && !last.bold));
    // The first word would have fitted on the line before: the break was meant.
    const word = (line.x1 - line.x0) * Math.min(1, (text.split(" ")[0].length + 1) / text.length);
    const meant = last !== undefined && last.x1 + word < right - 0.6 * body && !/[-‐­]$/.test(wordsOf(last));
    const item = ITEM.exec(text);
    const number = item && /^\(?(\d+)/.exec(item[1])?.[1];
    // "… default is" / "2) and" is no list.
    const counts = !number || number === "1" || !last || out.some((b) => b.marker?.replace(/\D/g, "") === String(Number(number) - 1)) || (meant && !out.some((b) => b.marker));
    const next = lines[i + 1];
    const listed =
      item &&
      counts &&
      (!number || !last || block?.kind === "item" || meant || gap > 1.2 * leading || hasWordEnd(wordsOf(last))) &&
      (!last || block?.kind === "item" || meant || gap > 1.2 * leading || /:$/.test(wordsOf(last)) || (next && next.x0 > line.x0 + 0.6 * body && next.y - line.y < 1.4 * leading) || line.x0 > left + 0.8 * body) &&
      !(item[1].length > 1 && /^[A-Z]\.$/.test(item[1]) && block && !meant && gap < 1.2 * leading);
    const usualStep = step || leading * Math.max(1, line.size / body);
    const hanging = block?.kind === "item" ? line.x0 < block.x0 + 0.3 * body && !item : false;
    const ended = last !== undefined && (meant || hasWordEnd(wordsOf(last)));
    const indent = last !== undefined && ended && block?.kind !== "item" && line.x0 > last.x0 + 0.7 * body && last.x0 < left + 0.5 * body && line.x0 < left + 4 * body;
    // Back from an entry whose later lines are set in.
    const entry = block?.kind === "text" && block.lines.length > 1 && last !== undefined && last.x0 > block.x0 + 0.7 * body && line.x0 < block.x0 + 0.3 * body;
    const lead = LEADERS.test(text) || (last && LEADERS.test(wordsOf(last)));
    const starts =
      !sameKind || gap <= 0 || gap > 1.28 * usualStep || (gap > 1.75 * line.size && !step) || listed || (hanging && (meant || gap > 1.1 * leading)) || (indent && !big) || (entry && !big) || (meant && !big && !line.bold && (hasWordEnd(wordsOf(last!)) || lead || /^[\p{Lu}\p{N}]/u.test(text))) || lead || CAPTION.test(text) && meant;
    if (!starts) {
      block.lines.push(text);
      block.y1 = line.y;
      block.full = line.x1 > right - 3 * body;
      block.bold &&= line.bold;
      step = gap;
      last = line;
      continue;
    }
    step = 0;
    const small = line.size <= 0.95 * body;
    const raised = line.segments[0].raised;
    const note = NOTE.test(text) && line.y > foot && (small || raised) && (raised || gap > 1.2 * leading || block?.kind === "note" || !block);
    const kind = note || (block?.kind === "note" && small && !CAPTION.test(text)) ? "note" : listed ? "item" : CAPTION.test(text) ? "caption" : "text";
    let marker: string | undefined;
    if (kind === "item") {
      marker = item![1];
      text = text.slice(item![0].length);
    }
    if (kind === "text" && LEADERS.test(text)) text = text.replace(LEADERS, " … ");
    out.push({ kind, lines: [text], x0: line.x0, y0: line.y - line.size, y1: line.y, size: line.size, bold: line.bold, full: line.x1 > right - 3 * body, indented: line.x0 > left + 0.7 * body, ...(marker ? { marker } : {}) });
    last = line;
  }
  return out;
}

const NO_SPACES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}　-〿＀-￯]/u;
const APART = new Set("self non well half cross so ex all high low long short multi quasi post pre two three four one first second".split(" "));
/** Puts two lines together. A word divided at the end of the first is one
    again, unless its hyphen is its own: `words` are those of the document. */
export function joinWords(a: string, b: string, words?: Set<string>): string {
  if (!a || !b) return a || b;
  if (a.endsWith("­")) return a.slice(0, -1) + b;
  const cut = /(\p{L}+)[-‐]$/u.exec(a);
  const go = /^\p{Ll}[\p{L}'’]*/u.exec(b)?.[0];
  if (cut && go) {
    const [one, two] = [cut[1].toLowerCase(), go.toLowerCase()];
    const has = (w: string) => words?.has(w) ?? false;
    const own = !has(one + two) && (has(one + "-" + two) || APART.has(one) || (one.length > 3 && two.length > 3 && has(one) && has(two)));
    return (own ? a : a.slice(0, -1)) + b;
  }
  if (cut && /^\p{Lu}/u.test(b)) return a + b;
  if (NO_SPACES.test(a.at(-1)!) && NO_SPACES.test(b[0])) return a + b;
  if (/\S—$/.test(a) || (/^—\S/.test(b) && !/\s$/.test(a)) || /\bhttps?:\/\/\S*[/\-_.=&?]$/.test(a)) return a + b;
  return a + " " + b;
}
