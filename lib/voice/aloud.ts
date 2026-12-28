// What is said of a reply when it is read aloud. Markdown is taken off, maths is
// put in words, and what only works on a screen is mentioned instead. The text
// is cut into sentences as it streams in, never inside a formula or a code block.
import type { Question } from "@/lib/schema/chat";
import { unmarked } from "@/lib/speech/marks";
import { sayMaths } from "./maths";
import { sayNumbers } from "./numbers";

/** What is read in one go. `maths`: how it is written, where it holds maths that
    a model can put in better words than the rules here (spoken-maths.ts). `to`:
    where it ends in the reply. */
export type Sentence = { said: string; maths?: string; to?: number };

/** The name of what a [[…]] stands for: a proposition, a page or a diagram. Sources on the web ([[w_…]]) are only shown. */
export type NameOf = (id: string) => string | undefined;

const MATHS = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(\S(?:[^$\n]*?\S)?)\$(?!\d)/g;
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
export function sayText(source: string, nameOf: NameOf = () => undefined, written = false): string {
  let text = unmarked(source);
  // Formulas and code are put aside, so that nothing below changes them.
  const kept: string[] = [];
  const keep = (said: string) => " " + String.fromCharCode(0xe000 + kept.push(said) - 1) + " ";
  text = text.replace(MATHS, (whole, a, b, c, d) => keep(written ? whole : sayNumbers(sayMaths(a ?? b ?? c ?? d))));
  text = text.replace(/(`+)(.+?)\1/g, (_, __, code: string) => keep(code.replace(/[_{}()[\];]+/g, " ").trim()));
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
  const whole = (text: string) => text.replace(/[\ue000-\uf8ff]/g, (mark) => kept[mark.charCodeAt(0) - 0xe000] ?? "");
  text = (written ? text : whole(text))
    .replace(/\s+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.;:!?)])/g, "$1")
    .replace(/,+([.!?;:])/g, "$1")
    .replace(/,(\s*,)+/g, ",")
    .replace(/^[\s,.;:]+/, "")
    .trim();
  if (written) text = whole(text);
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}

/** Dots that end no sentence. */
const SHORT = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|Dr|Mr|Mrs|Ms|Prof|St|Fig|Eq|No|p|pp|[A-Z])\.$/;
/** The end of the first sentence of a line, or -1. */
function sentenceEnd(line: string): number {
  // Dots in formulas, code and links don't count.
  const plain = line.replace(MATHS, blank).replace(/(`+)(.+?)\1/g, blank).replace(/\[[^\]\n]*\]\([^)\n]*\)/g, blank);
  // One that is still open may hold anything.
  const open = Math.min(...[/\$(?![\s\d])/, /`/, /\\[([]/, /\[[^\]]*$/, /\]\([^)\n]*$/].map((r) => plain.search(r)).map((i) => (i < 0 ? Infinity : i)));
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

/** Reads a reply that is still being written. `read` takes all of it so far and
    returns the sentences that are new and complete. */
export function createReader(nameOf: NameOf = () => undefined) {
  let at = 0;
  const mentioned = new Set<string>();
  function mention(id: string): Sentence[] {
    if (mentioned.has(id)) return [];
    mentioned.add(id);
    return [{ said: id[0] === "i" ? onScreen.page(nameOf(id)) : id[0] === "s" ? onScreen.sketch(nameOf(id)) : onScreen.diagram(nameOf(id)) }];
  }
  /** A piece without line breaks inside, and the pages placed in it. */
  function say(piece: string): Sentence[] {
    const placed = [...piece.matchAll(REFERENCE)].map((m) => m[1]).filter((id) => id[0] !== "n" && id[0] !== "w");
    const said = sayText(piece, nameOf);
    const maths = holdsMaths(piece) ? sayText(piece, nameOf, true) : undefined;
    return [...(said ? [{ said, ...(maths && { maths }) }] : []), ...placed.flatMap(mention)];
  }
  function read(text: string, done = false): Sentence[] {
    const out: Sentence[] = [];
    let ended = 0;
    while (at < text.length) {
      for (; ended < out.length; ended++) out[ended].to = at;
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
          at += table.length;
          out.push({ said: onScreen.table });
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
      const end = sentenceEnd(until + (later > 0 || line.length < rest.length ? "\n" : ""));
      if (end > 0) {
        at += end;
        out.push(...say(until.slice(0, end)));
      } else if (whole || later > 0) {
        at += until.length;
        out.push(...say(until));
      } else break;
    }
    for (; ended < out.length; ended++) out[ended].to = at;
    return out;
  }
  /** Pages and diagrams of a finished reply that its text never placed. */
  const unplaced = (ids: string[]) => ids.flatMap(mention);
  return {
    read,
    unplaced,
    /** What is said after the text of a finished reply. */
    ending: ({ shown, failed, question }: Ending): Sentence[] => [
      ...unplaced(shown),
      ...(failed ? [{ said: "That reply couldn’t be finished." }] : question ? sayQuestion(question, nameOf) : []),
    ],
  };
}

/** A question as it is asked aloud. It gets only what is on the card. The phrase
    of something to say isn't read: the card says it in its language's voice. */
export function sayQuestion(question: Question, nameOf?: NameOf): Sentence[] {
  // Of a card in another language, what stands there in their own. The voice of that language says the rest.
  const task = question.kind !== "write" ? undefined : question.task === "translate" ? question.shown : question.meaning;
  const out: Sentence[] = [question.question, ...(task ? [task] : [])].flatMap((text) => createReader(nameOf).read(text, true)).map(({ to: _, ...sentence }) => sentence);
  if (question.kind === "choice")
    question.options.forEach((option, i) => {
      const parts = createReader(nameOf).read(option, true);
      const whole = (part: (s: Sentence) => string) => (i === question.options.length - 1 && i ? "Or " : "") + String.fromCharCode(65 + i) + ": " + parts.map(part).join(" ").replace(/[.]$/, "") + ".";
      out.push({ said: whole((s) => s.said), ...(parts.some((s) => s.maths) && { maths: whole((s) => s.maths ?? s.said) }) });
    });
  return out;
}

/** A finished reply, from its first word to its last. */
export function sayReply({ text, ...rest }: { text: string } & Ending, nameOf?: NameOf): Sentence[] {
  const reader = createReader(nameOf);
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
