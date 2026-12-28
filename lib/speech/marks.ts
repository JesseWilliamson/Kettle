// Phrases of a language being learnt, as the teacher marks them in a reply: a
// link in Markdown, [xin chào](say:vi "hello"), with the language after the colon
// and the meaning as its title. Where a link can't work, only the words are left.
import { Phrase } from "../schema/speech";

// Read more loosely than Markdown does, so that a slip (quotes inside the
// quotes, a region after the language) leaves no brackets on the page.
const WORDS = String.raw`\[((?:\\.|[^\[\]\\\n])+)\]`;
const MEANING = String.raw`(?:\s+(?:"((?:\\.|[^\n\\])*?)"|'((?:\\.|[^\n\\])*?)'|“([^\n]*?)”))?`;
const MARK = String.raw`${WORDS}\(\s*say:([A-Za-z]{2,3})(?:[-_][A-Za-z0-9]+)*${MEANING}\s*\)`;
const all = () => new RegExp(MARK, "g");
const first = new RegExp("^" + MARK);
/** One that is still arriving. */
const HALF = new RegExp(WORDS + String.raw`\((?:s(?:a(?:y(?::[^\n]*)?)?)?)?$`);

const bare = (text: string) =>
  text
    .replace(/(\*\*|__|~~)(.+?)\1/g, "$2")
    .replace(/(^|[^\p{L}\p{N}])[*_](\S(?:.*?\S)?)[*_](?![\p{L}\p{N}])/gu, "$1$2")
    .replace(/`+/g, "")
    .replace(/\\([^\p{L}\p{N}\s])/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();

/** The phrase a link stands for, or undefined for any other link. */
export function phraseOf(href: string, title: string | null | undefined, text: string): Phrase | undefined {
  const lang = /^say:([a-z]{2,3})(?:[-_]\w+)*$/i.exec(href.trim())?.[1].toLowerCase();
  if (!lang) return;
  const meaning = bare(title ?? "").slice(0, 300);
  return Phrase.safeParse({ lang, text: bare(text), ...(meaning && { meaning }) }).data;
}
type Match = RegExpMatchArray | RegExpExecArray;
const phraseIn = ([, words, lang, a, b, c]: Match) => phraseOf("say:" + lang, a ?? b ?? c, words);

/** The mark a text begins with, for a Markdown tokenizer. */
export function markAt(text: string): { raw: string; phrase: Phrase } | undefined {
  const found = first.exec(text);
  const phrase = found && phraseIn(found);
  return phrase ? { raw: found[0], phrase } : undefined;
}
/** The marked phrases of a text and where each mark is, in its order. */
export const marksAt = (text: string): { phrase: Phrase; from: number; to: number }[] =>
  text.includes("say:")
    ? [...text.matchAll(all())].flatMap((m) => {
        const phrase = phraseIn(m);
        return phrase ? { phrase, from: m.index, to: m.index + m[0].length } : [];
      })
    : [];
export const marksIn = (text: string): Phrase[] => marksAt(text).map(({ phrase }) => phrase);
/** A text with only the words of its marks, or something else in their place. */
export const unmarked = (text: string, instead = "$1"): string => (text.includes("say:") ? text.replace(all(), instead) : text);
/** A text that is still arriving, without the half of a mark at its end. */
export function settled(text: string): string {
  // Those that are whole can't be the half one.
  const half = HALF.exec(text.replace(all(), (mark) => "x".repeat(mark.length)));
  return half ? text.slice(0, half.index) + half[1] : text;
}
/** A phrase as the teacher marks it. */
export const markOf = ({ lang, text, meaning }: Phrase): string =>
  `[${text.replace(/([\\[\]])/g, "\\$1")}](say:${lang}${meaning ? ` "${meaning.replace(/([\\"])/g, "\\$1")}"` : ""})`;
