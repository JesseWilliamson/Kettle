// A note's properties: the YAML between two lines of --- at its top, as
// Obsidian writes them. Only the property that changes is written anew; every
// other line stays as it is, understood or not. The server uses this too.

export type Property = {
  key: string;
  /** Its value as words, for showing. */
  value: string;
  /** Its lines among those of the YAML. */
  from: number;
  to: number;
};
const OPEN = /^---[ \t]*(?:\r?\n)/;
const KEY = /^([^\s#:'"[\]{},&*!|>%@`-][^:]*?|"[^"]*"|'[^']*')[ \t]*:(?=[ \t]|$)[ \t]*(.*)$/;

/** The properties with the lines of --- around them, and the rest. */
export function splitFront(text: string): { front: string; body: string } {
  const none = { front: "", body: text };
  const open = OPEN.exec(text)?.[0];
  if (!open) return none;
  const close = /(?:^|\n)---[ \t]*(?:\r?\n|$)/.exec(text.slice(open.length));
  if (!close) return none;
  const end = open.length + close.index + close[0].length;
  const inside = text.slice(open.length, open.length + close.index).replace(/\r$/, "");
  // Two rules with text between them aren't properties.
  let keyed = false;
  for (const line of inside.split(/\r?\n/)) {
    if (/^\s*(?:#.*)?$/.test(line)) continue;
    if (KEY.test(line)) keyed = true;
    else if (!keyed || !/^(?:[ \t]|-(?:[ \t]|$)|[\]}])/.test(line)) return none;
  }
  if (!keyed && inside.trim()) return none;
  return { front: text.slice(0, end), body: text.slice(end) };
}
const linesOf = (front: string) => {
  const lines = front.split("\n");
  // Without the two lines of ---, and what comes after the second.
  const last = lines.findLastIndex((l) => /^---[ \t]*\r?$/.test(l));
  return { before: lines.slice(0, 1), inside: lines.slice(1, last), after: lines.slice(last) };
};
const unquote = (value: string) => {
  const v = value.trim();
  if (/^"(?:[^"\\]|\\.)*"$/.test(v)) {
    try {
      return String(JSON.parse(v));
    } catch {
      return v.slice(1, -1);
    }
  }
  return /^'.*'$/.test(v) && v.length > 1 ? v.slice(1, -1).replaceAll("''", "'") : v;
};
/** Without a comment at its end. */
const uncommented = (value: string) => (/^["']/.test(value) ? value : value.replace(/(?:^|[ \t]+)#.*$/, "")).trim();
/** `a, "b, c"` as its parts. */
const parted = (inside: string) => (inside.match(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,"'\s][^,]*/g) ?? []).map(unquote).filter(Boolean);

function read(inside: string[]) {
  const all: (Property & { list?: string[] })[] = [];
  for (const [i, raw] of inside.entries()) {
    const m = KEY.exec(raw.replace(/\r$/, ""));
    if (m) all.push({ key: unquote(m[1]), value: uncommented(m[2]), from: i, to: i + 1 });
    else if (all.length && raw.trim() && !/^\s*#/.test(raw)) all.at(-1)!.to = i + 1;
  }
  for (const p of all) {
    const more = inside.slice(p.from + 1, p.to).map((l) => uncommented(l.trim()));
    const flow = [p.value, ...more].join(" ").trim();
    if (flow.startsWith("[") && flow.endsWith("]")) p.list = parted(flow.slice(1, -1));
    else if (!p.value && more.length && more.every((l) => /^-(?:\s|$)/.test(l))) p.list = more.map((l) => unquote(l.slice(1))).filter(Boolean);
    p.value = p.list ? p.list.join(", ") : /^[|>][+-]?\d?$/.test(p.value) || !p.value ? more.join(" ") : [unquote(p.value), ...more].join(" ").trim();
  }
  return all;
}
/** What is written in the properties, in its order. */
export const properties = (front: string): Property[] => (front ? read(linesOf(front).inside).map(({ list: _, ...p }) => p) : []);

const bare = (tag: string) => tag.replace(/^#+/, "").trim();
/** The values of a property that can have several. */
const several = (front: string, key: RegExp, between: RegExp) =>
  (front ? read(linesOf(front).inside) : []).filter((p) => key.test(p.key)).flatMap((p) => p.list ?? p.value.split(between));
/** The tags in the properties, without #. */
export const tagsOfFront = (front: string) => distinct(several(front, /^tags?$/i, /[,\s]+/).map(bare).filter(Boolean));
/** Other names of the note. */
export const aliasesOf = (front: string) => distinct(several(front, /^alias(?:es)?$/i, /,/).map((name) => name.trim()).filter(Boolean));
/** The first of each, whichever way its letters are written. */
export function distinct(tags: string[]) {
  const seen = new Map(tags.toReversed().map((t) => [t.toLowerCase(), t]));
  return tags.filter((t) => seen.get(t.toLowerCase()) === t && seen.delete(t.toLowerCase()));
}
export function propertyOf(front: string, key: string): string {
  return properties(front).find((p) => p.key.toLowerCase() === key)?.value ?? "";
}

/** A word that YAML reads as itself. */
const plain = (value: string) =>
  /^[\p{L}\p{N}\p{Extended_Pictographic}_/][\p{L}\p{M}\p{N}\p{Extended_Pictographic}‍️\u{1f3fb}-\u{1f3ff}\u{1f1e6}-\u{1f1ff}_/ -]*$/u.test(value) &&
  !/\s$|^(?:true|false|null|yes|no|on|off|[\d_.]+(?:e\d+)?|0x[\da-f]+|\d{4}-\d\d?-\d\d?.*)$/i.test(value);
const written = (value: string) => (plain(value) || /^[\u{1f1e6}-\u{1f1ff}\p{Extended_Pictographic}‍️]+$/u.test(value) ? value : JSON.stringify(value));

/** The text with one property set, or taken out when there is no value. */
export function setProperty(text: string, key: string, value: string | string[] | undefined): string {
  const { front, body } = splitFront(text);
  const gone = value === undefined || value.length === 0;
  const eol = /\r\n/.test(front || text) ? "\r\n" : "\n";
  const { before, inside, after } = front ? linesOf(front) : { before: ["---" + eol.slice(0, -1)], inside: [], after: ["---" + eol.slice(0, -1), ""] };
  const all = read(inside);
  const old = all.find((p) => p.key.toLowerCase() === key || (key === "tags" && /^tag$/i.test(p.key)));
  if (gone && !old) return text;
  const cr = eol.slice(0, -1);
  let lines: string[] = [];
  if (!gone && Array.isArray(value)) {
    const first = old && inside[old.from].replace(/\r$/, "");
    const step = old && /^([ \t]*)-/.exec(inside[old.from + 1] ?? "")?.[1];
    if (old && /:\s*\[.*\]\s*$/.test(first!) && old.to === old.from + 1) lines = [`${old.key}: [${value.map(written).join(", ")}]`];
    else lines = [(old?.key ?? key) + ":", ...value.map((v) => (step ?? "  ") + "- " + written(v))];
  } else if (!gone) lines = [`${old?.key ?? key}: ${value === "true" ? value : written(value as string)}`];
  const [from, to] = old ? [old.from, old.to] : [inside.length, inside.length];
  const next = [...inside.slice(0, from), ...lines.map((l) => l + cr), ...inside.slice(to)];
  // The last property takes the lines around them along.
  if (!next.some((l) => l.trim())) return body.replace(/^(?:[ \t]*\r?\n)+/, "");
  return [...before, ...next, ...after].join("\n") + body;
}
