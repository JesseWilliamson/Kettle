// The words that somebody has met of a language, and the patterns (cloud/TEACHER.md,
// "Teaching a language"): one document per language, v2/<account>/words/<lang>.json.
// Of each word two memories are kept, each as FSRS has it: whether they understand
// it and whether they can come up with it. What a sentence may have is decided in
// word-check.ts, what an answer shows in word-evidence.ts.
import { z } from "zod";
import { MOST_ADDED, type WordList, type WordsChange, type WordView } from "@/lib/schema/words";
import { USUAL_PACE } from "@/lib/schema/speech";
import { isLanguage, languageName } from "@/lib/speech/languages";
import { cover, fold, unspaced, withoutArticle, type Item } from "@/lib/speech/text";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { Invalid } from "./errors";
import { scheduler } from "./fsrs";

/** FSRS's three numbers, the minute of the last answer, and how many were right and wrong. */
export type State = [stability: number, fast: number, difficulty: number, at: number, right: number, wrong: number];
/** Short names, because there are thousands of them. */
export type StoredWord = {
  /** What it means, in the language of the chat. Missing where they added it without. */
  m?: string;
  /** Names are kept so that each is asked about once. No list shows them. */
  k?: "grammar" | "name";
  /** They knew it before it came up here, or say so. A wrong answer takes that away. */
  o?: 1;
  /** How it stood before they said so, until the next answer. */
  b?: { u?: State; p?: State };
  /** The minute it was introduced. */
  t: number;
  /** Other forms that came up. */
  f?: string[];
  /** Understanding it. */
  u?: State;
  /** Using it. */
  p?: State;
  /** How clearly it was said, from 0 to 1, how many times, and when last. It says nothing about knowing it. */
  s?: [score: number, times: number, at: number];
  /** The last slip, until it is right again: "wrote sửa". */
  n?: string;
};
/** By the word as it was taught: "hablar", "cà phê", "stehe … auf", "năm (year)" beside "năm". */
export type WordsDoc = { version: 1; words: Record<string, StoredWord> };
/** What a sentence brings in, as the teacher gives it. */
export type New = { word: string; meaning: string; as?: string; kind?: "grammar" | "name" };

const DAY = 1440;
const MOST_WORDS = 10_000;
const MOST = { word: 60, meaning: 120, forms: 24, note: 80 };
export const minute = () => Math.floor(Date.now() / 60_000);
export const NO_WORDS: WordsDoc = { version: 1, words: {} };

// Finding one ----------------------------------------------------------------------

/** "năm (year)" is another meaning of năm, and written like it. */
export const written = (key: string) => key.replace(/\s*\([^()]*\)$/, "") || key;
/** On one line, no longer than it may be, and never "__proto__". Nothing for what can't be a word. */
export function entry(text: unknown, most = MOST.word): string | undefined {
  if (typeof text !== "string") return;
  const line = text.toWellFormed().normalize("NFC").replace(/[\p{Cc}\s]+/gu, " ").replace(/^["“”«»'*_`\s]+|["“”«»*_`.,;:!\s]+$/gu, "");
  return /[\p{L}\p{N}]/u.test(line) && line.length <= most ? line : undefined;
}
const meaningOf = (text: unknown) => (typeof text === "string" ? text.toWellFormed().replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, MOST.meaning) || undefined : undefined);

type Finder = {
  /** The entry that is this word: written so, or a form of it. */
  same: (word: string) => string | undefined;
  /** That, or else another meaning of it: "năm" for "năm (year)". */
  any: (word: string) => string | undefined;
  add: (key: string, forms?: string[]) => void;
};
function finder(lang: string, words: WordsDoc["words"]): Finder {
  const name = (text: string) => fold(lang, withoutArticle(lang, text.replace(/[.,!?¿¡。！？，、"“”«»]/g, "").trim()));
  const [exact, forms, others] = [new Map<string, string>(), new Map<string, string>(), new Map<string, string>()];
  const put = (map: typeof exact, text: string, key: string) => map.has(name(text)) || map.set(name(text), key);
  const add: Finder["add"] = (key, more = words[key]?.f) => {
    put(exact, key, key);
    for (const form of more ?? []) put(forms, form, key);
    if (written(key) !== key) put(others, written(key), key);
  };
  for (const key of Object.keys(words)) add(key);
  const same = (word: string) => exact.get(name(word)) ?? forms.get(name(word));
  return { same, any: (word) => same(word) ?? others.get(name(word)), add };
}
/** A document never changes: a change makes another one. */
function kept<T>(make: (lang: string, doc: WordsDoc) => T) {
  const had = new WeakMap<WordsDoc, T>();
  return (lang: string, doc: WordsDoc): T => {
    if (!had.has(doc)) had.set(doc, make(lang, doc));
    return had.get(doc)!;
  };
}
export const finderOf = kept((lang, { words }) => finder(lang, words));
/** Everything that is written in a sentence, so all but the patterns. */
export const itemsOf = kept((lang, { words }) =>
  Object.entries(words).flatMap(([key, w]): Item[] => (w.k === "grammar" ? [] : [{ key, texts: [...new Set([written(key), withoutArticle(lang, written(key)), ...(w.f ?? [])])] }])),
);

// What becomes of them -------------------------------------------------------------

/** What FSRS works out, so that the rules here can be tried without it. */
export type Model = {
  step: (state: State | undefined, days: number, rating: 1 | 2 | 3 | 4) => [stability: number, fast: number, difficulty: number];
  /** The chance that they would still know it. */
  recall: (state: State, days: number) => number;
  /** The days until that chance is 90 %. */
  interval: (state: State) => number;
};
export async function wordsModel(): Promise<Model> {
  const { model } = await scheduler();
  const memory = ([stability, stabilityFast, difficulty]: State) => ({ stability, stabilityFast, difficulty });
  return {
    step(state, elapsedDays, rating) {
      const { stability, stabilityFast, difficulty } = model.step({ memoryState: state ? memory(state) : null, elapsedDays, rating });
      return [stability, stabilityFast, difficulty];
    },
    recall: (state, days) => model.forgettingCurve(memory(state), days),
    interval: (state) => model.nextInterval(memory(state), 0.9),
  };
}
const short = (n: number) => +n.toPrecision(4);
function stepped(model: Model, before: State | undefined, at: number, rating: 1 | 2 | 3 | 4): State {
  const [stability, fast, difficulty] = model.step(before, before ? Math.max(0, at - before[3]) / DAY : 0, rating);
  const right = rating > 1;
  return [short(stability), short(fast), short(difficulty), at, (before?.[4] ?? 0) + (right ? 1 : 0), (before?.[5] ?? 0) + (right ? 0 : 1)];
}
/** Nobody knows a new word yet, so it begins like one that was forgotten: due again at once. */
function begun(model: Model, at: number): { u: State; p: State } {
  const state = stepped(model, undefined, at, 1);
  state[5] = 0;
  return { u: state, p: state };
}

/** Makes room for one more word each time: names go first, because nobody learns those. */
function roomIn(words: WordsDoc["words"]): () => boolean {
  let left = MOST_WORDS - Object.keys(words).length;
  return () => {
    if (left > 0) return !!left--;
    const name = Object.keys(words).find((key) => words[key].k === "name");
    if (name !== undefined) delete words[name];
    return name !== undefined;
  };
}
/** The words a sentence brings in go on the list. Of those that are there already, the form and a missing meaning are added. */
export function introduce(doc: WordsDoc, lang: string, fresh: New[], at: number, model: Model): WordsDoc {
  if (!fresh.length) return doc;
  const words = { ...doc.words };
  const find = finder(lang, words);
  const [hasRoom, start] = [roomIn(words), begun(model, at)];
  for (const { word, meaning, as, kind } of fresh) {
    const key = find.same(word) ?? entry(word);
    if (!key) continue;
    const had = Object.hasOwn(words, key) ? words[key] : undefined;
    if (!had && !hasRoom()) continue;
    const next: StoredWord = had ? { ...had, m: had.m ?? meaningOf(meaning) } : { m: meaningOf(meaning), ...(kind && { k: kind }), t: at, ...(kind !== "name" && start) };
    const form = entry(as);
    if (form && find.same(form) !== key) next.f = [...(next.f ?? []), form].slice(-MOST.forms);
    if (next.m === undefined) delete next.m;
    words[key] = next;
    find.add(key, next.f);
  }
  return { ...doc, words };
}
const halves = (line: string) => line.split(/\s*[=:–—→]\s*|\s+-\s+/, 2);
/** Words they knew before, as "một = one" or with the meaning apart. Whoever only
    understood one still has to show that they can use it. `sure`: they said so
    themselves. One right answer shows less, so that such a word comes back within
    days, not after two months. */
export function known(doc: WordsDoc, lang: string, list: (string | { word: string; meaning?: string })[], how: "use" | "understand", at: number, model: Model, sure = true): WordsDoc {
  const words = { ...doc.words };
  const find = finder(lang, words);
  const rating = sure ? 4 : 3;
  const [hasRoom, first] = [roomIn(words), stepped(model, undefined, at, rating)];
  for (const one of list) {
    const [text, sense] = typeof one === "string" ? halves(one) : [one.word, one.meaning];
    const key = find.same(text) ?? entry(text);
    if (!key) continue;
    const had = Object.hasOwn(words, key) ? words[key] : undefined;
    if (!had && !hasRoom()) continue;
    const m = had?.m ?? meaningOf(sense);
    // Known twice isn't better known.
    if (had?.o) {
      words[key] = { ...had, ...(m && { m }) };
      continue;
    }
    const before = had && { b: { ...(had.u && { u: had.u }), ...(had.p && { p: had.p }) } };
    words[key] = { ...(had ?? { t: at }), ...(m && { m }), ...before, o: 1, u: had?.u ? stepped(model, had.u, at, rating) : first, ...(how === "use" && { p: had?.p ? stepped(model, had.p, at, rating) : first }) };
    find.add(key, had?.f);
  }
  return { ...doc, words };
}
/** Longer than this it is a sentence, not a word of theirs. */
const PHRASE = { words: 5, characters: 10 };
/** What the teacher says they knew before it came up. It also names what it has just
    taught, and whole sentences. So a word on the list gets nothing from that but a
    meaning it lacks, and what is made up of such words isn't another one. */
export function knewBefore(doc: WordsDoc, lang: string, lines: string[], how: "use" | "understand", at: number, model: Model, sure = true): WordsDoc {
  const { same } = finderOf(lang, doc);
  const [lacking, others]: [New[], string[]] = [[], []];
  for (const line of lines) {
    const [word, meaning] = halves(line);
    const key = same(word);
    if (key) {
      if (meaning && !doc.words[key].m) lacking.push({ word: key, meaning });
      continue;
    }
    const { found, unknown, tokens } = cover(lang, word, itemsOf(lang, doc));
    const isMadeUp = !unknown.length && found.length > 1 && found.every((f) => f.sure);
    const isSentence = tokens.length > (unspaced(lang) ? PHRASE.characters : PHRASE.words) || (tokens.length > 2 && /[.?。？]\s*$/.test(word));
    if (!isMadeUp && !isSentence) others.push(line);
  }
  return known(introduce(doc, lang, lacking, at, model), lang, others, how, at, model, sure);
}
/** They don't know it yet. Said right after "I know this" it takes that back. */
export function unknown(doc: WordsDoc, key: string, at: number, model: Model): WordsDoc {
  const { b, o: _, u: _u, p: _p, ...had } = doc.words[key];
  return { ...doc, words: { ...doc.words, [key]: b?.u || b?.p ? { ...had, ...b } : { ...had, t: at, ...begun(model, at) } } };
}
export type Went = "right" | "slip" | "wrong";
/** How one word came out of an answer. `note`: "wrote sửa". */
export type Grade = { key: string; went: Went; note?: string };
const RATING = { right: 3, slip: 2, wrong: 1 } as const;
/** `use`: they had to come up with the word. `understand`: they had to know what it
    means. Neither: how it is spelt is all that an answer showed. */
export function grade(doc: WordsDoc, grades: Grade[], what: "use" | "understand" | undefined, at: number, model: Model): WordsDoc {
  const words = { ...doc.words };
  for (const { key, went, note } of grades) {
    const w = Object.hasOwn(words, key) ? words[key] : undefined;
    if (!w || w.k === "name") continue;
    const next: StoredWord = { ...w };
    if (what === "use") next.p = stepped(model, w.p, at, RATING[went]);
    // Whoever can use a word understands it. Not finding it says nothing about that.
    if (what === "understand" || (what === "use" && went !== "wrong")) next.u = stepped(model, w.u, at, what === "use" ? 3 : RATING[went]);
    if (what) delete next.b;
    if (what && went === "wrong") delete next.o;
    if (went === "right") delete next.n;
    else if (note) next.n = note.toWellFormed().replace(/[\p{Cc}\s]+/gu, " ").trim().slice(0, MOST.note);
    words[key] = next;
  }
  return grades.length ? { ...doc, words } : doc;
}
/** How clearly words were said. The latest counts for as much as all before it. */
export function said(doc: WordsDoc, scores: { key: string; score: number }[], at: number): WordsDoc {
  const words = { ...doc.words };
  for (const { key, score } of scores) {
    const w = Object.hasOwn(words, key) ? words[key] : undefined;
    if (!w || w.k) continue;
    words[key] = { ...w, s: [+(w.s ? (w.s[0] + score) / 2 : score).toFixed(2), (w.s?.[1] ?? 0) + 1, at] };
  }
  return scores.length ? { ...doc, words } : doc;
}

// How they stand -------------------------------------------------------------------

/** Remembered for three weeks or more. */
const LONG = 21;
/** So often a new word comes back in the lesson it began in. */
export const TIMES = 3;
/** New until they have it right once. Known: remembered for long and used at least once, or they said so. */
export const statusOf = (w: StoredWord, model: Model): WordView["status"] =>
  w.o ? "known" : !w.u?.[4] ? "new" : w.u[4] >= TIMES && model.interval(w.u) >= LONG && (w.p?.[4] ?? 0) > 0 ? "known" : "learning";
/** Not often enough right to be sure of, or wrong the last time. */
export const isShaky = (w: StoredWord) => !!w.n || (!w.o && (w.u?.[4] ?? 0) < TIMES);
/** Words, without patterns and names. */
export const countOf = (doc: WordsDoc) => Object.values(doc.words).filter((w) => !w.k).length;
export const lastSeen = (w: StoredWord) => Math.max(w.t, w.u?.[3] ?? 0, w.p?.[3] ?? 0);

/** A lesson, and what is left of its day. */
const TODAY = 14 * 60;
/** So many can wait to be asked again before fewer new ones come. */
const MANY_DUE = 30;
export type Plan = {
  /** New today and not used often enough yet, the longest ago first. */
  soon: string[];
  /** Fading, what is most likely forgotten first. What they knew before comes last. */
  due: string[];
  /** New words that came today, and how many should. */
  today: number;
  most: number;
};
export function plan(doc: WordsDoc, at: number, model: Model, pace = USUAL_PACE): Plan {
  const all = Object.entries(doc.words).filter(([, w]) => w.k !== "name");
  const newToday = (w: StoredWord) => !w.o && at - w.t < TODAY;
  const today = all.filter(([, w]) => newToday(w));
  const soon = today.filter(([, w]) => (w.p?.[4] ?? 0) < TIMES && at - lastSeen(w) >= 2).sort((a, b) => lastSeen(a[1]) - lastSeen(b[1]));
  const chance = (w: StoredWord) => Math.min(...[w.u, w.p].flatMap((s) => (s ? model.recall(s, Math.max(0, at - s[3]) / DAY) : [])));
  const due = all
    .filter(([, w]) => !newToday(w))
    .map(([key, w]) => ({ key, own: w.o ?? 0, chance: chance(w) }))
    .filter((w) => w.chance < 0.9)
    .sort((a, b) => a.own - b.own || a.chance - b.chance);
  const load = Math.max(0, due.filter((w) => !w.own).length - MANY_DUE);
  return { soon: soon.map(([key]) => key), due: due.map((w) => w.key), today: today.filter(([, w]) => !w.k).length, most: Math.min(pace, Math.max(2, pace - Math.floor(load / 10))) };
}
export function viewOf(doc: WordsDoc, key: string, model: Model): WordView {
  const w = doc.words[key];
  return {
    word: key,
    ...(w.m && { meaning: w.m }),
    ...(w.k === "grammar" && { kind: w.k }),
    status: statusOf(w, model),
    ...(w.f?.length && { forms: w.f }),
    ...(w.n && { slip: w.n }),
    ...(w.s && { said: w.s[0] }),
  };
}

// Where they are kept ----------------------------------------------------------------

const Word = z.string().min(1).max(200);
const Change = z.union([
  z.strictObject({ known: Word }),
  z.strictObject({ unknown: Word }),
  z.strictObject({ drop: Word }),
  z.strictObject({ clear: z.literal(true) }),
  z.strictObject({ add: z.array(z.object({ word: Word, meaning: z.string().max(1000).optional() })).min(1).max(MOST_ADDED) }),
]);

export function createWords({ s3, bucket, now = minute }: { s3: Storage; bucket: string; now?: () => number }) {
  const documents = new Map<string, ReturnType<typeof createDocument<WordsDoc>>>();
  function of(lang: string) {
    if (!isLanguage(lang)) throw new Invalid("That language can’t be practised yet.");
    if (!documents.has(lang)) documents.set(lang, createDocument<WordsDoc>({ s3, bucket, path: `words/${lang}.json`, shape: (doc) => ({ ...doc, version: 1, words: doc?.words ?? {} }) }));
    return documents.get(lang)!;
  }
  const listOf = (lang: string, doc: WordsDoc, model: Model): WordList => {
    const { today, due } = plan(doc, now(), model);
    const keys = Object.keys(doc.words).filter((key) => doc.words[key].k !== "name");
    return { lang, words: keys.reverse().sort((a, b) => doc.words[b].t - doc.words[a].t).map((key) => viewOf(doc, key, model)), today, due: due.length };
  };
  async function list(account: string, lang: unknown): Promise<WordList> {
    const [doc, model] = await Promise.all([of(lang as string).read(account), wordsModel()]);
    return listOf(lang as string, doc, model);
  }
  /** What they say about their own words (`WordsChange` in lib/schema/words.ts). */
  async function change(account: string, lang: unknown, input: unknown): Promise<WordList> {
    const document = of(lang as string);
    const wanted: WordsChange | undefined = Change.safeParse(input).data;
    if (!wanted) throw new Invalid(Array.isArray((input as any)?.add) && (input as any).add.length > MOST_ADDED ? `Add at most ${MOST_ADDED} words at once.` : "That isn’t a change to your words.");
    const model = await wordsModel();
    const doc = await document.update(account, (doc) => {
      const at = now();
      if ("clear" in wanted) return Object.keys(doc.words).length ? { ...doc, words: {} } : doc;
      if ("add" in wanted) {
        const before = Object.keys(doc.words).length;
        const next = known(doc, lang as string, wanted.add, "use", at, model);
        if (!wanted.add.some(({ word }) => finderOf(lang as string, next).same(word)))
          throw new Invalid(before >= MOST_WORDS ? `Your ${languageName(lang as string)} list is full.` : "Write one word a line, in the language you’re learning.");
        return next;
      }
      const word = "known" in wanted ? wanted.known : "unknown" in wanted ? wanted.unknown : wanted.drop;
      const key = Object.hasOwn(doc.words, word) ? word : finderOf(lang as string, doc).same(word);
      if ("drop" in wanted) {
        if (!key) return doc;
        const { [key]: _, ...words } = doc.words;
        return { ...doc, words };
      }
      if (!key) throw new Invalid(`“${word}” isn’t among your words any more.`);
      return "known" in wanted ? known(doc, lang as string, [{ word: key }], "use", at, model) : unknown(doc, key, at, model);
    });
    return listOf(lang as string, doc, model);
  }
  return {
    read: (account: string, lang: string) => of(lang).read(account),
    /** `change` may run more than once. */
    update: (account: string, lang: string, change: (doc: WordsDoc) => WordsDoc) => of(lang).update(account, change),
    list,
    change,
  };
}
export type Words = ReturnType<typeof createWords>;
