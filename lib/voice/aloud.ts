// What is said of a reply when it is read aloud. Markdown is taken off, maths is
// put in words, and what only works on a screen is mentioned instead. The text
// is cut into sentences as it streams in, never inside a formula or a code block,
// and a sentence at the phrases of a language being learnt, which have a voice of
// their own (phrases.ts).
import type { Question } from "@/lib/schema/chat";
import { marksAt, settled, unmarked } from "@/lib/speech/marks";
import { sayMaths } from "./maths";
import { sayNumbers } from "./numbers";

/** What is read in one go: a sentence, or a piece of one. `maths`: how it is
    written, where it holds maths that a model can put in better words than the
    rules here (spoken-maths.ts). `lang`: it is a phrase of this language, for the
    voice that says those. `to`: where it ends in the reply. */
export type Sentence = { said: string; maths?: string; lang?: string; to?: number };

/** The name of what a [[…]] stands for: a proposition, a page or a diagram. Sources on the web ([[w_…]]) are only shown. */
export type NameOf = (id: string) => string | undefined;
/** Whether the phrases of a language are read by themselves. The others stay in their sentence. */
export type Apart = (lang: string) => boolean;
/** Finds the phrases in a line that the teacher forgot to mark, and where they are in it:
    the ones that the page underlines (lib/markdown.ts). Undefined where there can't be any. */
export type Find = (line: string) => Mark[] | undefined;
type Mark = ReturnType<typeof marksAt>[number];

const MATHS = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(\S(?:[^$\n]*?\S)?)\$(?!\d)/g;
const CODE = /(`+)(.+?)\1/g;
/** How a word is pronounced, in phonetic letters: /sin˧ tɕaːw˨˩/ or [sin˧]. The word is
    said beside it, and a voice would spell this out. Some of those letters are ordinary
    ones elsewhere: they count between slashes, and not in hunde/køer/katte or [α, β]. */
const PHONETIC = /(?<![\p{L}\p{N}])\/[^/\n]*[ɐ-˿ŋθðæøœχβ][^/\n]*\/(?![\p{L}\p{N}])|\[[^[\]\n]*[ɐ-˿ŋ][^[\]\n]*\]/gu;
const REFERENCE = /\[\[([nidsw]_[A-Za-z0-9]{4,40})(?:\|([^\]\n]{0,200}))?\]\]/g;
/** Words a sentence can't stop after, so what follows has to be said. */
const LEADS_ON = /(?:^|\s)(?:a|an|the|of|from|by|see|with|on|in|to|is|are|so|and|or|that|this|than|like|as|use|using|called)\s*$/i;

/** Maths outside a formula. */
const SIGNS = /[²³¹⁰⁴-⁹⁺⁻ⁿ₀-₉√∫∑∏∂∞∈∉⊂∪∩∀∃∴∵≈≡≠≤≥±×÷→⇒⇔↔]|[\p{L}\d)]\^[\p{L}\d({]/u;
/** Nothing to phrase: a letter or a number. */
const PLAIN = /^\s*(?:[a-zA-Z]|-?\d[\d.,]*|\\[a-zA-Z]{2,7})\s*$/;
export function holdsMaths(source: string) {
  const formulas = [...source.matchAll(MATHS)].map(([, a, b, c, d]) => a ?? b ?? c ?? d);
  return formulas.some((tex) => !PLAIN.test(tex)) || SIGNS.test(source.replace(MATHS, " "));
}

/** One line or sentence of Markdown as it is said, or with `written` only
    without its Markdown. */
export const sayText = (source: string, nameOf: NameOf = () => undefined, written = false): string => worded(wording(unmarked(source), nameOf, written));
/** Without a letter or a number there is nothing to say. */
const worded = (text: string) => (/[\p{L}\p{N}]/u.test(text) ? text : "");
function wording(source: string, nameOf: NameOf, written: boolean): string {
  let text = source;
  // Formulas and code are put aside, so that nothing below changes them.
  const kept: string[] = [];
  const keep = (said: string) => " " + String.fromCharCode(0xe000 + kept.push(said) - 1) + " ";
  text = text.replace(MATHS, (whole, a, b, c, d) => keep(written ? whole : sayNumbers(sayMaths(a ?? b ?? c ?? d))));
  text = text.replace(CODE, (_, __, code: string) => keep(code.replace(PHONETIC, "").replace(/[_{}()[\];]+/g, " ").trim()));
  let before = 0;
  text = text.replace(REFERENCE, (whole, id: string, label: string | undefined, at: number) => {
    const lead = text.slice(before, at);
    before = at + whole.length;
    if (id[0] !== "n") return "";
    const name = nameOf(id) ?? label;
    // A citation after its claim would only repeat it.
    return name && LEADS_ON.test(lead) ? name : "";
  });
  text = text
    .replace(/^\s*(?:>\s*)+/, "")
    .replace(/^\s*#{1,6}\s+/, "")
    .replace(/^\s*(?:[-*_]\s*){3,}$/, "")
    .replace(/^\s*[-*+]\s+(?:\[[ xX]\]\s+)?/, "")
    .replace(/^\s*(\d+)[.)]\s+/, "$1, ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\bhttps?:\/\/\S+/g, "the link on the screen")
    .replace(PHONETIC, "")
    .replace(/<\/?[a-zA-Z][^>]*>/g, "")
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[^\w*])[*_](\S(?:.*?\S)?)[*_](?!\w)/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+\-.!$])/g, "$1");
  if (!written)
    text = sayNumbers(text)
    .replace(/(\S)²/g, "$1 squared")
    .replace(/(\S)³/g, "$1 cubed")
    .replace(/\s*[—–]\s*(?=\D)/g, ", ")
    .replace(/\s*(→|⇒)\s*/g, " to ")
    .replace(/\s*∴\s*/g, " therefore ")
    .replace(/\s*∵\s*/g, " because ")
    .replace(/\s*×\s*/g, " times ")
    .replace(/\s*≈\s*/g, " is approximately ")
    .replace(/\s*≤\s*/g, " is at most ")
    .replace(/\s*≥\s*/g, " is at least ")
    .replace(/\s=\s/g, " equals ")
    .replace(/\p{Extended_Pictographic}️?/gu, "")
    .replace(/[*`#|]+/g, " ");
  const whole = (text: string) => text.replace(/[\ue000-\uefff]/g, (mark) => kept[mark.charCodeAt(0) - 0xe000] ?? "");
  text = (written ? text : whole(text))
    .replace(/\s+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.;:!?)])/g, "$1")
    .replace(/,+([.!?;:])/g, "$1")
    .replace(/,(\s*,)+/g, ",")
    .replace(/^[\s,.;:]+/, "")
    .trim();
  return written ? whole(text) : text;
}

/** Stands for a phrase while the rest of its sentence is put in words. */
const PLACE = 0xf000;
const PLACES = /([\uf000-\uf8ff])/;
/** Beside a phrase: its quotes and brackets, the comma after it, and the "’s" that
    nobody could say by itself. A colon or a comma before it stays: the voice hears
    from it that more is coming. */
const AFTER = /^(?:['’]?s(?![\p{L}\p{N}]))?[\s"'“”‘’«»„()[\],.;:!?…–—-]+/u;
const BEFORE = /[\s"'“‘«„([–—-]+$/;
/**
 * A sentence in the pieces that are read one after the other: "The word", then
 * "xin chào" in Vietnamese, then "means hello." It is put in words as a whole, so
 * that bold that goes over a phrase is still seen as a pair. `from`: where it is
 * in the reply. `found`: the phrases in it that aren't marked. The last piece has no
 * `to`: it ends where the sentence does.
 */
function cut(source: string, nameOf: NameOf, apart: Apart, from: number, found: Mark[]): Sentence[] {
  // In a formula or in code nothing is a phrase.
  const inside = [MATHS, CODE].flatMap((r) => [...source.matchAll(r)].map((m) => [m.index, m.index + m[0].length]));
  const marks = [...marksAt(source).filter((m) => !inside.some(([start, end]) => m.from > start && m.to < end)), ...found]
    .filter((m) => apart(m.phrase.lang))
    .sort((a, b) => a.from - b.from);
  let text = "";
  /** What is written between the phrases. */
  const between = [...marks, undefined].map((mark, i) => {
    const part = source.slice(marks[i - 1]?.to ?? 0, mark?.from);
    text += unmarked(part) + (mark ? String.fromCharCode(PLACE + i) : "");
    return part;
  });
  const said = wording(text, nameOf, false).split(PLACES);
  const written = between.some(holdsMaths) ? wording(text, nameOf, true).split(PLACES) : [];
  const beside = (part: string, i: number) => {
    if (!marks.length) return worded(part);
    if (i) part = part.replace(AFTER, "");
    if (i < said.length - 1) part = part.replace(BEFORE, "");
    // One that was opened before the phrase.
    return worded(part.includes("(") ? part : part.replace(/\)/g, ""));
  };
  const markOf = (place?: string) => (place ? place.charCodeAt(0) - PLACE : marks.length);
  const pieces = said.flatMap((part, i): Sentence[] => {
    if (i % 2) {
      const { phrase, to } = marks[markOf(part)];
      return [{ said: phrase.text, lang: phrase.lang, to: from + to }];
    }
    const next = markOf(said[i + 1]);
    const words = beside(part, i);
    const maths = holdsMaths(between[next]) && beside(written[i] ?? "", i);
    return words ? [{ said: words, ...(maths && { maths }), to: from + (marks[next]?.from ?? 0) }] : [];
  });
  if (pieces.length) delete pieces.at(-1)!.to;
  return pieces;
}

/** Dots that end no sentence. */
const SHORT = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|Dr|Mr|Mrs|Ms|Prof|St|Fig|Eq|No|p|pp|[A-Z])\.$/;
/** What a phrase can stand in that isn't marked, and what may be the beginning of that. */
const HOLDS = /\*\*[^*\n]+\*\*|\*[^*\s][^*\n]*\*|"[^"\n]+"|“[^“”\n]+”|„[^„“”\n]+[“”]|«[^«»\n]+»|‘[^‘’\n]+’|「[^「」\n]+」/g;
const OPENS = /\*(?=[\p{L}\p{N}"“„«‘「¿¡(])|["“„«‘「]/u;
/** Without formulas, code and links: their dots and quotes don't count. */
const plainly = (line: string) => line.replace(MATHS, blank).replace(CODE, blank).replace(/\[[^\]\n]*\]\([^)\n]*\)/g, blank);
/** The end of the first sentence of a line, or -1. `found`: the phrases in it that aren't
    marked, which are never cut. `held`: from there on one may still be coming. */
function sentenceEnd(line: string, { found, held }: { found: Mark[]; held: number }): number {
  let plain = plainly(line);
  for (const { from, to } of found) plain = plain.slice(0, from) + blank(plain.slice(from, to)) + plain.slice(to);
  // One that is still open may hold anything.
  const open = Math.min(held, ...[/\$(?![\s\d])/, /`/, /\\[([]/, /\[[^\]]*$/, /\]\([^)\n]*$/].map((r) => plain.search(r)).map((i) => (i < 0 ? Infinity : i)));
  for (const m of plain.matchAll(/[.!?…]+["'”’)\]*_]*(?=\s)/g)) {
    const end = m.index + m[0].length;
    if (end > open) return -1;
    const head = plain.slice(0, m.index + 1);
    if (SHORT.test(head) || /^\s*\d+\.$/.test(head)) continue;
    return end;
  }
  return -1;
}
const blank = (s: string) => "x".repeat(s.length);

export const onScreen = {
  code: "The code is on the screen.",
  table: "There’s a table on the screen.",
  page: (title?: string) => "There’s an interactive page on the screen" + (title ? ": " + title + "." : "."),
  diagram: (title?: string) => "There’s a diagram on the screen" + (title ? ": " + title + "." : "."),
  /** By the first sentence of what it shows: it has no title. */
  sketch: (alt?: string) => "There’s a sketch on the screen" + (alt ? ": " + alt.split(/[.!?]\s/)[0].replace(/[.!?]+$/, "") + "." : "."),
};

/** What a finished reply has besides its text. `shown`: the pages, diagrams and sketches in it. */
export type Ending = { shown: string[]; failed: boolean; question?: Question };

/** A table that can still be followed by ear, such as one of words to learn. */
const MOST_ROWS = 12;
const MOST_COLUMNS = 4;
/** Phonetic spelling without slashes around it. Marked phrases aren't, whatever their letters. */
const BARE = /^(?!.*\]\(say:).*[ɐ-ʯˈˌːˑ˥-˩]/u;
const unsaid = (cell: string) => !worded(cell.replace(PHONETIC, "")) || BARE.test(cell);

/** Its rows as sentences of their cells, or undefined when it is larger. */
function rowsOf(table: string): { said: string; to: number }[] | undefined {
  let to = 0;
  const rows = table.trimEnd().split("\n").map((line) => {
    to += line.length + 1;
    const cells = line.trim().replace(/^\||(?<!\\)\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, "|").trim().replace(/[.,;]+$/, ""));
    return { cells, to: to - 1 };
  });
  // The second only draws a line below the first, the heading.
  const read = rows.filter(({ cells }) => !cells.every((cell) => /^:?-*:?$/.test(cell)));
  // A column that says how words are pronounced, or only has ticks, goes with its heading.
  const columns = Array.from({ length: Math.max(...rows.map(({ cells }) => cells.length)) }, (_, i) => i).filter((i) => {
    const filled = read.slice(1).flatMap(({ cells }) => cells[i] || []);
    return !filled.length || filled.filter(unsaid).length <= filled.length / 2;
  });
  if (read.length > MOST_ROWS + 1 || columns.length > MOST_COLUMNS) return;
  return read.map(({ cells, to }) => ({ said: columns.flatMap((i) => cells[i] || []).join(", ") + ".", to }));
}

/** Reads a reply that is still being written. `read` takes all of it so far and
    returns the sentences that are new and complete. `tables`: small ones are read,
    and not only mentioned. */
export function createReader(nameOf: NameOf = () => undefined, apart: Apart = () => true, find?: Find, tables = false) {
  let at = 0;
  const mentioned = new Set<string>();
  function mention(id: string): Sentence[] {
    if (mentioned.has(id)) return [];
    mentioned.add(id);
    return [{ said: id[0] === "i" ? onScreen.page(nameOf(id)) : id[0] === "s" ? onScreen.sketch(nameOf(id)) : onScreen.diagram(nameOf(id)) }];
  }
  /** The phrases that aren't marked in the rest of this line, by where they are in that.
      All of the line is looked at: what they stand in may have begun a sentence earlier. */
  function forgotten(text: string, whole = false): { found: Mark[]; held: number } {
    const start = text.lastIndexOf("\n", at - 1) + 1;
    const end = text.indexOf("\n", at);
    const line = text.slice(start, end < 0 ? undefined : end);
    const all = find?.(line);
    if (!all) return { found: [], held: Infinity };
    const found = all.flatMap((m) => (start + m.from >= at ? { ...m, from: start + m.from - at, to: start + m.to - at } : []));
    const opens = whole ? -1 : plainly(line).replace(HOLDS, blank).search(OPENS);
    return { found, held: opens < 0 ? Infinity : start + opens - at };
  }
  /** The next `length` characters, without line breaks inside, and the pages placed in them. */
  function say(text: string, length: number, found: Mark[]): Sentence[] {
    // Of a mark that broke off only the words are left.
    const piece = settled(text.slice(at, at + length));
    const placed = [...piece.matchAll(REFERENCE)].map((m) => m[1]).filter((id) => id[0] !== "n" && id[0] !== "w");
    const said = cut(piece, nameOf, apart, at, found.filter((m) => m.to <= length));
    at += length;
    return [...said, ...placed.flatMap(mention)];
  }
  function read(text: string, done = false): Sentence[] {
    const out: Sentence[] = [];
    let ended = 0;
    while (at < text.length) {
      for (; ended < out.length; ended++) out[ended].to ??= at;
      const rest = text.slice(at);
      const gap = /^\s+/.exec(rest);
      if (gap) {
        at += gap[0].length;
        continue;
      }
      const line = rest.indexOf("\n") < 0 ? rest : rest.slice(0, rest.indexOf("\n"));
      const whole = line.length < rest.length || done;
      const starts = !at || text.slice(text.lastIndexOf("\n", at - 1) + 1, at).trim() === "";
      if (starts) {
        // It may still become a fence, a table or display maths.
        if (!whole && /^(`{1,2}|~{1,2}|\$|\\)$/.test(line)) break;
        const fence = /^(```+|~~~+)/.exec(line)?.[1];
        if (fence) {
          const end = new RegExp("\\n {0,3}" + fence[0] + "{" + fence.length + ",} *(?=\\n|$)").exec(rest);
          if (!end && !done) break;
          at += end ? end.index + end[0].length : rest.length;
          out.push({ said: onScreen.code });
          continue;
        }
        if (line.startsWith("|")) {
          const table = /^(?:\|[^\n]*(?:\n|$))+/.exec(rest)![0];
          if (table.length === rest.length && !done) break;
          const rows = tables && rowsOf(table);
          if (rows) for (const { said, to } of rows) out.push(...cut(said, nameOf, apart, at, find?.(said) ?? []).map((piece) => ({ ...piece, to: at + to })));
          else out.push({ said: onScreen.table });
          at += table.length;
          continue;
        }
      }
      const display = /^(?:\$\$|\\\[)/.exec(rest);
      if (display) {
        const close = rest.indexOf(display[0] === "$$" ? "$$" : "\\]", 2);
        if (close < 0) {
          if (!done) break;
          at = text.length;
          continue;
        }
        at += close + 2;
        const tex = rest.slice(2, close).trim();
        const said = sayNumbers(sayMaths(tex));
        if (said) out.push({ said: said.replace(/,$/, "") + ".", ...(!PLAIN.test(tex) && { maths: "$$" + tex + "$$" }) });
        continue;
      }
      // A display formula further along the line is a piece of its own.
      const later = line.search(/\$\$|\\\[/);
      const until = later > 0 ? line.slice(0, later) : line;
      const phrases = forgotten(text, whole);
      const end = sentenceEnd(until + (later > 0 || line.length < rest.length ? "\n" : ""), phrases);
      if (end > 0) out.push(...say(text, end, phrases.found));
      else if (whole || later > 0) out.push(...say(text, until.length, phrases.found));
      else break;
    }
    for (; ended < out.length; ended++) out[ended].to ??= at;
    return out;
  }
  /** The phrases of a sentence that is still being written. */
  function coming(text: string): Sentence[] {
    const rest = text.slice(at);
    // A table isn't read.
    if (/[|\n]/.test(rest)) return [];
    const all = [...marksAt(rest), ...forgotten(text).found].sort((a, b) => a.from - b.from);
    return all.flatMap(({ phrase: { text, lang } }) => (apart(lang) ? { said: text, lang } : []));
  }
  /** Pages and diagrams of a finished reply that its text never placed. */
  const unplaced = (ids: string[]) => ids.flatMap(mention);
  return {
    read,
    coming,
    unplaced,
    /** What is said after the text of a finished reply. */
    ending: ({ shown, failed, question }: Ending): Sentence[] => [
      ...unplaced(shown),
      ...(failed ? [{ said: "That reply couldn’t be finished." }] : question ? sayQuestion(question, nameOf, apart) : []),
    ],
  };
}

/** A question as it is asked aloud. It gets only what is on the card. */
export function sayQuestion(question: Question, nameOf?: NameOf, apart: Apart = () => true): Sentence[] {
  const read = (text: string) =>
    createReader(nameOf, apart)
      .read(text, true)
      .map(({ to: _, ...sentence }) => sentence);
  const out: Sentence[] = read(question.question);
  // What there is to hear in another language comes after what to do.
  const hear = ({ text, lang }: { text: string; lang: string }) => void out.push({ said: text, ...(apart(lang) && { lang }) });
  if (question.kind === "say") hear(question.phrase);
  if (question.kind === "write") {
    const { task, lang, shown, meaning } = question;
    // The page doesn't have the sentence of something to listen to: the card plays it.
    if ((task === "understand" || task === "copy") && shown) hear({ text: shown, lang });
    // What stands there in their own language, and never the answer.
    const theirs = task === "translate" ? shown : meaning;
    if (theirs) out.push(...read(theirs));
  }
  if (question.kind === "choice")
    question.options.forEach((option, i) => {
      // An option is read in one go: its letter belongs to it.
      const parts = createReader(nameOf).read(unmarked(option), true);
      const whole = (part: (s: Sentence) => string) => (i === question.options.length - 1 && i ? "Or " : "") + String.fromCharCode(65 + i) + ": " + parts.map(part).join(" ").replace(/[.]$/, "") + ".";
      out.push({ said: whole((s) => s.said), ...(parts.some((s) => s.maths) && { maths: whole((s) => s.maths ?? s.said) }) });
    });
  return out;
}

/** A finished reply, from its first word to its last. It may have been written to be
    read on the screen, so a small table in it is read too. */
export function sayReply({ text, ...rest }: { text: string } & Ending, nameOf?: NameOf, apart?: Apart, find?: Find): Sentence[] {
  const reader = createReader(nameOf, apart, find, true);
  return [...reader.read(text, true), ...reader.ending(rest)];
}
/** Whether a text has words to read, and isn't only a picture. */
export const hasWords = (text: string) => /[\p{L}\p{N}]/u.test(text.replace(REFERENCE, ""));

/** Pieces short enough for a voice that stops after about 15 seconds. */
export function shortPieces(text: string, most = 180): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > most) {
    const head = rest.slice(0, most + 1);
    const cut = [/^[\s\S]*[;:.!?](?=\s)/, /^[\s\S]*,(?=\s)/, /^[\s\S]*(?=\s)/].map((r) => r.exec(head)?.[0].length ?? 0).find((n) => n > most / 3) ?? most;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...out, rest] : out;
}
