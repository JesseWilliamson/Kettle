// What is on a plot in words, for the teacher, who gets it with the picture:
// the exact formulas, values and ranges, which can't be read off a picture. The
// same plot always gives the same text, because the prompt cache depends on it.
import { colors, isCustom, rgb } from "@/lib/draw/palette";
import { asDrawn, endOf } from "./folders";
import { isTeachers } from "./hand";
import { shownName } from "./read";
import type { Doing, Reading } from "./sheet";
import { isEmptyRow, SLIDER, type Folder, type Look, type Maths, type Picture, type Plot, type Span, type Table } from "./state";
import { logsOf } from "./view";

/** The server takes 4,000 characters, as of a drawing. */
const MOST = 3900;
const MOST_FORMULA = 600;
/** How many lines of a table are written, fewer when everything together is too long. */
const LINES = [30, 12, 5];

const cut = (text: string, most: number) => (text.length > most ? text.slice(0, most).toWellFormed() + "…" : text);
/** On one line, so that nothing typed looks like a row of its own. */
const line = (text: string, most: number) => cut(text.replace(/\s+/g, " ").trim(), most);
const formula = (latex: string) => `$${line(latex, MOST_FORMULA)}$`;
const number = (v: number, digits = 5) => String(Number(v.toPrecision(digits)));

/** To a hundredth of what is in view: where exactly it was moved to says nothing. */
function range([from, to]: Span, log = false) {
  if (log) return `from ${number(10 ** from, 3)} to ${number(10 ** to, 3)} (logarithmic)`;
  const places = Math.min(100, Math.max(0, 2 - Math.floor(Math.log10(to - from))));
  const [a, b] = [from, to].map((v) => (Math.abs(v) >= 1e9 ? number(v) : String(Number(v.toFixed(places)))));
  return `from ${a} to ${b}`;
}

const NAMES: Record<string, string> = { $ink: "black", $grape: "magenta" };
const HUES = ["$red", "$orange", "$yellow", "$green", "$teal", "$cyan", "$blue", "$purple", "$grape", "$pink"];
function hue(color: string) {
  const [r, g, b] = rgb(color)!;
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (max - min < 24) return;
  return (60 * (max === r ? (g - b) / (max - min) + 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4)) % 360;
}
/** What a curve's colour is called where the picture is: on white paper. */
function colour(name: string, accent?: string): string {
  if (isCustom(name)) return name.slice(1);
  if (name !== "$accent") return NAMES[name] ?? name.slice(1);
  const own = accent && rgb(accent) ? hue(accent) : undefined;
  if (own === undefined) return accent ? "grey" : "the accent colour";
  const all = colors({ dark: false, accent: accent! });
  const away = (other: string) => Math.abs(((hue(all[other])! - own + 540) % 360) - 180);
  return colour(HUES.reduce((best, next) => (away(next) < away(best) ? next : best)));
}

const several = (all: string[], most = 6) => all.slice(0, most).join(", ") + (all.length > most ? ` … ${all.length} in all` : "");
/** What an action does as things are now. */
const does = (doing: Doing[]) => (doing.length ? doing.map((d) => `${shownName(d.name)} to ${formula(d.latex)}`).join(" and ") : "nothing");
/** How something looks, as far as it helps to find it in the picture. */
const look = ({ color, tint, line: style, dot, label, hidden, opacity, fill }: Look, accent?: string, words?: string | string[], tints?: string[]) => [
  tint && tints ? `coloured by “${line(tint, 80)}” (${several(tints)})` : colour(color, accent),
  ...(style && style !== "solid" ? [style] : []),
  ...(dot === "open" ? ["open dots"] : dot === "cross" ? ["crosses"] : []),
  ...(opacity ? [`${Math.round(opacity * 100)}% opaque`] : []),
  ...(fill === undefined ? [] : [`shaded ${Math.round(fill * 100)}%`]),
  ...(label ? [`label “${line(typeof words === "string" ? words : label, 80)}”`] : []),
  ...(hidden ? ["hidden"] : []),
];

function maths(row: Maths, reading: Reading, accent?: string) {
  const { wrong, needs, slider, value, ranges, fit, says, labels, acts, click, swatch, tone, tints } = reading;
  const about: string[] = [];
  if (wrong) about.push("not drawn: " + line(wrong, 200));
  else if (needs?.length) about.push(`not drawn: ${needs.map(shownName).join(", ")} without a value`);
  else if (acts) about.push(`an action, which would now set ${does(acts)}${row.every ? `, repeated every ${number(row.every)} s once it is started` : ""}`);
  else if (swatch) about.push(`${swatch.length > 1 ? "colours" : "a colour"}: ${several(swatch)}`);
  else if (tone) about.push(`a tone of ${tone.hz.map((v) => number(v)).join(", ")} Hz, heard when it is played`);
  else if (slider !== undefined) {
    const { min, max, step } = row.slider ?? SLIDER;
    about.push(`slider from ${number(min)} to ${number(max)}` + (step ? `, step ${number(step)}` : ""));
  } else {
    if (value !== undefined) about.push("value " + line(value, 200));
    if (fit) about.push(`best fit ${fit.params.map((p) => `${shownName(p.name)} = ${number(p.value)}`).join(", ")}, R² = ${number(fit.r2, 4)}${row.logs ? " (by logarithms)" : ""}`);
    if (says) about.push(line(says, 600));
    for (const { name, range } of ranges ?? []) about.push(`${shownName(name)} from ${formula(range[0])} to ${formula(range[1])}`);
    about.push(...look(row, accent, labels?.[0], tints?.[0]));
    if (row.click) about.push(click ? `a click on it sets ${does(click)}` : "a click on it does nothing: its action has a mistake");
  }
  return `${formula(row.latex)}: ${about.join(", ")}`;
}

function table({ columns }: Table, { wrong, columns: worked = [], labels, tints }: Reading, most: number, accent?: string) {
  const heads = columns.map((c, i) => {
    const name = c.latex.trim() ? formula(c.latex) : i ? "(no name)" : "x";
    return i ? `${name} (${[...look(c, accent, labels?.[i], tints?.[i]), ...(c.joined ? ["joined"] : []), ...(worked[i] ? ["worked out"] : [])].join(", ")})` : name;
  });
  const cells = columns.map((c, i) => worked[i] ?? c.cells);
  const count = Math.max(0, ...cells.map((all) => all.findLastIndex((cell) => cell.trim()) + 1));
  const lines = Array.from({ length: Math.min(count, most) }, (_, i) => `(${cells.map((all) => line(all[i] ?? "", 24) || "empty").join(", ")})`);
  if (count > most) lines.push(`and ${count - most} more lines`);
  return `Table of ${heads.join(", ")}: ${lines.join(", ")}` + (wrong ? `. Not all of it is drawn: ${line(wrong, 200)}` : "");
}

function picture({ name, x, y, w, h, shape, hidden, click }: Picture, reading: Reading) {
  const about = [`its middle at (${line(x, 80)}, ${line(y, 80)})`, `${line(w, 80)} wide`, h ? `${line(h, 80)} high` : `${number(shape, 3)} times as high as wide`];
  if (hidden) about.push("hidden");
  if (reading.wrong) about.push("not drawn: " + line(reading.wrong, 200));
  if (click && reading.click) about.push(`a click on it sets ${does(reading.click)}`);
  return `Picture${name.trim() ? ` “${line(name, 100)}”` : ""}: ${about.join(", ")}`;
}
/** Its name, and which rows are in it. */
function folder({ text, hidden, closed }: Folder, from: number, to: number) {
  if (to < from && !text.trim()) return;
  const holds = to < from ? "empty" : to === from ? `holds row ${from}` : `holds rows ${from} to ${to}`;
  return `Folder “${line(text, 200)}”: ${[holds, ...(hidden ? ["hidden with all in it"] : []), ...(closed ? ["closed"] : [])].join(", ")}`;
}

/**
 * The text that goes with the picture. `accent` is the person's accent colour,
 * which is the first curve's; with it the text says what colour that is.
 */
export function describe(plot: Plot, readings: Record<string, Reading>, accent?: string): string {
  const { space, view, box, settings } = plot;
  const logs = logsOf(settings);
  const axes = (["x", "y", "z"] as const).slice(0, space ? 3 : 2).map((axis, i) => {
    const name = line(settings.names[i], 60);
    return `${axis}${name ? ` (“${name}”)` : ""} ${range(space ? box[axis] : view[axis as "x" | "y"], !space && logs[axis as "x" | "y"])}`;
  });
  const head = [space ? "3D" : "2D", ...axes, `angles in ${settings.degrees ? "degrees" : "radians"}`].join(", ");
  let all: string[] = [];
  for (const most of LINES) {
    all = asDrawn(plot.rows).flatMap((row, i, rows) => {
      // Numbered as in the list, where the person sees the empty ones too.
      const start = `${i + 1}. ` + (isTeachers(row) ? "(by the teacher) " : "");
      if (row.kind === "folder") return ((text) => (text ? start + text : []))(folder(row, i + 2, endOf(rows, i)));
      if (isEmptyRow(row)) return [];
      const reading = readings[row.id] ?? {};
      return start + (row.kind === "note" ? `Note: ${line(row.text, 600)}` : row.kind === "table" ? table(row, reading, most, accent) : row.kind === "picture" ? picture(row, reading) : maths(row, reading, accent));
    });
    if ([head, ...all].join("\n").length <= MOST) return [head, ...all].join("\n");
  }
  // Too much for one message: what comes first counts.
  let text = head;
  let kept = 0;
  for (; kept < all.length && text.length + all[kept].length + 40 <= MOST; kept++) text += "\n" + all[kept];
  return `${text}\n… and ${all.length - kept} more rows`;
}
