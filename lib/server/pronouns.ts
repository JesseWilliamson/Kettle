// The subject, said or left out: "Soy de México" is as right as "Yo soy de México",
// because the verb shows who it is. A teacher rarely gives both, so they are made
// here, and only where that is certain. The rest is left to the teacher.
import { fold, tokens, type Token } from "@/lib/speech/text";
import { bare } from "./compare";

type Who = "I" | "he" | "she" | "we" | "they";
/** What can be left out. Not here are words that mean something else as well, such as
    Turkish o ("that"), those that have to be said, such as Finnish hän, and languages
    in which another word would have to move: "Já se jmenuju", "Jmenuju se". */
const SUBJECTS: Record<string, Partial<Record<Who | "you", string>>> = {
  ca: { I: "jo", you: "tu vosaltres", he: "ell", she: "ella", we: "nosaltres", they: "ells elles" },
  el: { I: "εγώ", you: "εσύ εσείς", we: "εμείς" },
  es: { I: "yo", you: "tú vosotros vosotras", he: "él", she: "ella", we: "nosotros nosotras", they: "ellos ellas" },
  fi: { I: "minä", you: "sinä te", we: "me" },
  hu: { I: "én", you: "te" },
  it: { I: "io", you: "tu voi", he: "lui", she: "lei", we: "noi", they: "loro" },
  pt: { I: "eu", you: "tu", he: "ele", she: "ela", we: "nós", they: "eles elas" },
  ro: { I: "eu", you: "tu voi", he: "el", she: "ea", we: "noi", they: "ei ele" },
  tr: { I: "ben", you: "sen siz", we: "biz" },
};
const NEVER = /^$/;
/** "I like it" is "it pleases me" there: me gusta, mi piace. "Yo me gusta" is a common
    mistake, so beside the little word for me has to stand a verb that says I. Without
    a line here a pronoun is only ever left out. */
const BESIDE: Record<string, Record<Who, [small: string, verb: RegExp]>> = {
  es: { I: ["me", /(?:o|y|é|í|^he)$/u], we: ["nos", /mos$/u], he: ["le", NEVER], she: ["le", NEVER], they: ["les", NEVER] },
  it: { I: ["mi", /^(?:sono|.*[^no]o)$/u], we: ["ci", /mo$/u], he: ["gli", NEVER], she: ["le", NEVER], they: ["gli", NEVER] },
  pt: { I: ["me", /(?:[^ã]o|ou)$/u], we: ["nos", /mos?$/u], he: ["lhe", NEVER], she: ["lhe", NEVER], they: ["lhes", NEVER] },
};
const AND = /^(?:e|y|i|și|και|ja|és|ve|o|u|sau|ή|tai|vagy|veya)$/u;

/** Whom an English meaning is about, by the first who does something in it. "You" can be several words there. */
function whoIn(meaning: string): Who | undefined {
  const [, first, whose] = /(?<!\p{L})(?:(I|[Hh]e|[Ss]he|[Ww]e|[Tt]hey|[Yy]ou|[Ii]t|[Tt]here)|([Mm]y|[Hh]is|[Hh]er|[Oo]ur|[Tt]heir) names?)(?!\p{L})/u.exec(meaning) ?? [];
  const who = whose ? ({ my: "I", his: "he", her: "she", our: "we", their: "they" } as const)[whose.toLowerCase()] : first === "I" ? "I" : first?.toLowerCase();
  return who === "I" || who === "he" || who === "she" || who === "we" || who === "they" ? who : undefined;
}
const cased = (lang: string, text: string, how: "Upper" | "Lower") => {
  const [first = ""] = text;
  const locale = lang === "tr" ? "tr" : "en";
  return (how === "Upper" ? first.toLocaleUpperCase(locale) : first.toLocaleLowerCase(locale)) + text.slice(first.length);
};

/** The right answer with one pronoun more or less, if they wrote one more or less. */
export function withOrWithout(lang: string, right: string, wrote: string, meaning: string): string[] {
  const subjects = SUBJECTS[lang];
  if (!subjects) return [];
  const [all, theirs] = [tokens(lang, right), tokens(lang, wrote)];
  const times = (list: Token[], word: string) => list.filter((t) => bare(t.norm) === bare(fold(lang, word))).length;
  const more = (word: string) => times(theirs, word) - times(all, word);
  /** Where something begins: with the sentence, or after a comma. */
  const begins = (i: number) => i === 0 || (i < all.length && /[^\s'’-]/u.test(right.slice(all[i - 1].end, all[i].at)));
  const clause = (i: number) => {
    let end = i + 1;
    while (end < all.length && !begins(end)) end++;
    return all.slice(i, end).map((t) => t.norm);
  };

  const without = Object.values(subjects).flatMap((words) => words.split(" ")).filter((word) => more(word) === -1);
  const left = all.flatMap(({ norm, at, text }, i) => {
    const [, next, after] = clause(i);
    if (!begins(i) || !without.some((word) => fold(lang, word) === norm) || !after || AND.test(next)) return [];
    const rest = right.slice(all[i + 1].at);
    return right.slice(0, at) + (/^\p{Lu}/u.test(text) ? cased(lang, rest, "Upper") : rest);
  });

  const who = whoIn(meaning);
  const added = who && BESIDE[lang] ? (subjects[who]?.split(" ").find((word) => more(word) === 1)) : undefined;
  if (!who || !added) return left;
  const [small, verb] = BESIDE[lang][who];
  const said = all.flatMap(({ at, text }, i) => {
    const words = clause(i);
    if (!begins(i) || words.some((word, k) => word === small && !verb.test(words[k + 1] ?? "") && !(lang === "pt" && verb.test(words[k - 1] ?? "")))) return [];
    const isFirst = /^\p{Lu}/u.test(text);
    return right.slice(0, at) + (isFirst ? cased(lang, added, "Upper") : added) + " " + (isFirst ? cased(lang, right.slice(at), "Lower") : right.slice(at));
  });
  return [...left, ...said];
}
