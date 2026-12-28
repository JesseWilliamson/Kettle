// What an answer shows about each word of it (cloud/TEACHER.md, "Teaching a
// language"). Typed answers are compared by the app, so it can tell word by word.
// The rest the teacher judges, and says so with its next question. One bad moment
// must not spoil a list: what isn't certain counts for nothing.
import type { Reading } from "@/lib/schema/speech";
import type { WriteTask } from "@/lib/schema/words";
import { cover, placesIn, tokens, type Found } from "@/lib/speech/text";
import type { Compared } from "./compare";
import { finderOf, itemsOf, statusOf, type Grade, type Model, type WordsDoc } from "./words";
import { literal } from "./word-check";

/** Which side of a word an answer shows. Copying and dictation show the ear and the spelling, not whether they know it. */
export const shows = (task: WriteTask): "use" | "understand" | undefined =>
  task === "understand" || task === "listen" ? "understand" : task === "dictation" || task === "copy" ? undefined : "use";

/** What was asked, as far as words go. */
export type Asked = {
  task: WriteTask;
  sentence: string;
  meaning: string;
  gaps?: string[];
  /** Patterns that the teacher says it practises. */
  grammar?: string[];
  /** New in this very question. They stood on the card, so an answer says nothing about them. */
  fresh: string[];
};
/** The teacher's judgement, in its next question (`last_answer`). */
export type LastAnswer = {
  went: "right" | "partly" | "wrong" | "none";
  missed?: { word: string; went: "slip" | "wrong"; note?: string }[];
  /** "ngày = day": they knew it before it came up. */
  knows?: string[];
  /** Handwriting, copied as it stands. */
  wrote?: string;
};

const SMALL = new Set(["to", "the", "an", "of", "and", "or", "is", "are", "be", "in", "on", "it"]);
const wordsOf = (text: string) => new Set((text.toLowerCase().match(/\p{L}{2,}/gu) ?? []).filter((w) => !SMALL.has(w)));
/** năm is five or year: the one whose meaning is in what the sentence means, if only one is. */
function senses(doc: WordsDoc, found: Found[], meaning: string): Found[] {
  const said = wordsOf(meaning);
  const near = (word: string) => said.has(word) || said.has(word + "s") || said.has(word.replace(/s$/, ""));
  const fits = (f: Found) => [...wordsOf(doc.words[f.key]?.m ?? "")].some(near);
  return found.map((f) => {
    const same = f.sure ? [] : found.filter((g) => g.from === f.from && g.to === f.to);
    return same.length > 1 && fits(f) && same.filter(fits).length === 1 ? { ...f, sure: true } : f;
  });
}
const surely = (doc: WordsDoc, lang: string, text: string, meaning = "") => senses(doc, cover(lang, text, itemsOf(lang, doc)).found, meaning).filter((f) => f.sure);
/** Patterns of the list that a sentence has: those the teacher names, and those whose own words stand in it. */
function patternsIn(doc: WordsDoc, lang: string, sentence: string, named: string[] = []): string[] {
  const { any } = finderOf(lang, doc);
  const isPattern = (key?: string): key is string => !!key && doc.words[key].k === "grammar";
  const there = Object.keys(doc.words).filter((key) => isPattern(key) && literal(key).length && placesIn(lang, sentence, literal(key).join(" … ")));
  return [...new Set([...named.map(any).filter(isPattern), ...there])];
}
/** The words that a gap left out, and not those that stood beside it. */
function inGaps(lang: string, { sentence, gaps }: Asked, right: string, found: Found[]): Found[] {
  if (!gaps?.length) return found;
  const places = gaps.flatMap((gap) => placesIn(lang, sentence, gap) ?? []);
  const asked = (i: number) => places.some(([from, to]) => i >= from && i < to);
  const shown = new Set(tokens(lang, sentence).flatMap((t, i) => (asked(i) ? [] : t.norm)));
  const answer = tokens(lang, right);
  return found.filter((f) => answer.slice(f.from, f.to).some((t, k) => (right === sentence ? asked(f.from + k) : !shown.has(t.norm))));
}

/** What the app can tell by itself. `check` is what came of comparing (compare.ts),
    `shown` that they asked to see the answer. Nothing where only the teacher can tell. */
export function seen(doc: WordsDoc, lang: string, asked: Asked, check: Compared | "shown", model: Model): Grade[] {
  const { task, sentence, meaning, fresh } = asked;
  if (task === "own" || (check !== "shown" && check.how === "other")) return [];
  const what = shows(task);
  const isFresh = new Set(fresh.map((word) => finderOf(lang, doc).same(word)));
  /** Each word once. One that was right in one place and not in another wasn't right. */
  const grades = (list: Grade[]) => {
    const each = new Map<string, Grade>();
    for (const g of list) if (!isFresh.has(g.key) && (!each.has(g.key) || g.went !== "right")) each.set(g.key, g);
    return [...each.values()];
  };
  const patterns = what ? patternsIn(doc, lang, sentence, asked.grammar) : [];
  if (check === "shown") {
    if (!what) return [];
    // They couldn't do it. That doesn't take away what they have known for long.
    const keys = [...inGaps(lang, asked, sentence, surely(doc, lang, sentence, meaning)).map((f) => f.key), ...patterns];
    return grades(keys.filter((key) => statusOf(doc.words[key], model) !== "known").map((key) => ({ key, went: "wrong" })));
  }
  if (what === "understand") return grades([...surely(doc, lang, sentence, meaning).map((f) => f.key), ...patterns].map((key) => ({ key, went: "right" })));
  const found = inGaps(lang, asked, check.right, surely(doc, lang, check.right, meaning));
  const parts = check.parts.filter((p) => p.why !== "extra");
  // Each word of the right answer has its part, but not where only the spaces were wrong.
  const apart = check.how !== "right" && check.how !== "order" && parts.length === tokens(lang, check.right).length;
  return grades([
    ...found.map(({ key, from, to }): Grade => {
      const theirs = apart ? parts.slice(from, to) : [];
      return theirs.some((p) => p.why) ? { key, went: "slip", note: "wrote " + theirs.map((p) => p.text).join(" ") } : { key, went: "right" };
    }),
    ...patterns.map((key): Grade => (check.how === "order" ? { key, went: "slip", note: "had the words in another order" } : { key, went: "right" })),
  ]);
}

/** What the teacher's judgement says about each word. Without `asked` they wrote of
    their own accord. `typed` is what they wrote, where the app has it as text. */
export function judged(doc: WordsDoc, lang: string, asked: Asked | undefined, typed: string, last: LastAnswer, model: Model): Grade[] {
  const what = asked ? shows(asked.task) : "use";
  const { same, any } = finderOf(lang, doc);
  const fresh = new Set(asked?.fresh.map(same));
  const out = new Map<string, Grade>();
  const put = (g: Grade) => fresh.has(g.key) || out.has(g.key) || out.set(g.key, g);
  const wrote = typed || last.wrote || "";
  const inText = (text: string) => (text ? surely(doc, lang, text, asked?.meaning).map((f) => f.key) : []);
  const own = !asked || asked.task === "own";
  const sentence = own ? [] : inGaps(lang, asked, asked.sentence, surely(doc, lang, asked.sentence, asked.meaning)).map((f) => f.key);
  if (last.went !== "none")
    for (const { word, went, note } of last.missed ?? []) {
      const key = any(word);
      if (key) put({ key, went, ...(note && { note }) });
    }
  // Of an answer in other words, those they wrote count, and not those of the teacher's sentence.
  const showed = what === "understand" || !wrote ? sentence : inText(wrote);
  if (!what) return [...out.values()];
  // Partly right, but not what was wrong: that is as good as not judged.
  const went = last.went === "partly" && !out.size ? "none" : last.went;
  if (went === "right" || went === "partly") {
    const patterns = patternsIn(doc, lang, own ? wrote : (asked?.sentence ?? ""), asked?.grammar);
    for (const key of [...showed, ...patterns]) put({ key, went: "right" });
  }
  // One hard sentence doesn't take away what they have known for long, nor a word that they did write.
  if (went === "wrong" && !out.size) for (const key of sentence) if (statusOf(doc.words[key], model) !== "known" && !(what === "use" && showed.includes(key) && wrote)) put({ key, went: "wrong" });
  // Nobody judged it. What they wrote as the sentence has it is right all the same.
  if (went === "none" && !own && what === "use" && typed) for (const key of showed) if (sentence.includes(key)) put({ key, went: "right" });
  return [...out.values()];
}

/** How clearly each word of a phrase was said, by the reading of it. */
export function clearIn(doc: WordsDoc, lang: string, phrase: string, { prob, words }: Reading): { key: string; score: number }[] {
  const all = tokens(lang, phrase);
  const each = words.length === all.length ? words.map((w) => (w.omitted ? 0 : w.prob)) : all.map(() => prob);
  return surely(doc, lang, phrase).map(({ key, from, to }) => ({ key, score: each.slice(from, to).reduce((a, b) => a + b, 0) / (to - from) }));
}
