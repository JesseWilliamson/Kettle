"use client";

// The learner's words and their history, as the page has them. Changes go to the
// database first, and show once they are kept.
import { create } from "zustand";
import { z } from "zod";
import { db, onOthers, tellOthers } from "./db";
import { asWord, deckOf } from "./decks";
import { knownOf, dayOf, type Known } from "./engine/memory";
import { nextNew, roomToday } from "./engine/pace";
import { wordId } from "./engine/text";
import { Settings, useSettings } from "./settings";
import { Review, Spent, Word, type NewWord } from "./types";

type Store = { ready: boolean; failed?: boolean; words: Map<string, Word>; logs: Map<string, Review[]>; spent: Spent[] };
export const useStore = create<Store>()(() => ({ ready: false, words: new Map(), logs: new Map(), spent: [] }));

const NONE: Review[] = [];
const kept = new WeakMap<Review[], Known>();
/** What is known of a word. Worked out once for each state of its log. */
export function known(id: string, logs = useStore.getState().logs): Known {
  const log = logs.get(id) ?? NONE;
  let k = kept.get(log);
  if (!k) kept.set(log, (k = knownOf(log)));
  return k;
}
const logsOf = (reviews: Review[]) => {
  const logs = new Map<string, Review[]>();
  for (const r of reviews.toSorted((a, b) => a.at - b.at)) logs.get(r.word)?.push(r) ?? logs.set(r.word, [r]);
  return logs;
};

async function read() {
  const d = await db();
  const [words, reviews, spent, settings] = await Promise.all([d.getAll("words"), d.getAll("reviews"), d.getAll("spent"), d.get("settings", "settings")]);
  const good = Settings.safeParse(settings).data;
  if (good) useSettings.setState(good);
  useStore.setState({ ready: true, words: new Map(words.map((w) => [w.id, w])), logs: logsOf(reviews), spent });
}
let loading: Promise<void> | undefined;
export const load = () =>
  (loading ??= read().then(
    () => onOthers(() => void read()),
    () => useStore.setState({ failed: true }),
  ));

/** The words of the language being learnt, in the deck's order. */
export const wordsOf = (words: Map<string, Word>, lang: string) => [...words.values()].filter((w) => w.lang === lang).sort((a, b) => a.rank - b.rank);

export async function changeSettings(change: Partial<Settings>) {
  const next = Settings.parse({ ...useSettings.getState(), ...change });
  await (await db()).put("settings", next, "settings");
  useSettings.setState(next);
  tellOthers();
}
/** Keeps words. One that is there already stays as it is. */
export async function addWords(lang: string, words: NewWord[], from: Word["from"]): Promise<Word[]> {
  const now = useStore.getState().words;
  let rank = Math.max(-1, ...wordsOf(now, lang).map((w) => w.rank));
  const fresh = [...new Map(words.map((w) => [wordId(lang, w.text), w])).entries()].filter(([id]) => !now.has(id)).map(([, w]) => asWord(lang, w, ++rank, from));
  await putWords(fresh);
  return words.map((w) => useStore.getState().words.get(wordId(lang, w.text))!);
}
export async function putWords(words: Word[]) {
  const tx = (await db()).transaction("words", "readwrite");
  await Promise.all([...words.map((w) => tx.store.put(w)), tx.done]);
  useStore.setState((s) => ({ words: new Map([...s.words, ...words.map((w) => [w.id, w] as const)]) }));
  tellOthers();
}
/** Its reviews stay in the log: they are what happened. */
export async function removeWord(id: string) {
  await (await db()).delete("words", id);
  useStore.setState((s) => ({ words: new Map([...s.words].filter(([k]) => k !== id)) }));
  tellOthers();
}
export async function log(reviews: Omit<Review, "at" | "lang">[]) {
  if (!reviews.length) return;
  const at = Date.now();
  const all = reviews.map((r) => Review.parse({ ...r, at, lang: r.word.split(":")[0] }));
  const tx = (await db()).transaction("reviews", "readwrite");
  await Promise.all([...all.map((r) => tx.store.add(r)), tx.done]);
  useStore.setState((s) => {
    const logs = new Map(s.logs);
    for (const r of all) logs.set(r.word, [...(logs.get(r.word) ?? []), r]);
    return { logs };
  });
  tellOthers();
}
export async function spend(spent: Spent) {
  await (await db()).add("spent", spent);
  useStore.setState((s) => ({ spent: [...s.spent, spent] }));
  tellOthers();
}
/** Whether something was already shown about this word today, so that saying it ten times counts once. */
export const shownToday = (id: string, test: (r: Review) => boolean, now = Date.now()) => (useStore.getState().logs.get(id) ?? NONE).some((r) => dayOf(r.at) === dayOf(now) && test(r));

/** Begins a language with its deck, where the app has one. */
export async function begin(lang: string, words?: NewWord[]) {
  if (words) await addWords(lang, words, "deck");
  else if (!wordsOf(useStore.getState().words, lang).length) await putWords(deckOf(lang));
  await changeSettings({ lang });
}

/** What today still has room for, and the words that come next. */
export function today({ words, logs }: Pick<Store, "words" | "logs">, { lang, pace }: Pick<Settings, "lang" | "pace">, now: number) {
  const mine = wordsOf(words, lang);
  const of = (w: Word) => known(w.id, logs);
  const room = roomToday({ pace, known: mine.map(of), reviews: mine.map((w) => logs.get(w.id) ?? NONE), now });
  return { words: mine, of, room, fresh: nextNew(mine, of, room.left) };
}

// A copy to keep, or to take to another browser ------------------------------------
const Backup = z.object({ app: z.literal("idiolect"), version: z.literal(1), settings: Settings, words: z.array(Word), reviews: z.array(Review), spent: z.array(Spent) });
export async function backup(): Promise<string> {
  const d = await db();
  const [words, reviews, spent] = await Promise.all([d.getAll("words"), d.getAll("reviews"), d.getAll("spent")]);
  return JSON.stringify({ app: "idiolect", version: 1, settings: useSettings.getState(), words, reviews, spent });
}
/** Adds what isn't here yet; nothing here is lost. Gives how many reviews came. */
export async function restore(text: string): Promise<number> {
  let copy: z.infer<typeof Backup>;
  try {
    copy = Backup.parse(JSON.parse(text));
  } catch {
    throw Error("That isn’t a copy made by Idiolect.");
  }
  const d = await db();
  const tx = d.transaction(["words", "reviews", "spent"], "readwrite");
  const key = (r: Review) => [r.word, r.skill, r.at, r.grade].join(" ");
  const have = new Set((await tx.objectStore("reviews").getAll()).map(key));
  const spentHere = new Set((await tx.objectStore("spent").getAll()).map((s) => s.at + s.strand));
  const words = new Set(await tx.objectStore("words").getAllKeys());
  const reviews = copy.reviews.filter((r) => !have.has(key(r)));
  await Promise.all([
    ...copy.words.filter((w) => !words.has(w.id)).map((w) => tx.objectStore("words").put(w)),
    ...reviews.map((r) => tx.objectStore("reviews").add(r)),
    ...copy.spent.filter((s) => !spentHere.has(s.at + s.strand)).map((s) => tx.objectStore("spent").add(s)),
    tx.done,
  ]);
  if (!useSettings.getState().lang) await changeSettings(copy.settings);
  await read();
  tellOthers();
  return reviews.length;
}
