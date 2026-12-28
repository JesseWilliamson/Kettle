// Phrases of a language being learnt that the teacher forgot to mark. What stands
// in bold, in italics or in quotation marks is one when every word of it is theirs:
// on their list, or introduced by the reply's own card. The page looks for them, so
// that older replies have them too. An English word must never be taken for one, so
// what could be either is left alone. The same words tell which phrases are new.
import type { Phrase } from "@/lib/schema/speech";
import type { Fresh, WordView } from "@/lib/schema/words";
import { cover, type Item, spokenOf, type Token, tokens, withoutArticle } from "./text";

// English words that some other language has as well, spelt the same and meaning
// something else: Spanish "once" is eleven. Those that mean the same, such as
// "hotel", are known by their own meaning.
const ENGLISH = new Set(
  (
    "a after air all also am an and any are arm art as ask at ate attend bad bald band bank bar barn be bed beer begin big bin bit blind bold " +
    "boot bra brand bread brief bring bus but by can car care case cat cent chair chance chat chose city coin come comment content court data " +
    "date die dies dig do dog done door due egg even face fall far fast final find fine fire for form four full gift glad glass go god gold " +
    "good grand habit had half hall hand hang hard has hat hate have he hell help hem her him his hit hold hot hunger i if in is it jam kind " +
    "land last late lecture let like line links lip list lit live location long lot love low mad main male man map mark mat may me men met " +
    "mine minute mode more most must my name net no nor normal not note of on once one open or orange our ours over own page pain pan part " +
    "pay pays pen per pet pie place plan plus point post pot pour put question rang rat real red regard rest rice ring rock room rose rot " +
    "route sad sale salt same sang sat sea see self sell send sense sent set sex she side sin sing sir sit six sky so social son song sort " +
    "spring stand star start step still stop store sure table tag take tale ten test than that the them then there this time tin tire to top " +
    "tour train trap under up us use van very via want war warm was water we week well wet what wild will win wind winter with word work you"
  ).split(" "),
);

/** What phrases of a language can be made of. */
export type Vocabulary = {
  lang: string;
  /** Every single word of it, as words are compared. */
  words: Set<string>;
  /** The words and whole entries that can't be English. One of them makes a phrase. */
  sure: Set<string>;
  /** What whole entries mean. */
  means: Map<string, string>;
  /** The whole entries that they have only just met. */
  fresh: Set<string>;
  items: Item[];
};
/** An entry as it is said, with its article and without. */
const waysOf = (lang: string, entry: string) => [spokenOf(entry), withoutArticle(lang, spokenOf(entry))];
const wholeOf = (parts: Token[]) => parts.map((t) => t.norm).join(" ");
const marked = (word: string) => /[^\0-\x7f]/.test(word);

/** Adds an entry with its other forms. `sure`: it isn't an English word, whatever it looks like. */
function add(to: Vocabulary, { word, meaning, forms = [] }: Pick<WordView, "word" | "meaning" | "forms">, sure = false) {
  const { lang, words } = to;
  // Whoever learns English has nothing else than English words.
  const english = (word: string) =>
    lang !== "en" && !marked(word) && (word.length === 1 || !meaning || ENGLISH.has(word) || new RegExp(`\\b${word.replace(/\W/g, "\\$&")}\\b`, "i").test(meaning));
  const itself = waysOf(lang, word);
  // The word itself last, so that it isn't explained as one of its forms.
  for (const text of new Set([...forms.flatMap((form) => waysOf(lang, form)), ...itself])) {
    const parts = tokens(lang, text);
    if (!parts.length) continue;
    const whole = wholeOf(parts);
    for (const { norm } of parts) {
      words.add(norm);
      // Part of an entry can be an English word that its meaning doesn't have: por favor.
      if (marked(norm)) to.sure.add(norm);
    }
    if (sure || parts.some(({ norm }) => !english(norm))) to.sure.add(whole);
    if (meaning) to.means.set(whole, itself.includes(text) ? meaning : `${spokenOf(word)}: ${meaning}`);
  }
}
export function vocabularyOf(lang: string, list: WordView[]): Vocabulary {
  const items = list.filter((w) => !w.kind).map(({ word, forms = [] }) => ({ key: word, texts: [...new Set([word, ...forms].flatMap((text) => waysOf(lang, text)))] }));
  const made: Vocabulary = { lang, words: new Set(), sure: new Set(), means: new Map(), fresh: new Set(), items };
  // Those met last come first, and what they mean is what counts.
  for (const entry of [...list].reverse()) {
    if (entry.kind) pattern(made, entry.word);
    else add(made, entry);
    if (entry.status === "new") isFresh(made, entry.word);
  }
  return made;
}
const isFresh = ({ lang, fresh }: Vocabulary, entry: string) => waysOf(lang, entry).forEach((text) => fresh.add(wholeOf(tokens(lang, text))));
/** The words of a pattern stand beside English ones: "đang + verb". */
const pattern = ({ lang, words, sure }: Vocabulary, text: string) => {
  for (const { norm } of tokens(lang, text)) if (marked(norm)) for (const to of [words, sure]) to.add(norm);
};
/** With what a reply's card introduces. There even a word like "son" is the other language's. */
export function introducing(known: Vocabulary, fresh: Fresh[]): Vocabulary {
  const made: Vocabulary = { ...known, words: new Set(known.words), sure: new Set(known.sure), means: new Map(known.means), fresh: new Set(known.fresh) };
  for (const { word, as, meaning, kind } of fresh) {
    if (kind === "grammar") pattern(made, word);
    // Nobody has to learn a name, but a sentence can begin with one.
    else if (kind === "name") for (const { norm } of tokens(made.lang, as ?? word)) made.words.add(norm);
    else {
      add(made, { word, meaning, ...(as && { forms: [as] }) }, true);
      for (const text of [word, as ?? word]) isFresh(made, text);
    }
  }
  return made;
}
/** Whether they have only just met a phrase, or something in it not at all. */
export function isNew({ lang, text }: Phrase, all: Vocabulary[]): boolean {
  const known = all.find((one) => one.lang === lang);
  if (!known) return false;
  const bare = withoutArticle(lang, text);
  if ([text, bare].some((said) => known.fresh.has(wholeOf(tokens(lang, said))))) return true;
  // Without a list nobody knows what they have met.
  return known.items.length > 0 && cover(lang, bare, known.items).unknown.length > 0;
}

export type Forgotten = { phrase: Phrase; from: number; to: number };
const QUOTES = "\"“”„«»‘’「」";
/** Without the quotation marks around it, and the colon after it. */
const AROUND = new RegExp(`^[\\s${QUOTES}]*(.*?)[\\s${QUOTES}:;,–—-]*$`, "s");
/** Nobody says these: cô / bác. */
const SIGNS = /[/=+|→←↔<>()[\]{}]/;
const LONGEST = 200;

const isTheirs = (parts: Token[], { words, sure }: Vocabulary) =>
  parts.every((t) => t.free || words.has(t.norm)) && (sure.has(wholeOf(parts)) || parts.some((t) => sure.has(t.norm)));
function phraseIn(text: string, at: number, all: Vocabulary[]): Forgotten | undefined {
  const inside = AROUND.exec(text)?.[1];
  if (!inside || inside.length > LONGEST || SIGNS.test(inside)) return;
  for (const known of all) {
    const { lang, means } = known;
    // "el perro" is a word of theirs when "perro" is.
    const [whole, bare] = [inside, withoutArticle(lang, inside)].map((said) => tokens(lang, said));
    if (!isTheirs(whole, known) && !isTheirs(bare, known)) continue;
    const from = at + text.indexOf(inside);
    const meaning = means.get(wholeOf(whole)) ?? means.get(wholeOf(bare));
    return { phrase: { lang, text: inside, ...(meaning && { meaning }) }, from, to: from + inside.length };
  }
}

const QUOTED = /“[^“”\n]+”|„[^„“”\n]+[“”]|"[^"\n]+"|«[^«»\n]+»|‘[^‘’\n]+’|「[^「」\n]+」/g;
/** The forgotten phrases of a text without any marks in it. `stressed`: it stands in bold or italics. */
export function forgotten(text: string, stressed: boolean, all: Vocabulary[]): Forgotten[] {
  const whole = stressed && phraseIn(text, 0, all);
  if (whole) return [whole];
  const found: Forgotten[] = [];
  QUOTED.lastIndex = 0;
  for (let quoted; (quoted = QUOTED.exec(text)); ) {
    const one = phraseIn(quoted[0], quoted.index, all);
    if (one) found.push(one);
    // Of straight ones, its end can be where the next one begins.
    else QUOTED.lastIndex = quoted.index + quoted[0].length - 1;
  }
  return found;
}
