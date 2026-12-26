// What is said of a reply when it is read aloud. Markdown is taken off, maths is
// put in words, and what only works on a screen is mentioned instead. The text
// is cut into sentences as it streams in, never inside a formula or a code block.
import type { Question } from "@/lib/schema/chat";
import { sayMaths } from "./maths";

/** The name of what a [[…]] stands for: a proposition, a page or a diagram. */
export type NameOf = (id: string) => string | undefined;

const MATHS = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(\S(?:[^$\n]*?\S)?)\$(?!\d)/g;
const REFERENCE = /\[\[([nid]_[A-Za-z0-9]{4,40})(?:\|([^\]\n]{0,200}))?\]\]/g;
/** Words a sentence can't stop after, so what follows has to be said. */
const LEADS_ON = /(?:^|\s)(?:a|an|the|of|from|by|see|with|on|in|to|is|are|so|and|or|that|this|than|like|as|use|using|called)\s*$/i;

/** One line or sentence of Markdown as it is said. */
export function sayText(source: string, nameOf: NameOf = () => undefined): string {
  let text = source;
  // Formulas and code are put aside, so that nothing below changes them.
  const kept: string[] = [];
  const keep = (said: string) => " \u0001" + (kept.push(said) - 1) + "\u0001 ";
  text = text.replace(MATHS, (_, a, b, c, d) => keep(sayMaths(a ?? b ?? c ?? d)));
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
    .replace(/\\([\\`*_{}[\]()#+\-.!$])/g, "$1")
    .replace(/\$(\d[\d.,]*\d|\d)/g, "$1 dollars")
    .replace(/\be\.g\.,?/gi, "for example,")
    .replace(/\bi\.e\.,?/gi, "that is,")
    .replace(/\bvs\.?(?=\s)/gi, "versus")
    .replace(/(\S)²/g, "$1 squared")
    .replace(/(\S)³/g, "$1 cubed")
    .replace(/\s*[—–]\s*(?=\D)/g, ", ")
    .replace(/(\d)\s*–\s*(\d)/g, "$1 to $2")
    .replace(/\s*(→|⇒)\s*/g, " to ")
    .replace(/\s*×\s*/g, " times ")
    .replace(/\s*≈\s*/g, " is approximately ")
    .replace(/\s*≤\s*/g, " is at most ")
    .replace(/\s*≥\s*/g, " is at least ")
    .replace(/\s=\s/g, " equals ")
    .replace(/(\d)\s*°/g, "$1 degrees")
    .replace(/\p{Extended_Pictographic}️?/gu, "")
    .replace(/[*`#|]+/g, " ")
    .replace(/\u0001(\d+)\u0001/g, (_, i) => kept[Number(i)]);
  text = text
    .replace(/\s+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,.;:!?)])/g, "$1")
    .replace(/,+([.!?;:])/g, "$1")
    .replace(/,(\s*,)+/g, ",")
    .replace(/^[\s,.;:]+/, "")
    .trim();
  return /[\p{L}\p{N}]/u.test(text) ? text : "";
}

/** Dots that end no sentence. */
const SHORT = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|Dr|Mr|Mrs|Ms|Prof|St|Fig|Eq|No|p|pp|[A-Z])\.$/;
/** The end of the first sentence of a line, or -1. */
function sentenceEnd(line: string): number {
  // Dots in formulas, code and links don't count.
  const plain = line.replace(MATHS, blank).replace(/(`+)(.+?)\1/g, blank).replace(/\]\([^)\n]*\)/g, blank);
  // One that is still open may hold anything.
  const open = Math.min(...[/\$(?![\s\d])/, /`/, /\\[([]/, /\[[^\]]*$/].map((r) => plain.search(r)).map((i) => (i < 0 ? Infinity : i)));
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
};

/** Reads a reply that is still being written. `read` takes all of it so far and
    returns the sentences that are new and complete. */
export function createReader(nameOf: NameOf = () => undefined) {
  let at = 0;
  const mentioned = new Set<string>();
  function mention(id: string) {
    if (mentioned.has(id)) return [];
    mentioned.add(id);
    return [id[0] === "i" ? onScreen.page(nameOf(id)) : onScreen.diagram(nameOf(id))];
  }
  /** A piece without line breaks inside, and the pages placed in it. */
  function say(piece: string): string[] {
    const placed = [...piece.matchAll(REFERENCE)].map((m) => m[1]).filter((id) => id[0] !== "n");
    const said = sayText(piece, nameOf);
    return [...(said ? [said] : []), ...placed.flatMap(mention)];
  }
  function read(text: string, done = false): string[] {
    const out: string[] = [];
    while (at < text.length) {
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
          out.push(onScreen.code);
          continue;
        }
        if (line.startsWith("|")) {
          const table = /^(?:\|[^\n]*(?:\n|$))+/.exec(rest)![0];
          if (table.length === rest.length && !done) break;
          at += table.length;
          out.push(onScreen.table);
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
        const said = sayMaths(rest.slice(2, close));
        if (said) out.push(said + ".");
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
    return out;
  }
  return {
    read,
    /** Pages and diagrams of a finished reply that its text never placed. */
    unplaced: (ids: string[]) => ids.flatMap(mention),
  };
}

/** A question as it is asked aloud. It gets only what is on the card. */
export function sayQuestion(question: Question, nameOf?: NameOf): string[] {
  const out = createReader(nameOf).read(question.question, true);
  if (question.kind === "choice")
    question.options.forEach((option, i) => {
      const said = createReader(nameOf).read(option, true).join(" ").replace(/[.]$/, "");
      const letter = String.fromCharCode(65 + i);
      out.push((i === question.options.length - 1 && i ? "Or " : "") + letter + ": " + said + ".");
    });
  return out;
}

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
