// Whether somebody can be given a sentence (cloud/TEACHER.md, "Teaching a language"):
// which of its words they haven't met, and whether it brings in too many. A sentence
// that fails goes back to the teacher once, so what it reads must say what to do next.
import type { Level } from "@/lib/schema/speech";
import { cover, tokens, type Item } from "@/lib/speech/text";
import { countOf, finderOf, itemsOf, written, type New, type WordsDoc } from "./words";

/** While the list is short, a sentence can hardly be made of it. */
const FEW = 30;
/** One new word in so many of a longer text. */
const EVERY = 20;
/** Whoever knew some of it before has a list with gaps, until it has so many words. */
const GAPS = 100;
/** Named to the teacher when a sentence goes back. */
const NAMED = 60;

/** How many words that aren't on the list a sentence may have. */
export const looseFor = (doc: WordsDoc, level?: Level): number => (level === "good" ? Infinity : level === "some" ? (countOf(doc) < GAPS ? Infinity : 2) : 0);

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D");
/** Written with a capital there and in the meaning, as Minh or Hà Nội ("Hanoi"): a name, wherever it stands. */
function namesIn(lang: string, sentence: string, meaning: string): string[] {
  const capitals = new Set(plain(meaning).match(/\p{Lu}[\p{L}]+/gu) ?? []);
  const all = tokens(lang, sentence);
  const isCapital = (i: number) => /^\p{Lu}/u.test(all[i]?.text ?? "");
  return all.flatMap(({ text }, i) => {
    if (!isCapital(i)) return [];
    if (capitals.has(plain(text))) return [text];
    const both = plain(text) + plain(all[i + 1]?.text ?? "").toLowerCase();
    return isCapital(i + 1) && capitals.has(both) ? [text, all[i + 1].text] : [];
  });
}
/** What a pattern says instead of a word. */
const STANDS_FOR = /^(?:adj(?:ective)?|adv(?:erb)?|adverb|age|amount|article|classifier|clause|counter|infinitive|name|noun|number|object|participle|person|phrase|place|predicate|pronoun|quantity|question|sentence|something|somebody|someone|statement|stem|subject|thing|time|topic|verb)s?(?:\s.*)?$/i;
/** Between the parts of a pattern. "X" and "N1" stand for something, but not "a" and "y", which are words of Spanish. */
const BETWEEN = /[+/…,()?]|\.\.\.|(?<![\p{L}\p{M}\p{N}])[A-Z]\d?(?![\p{L}\p{M}\p{N}])/u;
/** The words of a pattern that stand in a sentence as they are: đang in "đang + verb". */
export const literal = (pattern: string) => pattern.split(BETWEEN).map((part) => part.trim()).filter((part) => /\p{L}/u.test(part) && !STANDS_FOR.test(part));

export type Problem = {
  text: string;
  /** The words themselves, which never go into a log, and how many new ones it had. */
  unmet: string[];
  fresh: number;
};
/** The words of a sentence that are neither on the list nor new in it. */
export function unmetIn(doc: WordsDoc, lang: string, sentence: string, fresh: New[], meaning = ""): string[] {
  const patterns = Object.keys(doc.words).filter((key) => doc.words[key].k === "grammar");
  const more: Item[] = [
    ...fresh.map(({ word, as, kind }) => ({ key: word, texts: [...(kind === "grammar" ? literal(word) : [written(word)]), ...(as ? [as] : [])] })),
    ...patterns.map((key) => ({ key, texts: literal(key) })),
    ...namesIn(lang, sentence, meaning).map((name) => ({ key: name, texts: [name] })),
  ];
  return cover(lang, sentence, itemsOf(lang, doc), more).unknown;
}
/** What keeps a sentence from being shown, in words for the teacher. */
export function wordsProblem(doc: WordsDoc, lang: string, sentence: string, fresh: New[], { loose = 0, meaning = "" } = {}): Problem | undefined {
  const { same } = finderOf(lang, doc);
  const unmet = unmetIn(doc, lang, sentence, fresh, meaning);
  const added = fresh.filter((n) => n.kind !== "name" && !same(n.word));
  const room = Math.max(countOf(doc) < FEW ? 3 : 2, Math.floor(tokens(lang, sentence).length / EVERY));
  const list = Object.keys(doc.words).filter((key) => !doc.words[key].k);
  const text = [
    ...(unmet.length > loose
      ? [
          `They haven't met: ${unmet.slice(0, 8).join(", ")}. Do one of these: write another sentence without ${unmet.length === 1 ? "it" : "them"}, or put the one word that is worth teaching now in new, with its meaning. A name goes in new too, with kind "name", and so does another form of a word they know (word "hablar", as "hablamos").`,
          ...(list.length ? [`Words they have met: ${list.slice(-NAMED).reverse().join(", ")}.`] : []),
        ]
      : []),
    ...(added.length > room
      ? [`That is ${added.length} new words at once (${added.map((n) => n.word).join(", ")}). Take a shorter sentence with ${room > 2 ? `at most ${room} of them` : "only one or two of them"}, and keep the rest for later.`]
      : []),
  ].join(" ");
  return text ? { text, unmet, fresh: added.length } : undefined;
}
