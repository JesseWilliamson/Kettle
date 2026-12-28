"use client";

// The words this account has met, of each language. They are saved on the server
// (app/v2/words) and asked for when somebody first needs them. After that the
// stream of a reply says what is new (`words` in lib/schema/chat.ts).
import { useEffect, useMemo } from "react";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";
import { api } from "@/lib/api";
import type { Question } from "@/lib/schema/chat";
import type { WordList, WordsChange, WordView } from "@/lib/schema/words";
import { introducing, vocabularyOf, type Vocabulary } from "./forgotten";
import { isLearning, useLearnt } from "./learning";

const store = create<Record<string, WordList>>()(() => ({}));
const NOBODYS: WordView[] = [];
const loading = new Map<string, Promise<WordList>>();
const keep = (list: WordList) => (store.setState({ [list.lang]: list }), list);

/** Asks once; again only after it failed, or when it should be `fresh`. */
export function loadWords(lang: string, fresh = false): Promise<WordList> {
  const had = !fresh && loading.get(lang);
  if (had) return had;
  const coming = api.words(lang).then(keep);
  loading.set(lang, coming);
  coming.catch(() => loading.get(lang) === coming && loading.delete(lang));
  return coming;
}
/** Saves a change, and has it everywhere on the page. */
export async function changeWords(lang: string, change: WordsChange): Promise<WordList> {
  const list = keep(await api.words(lang, change));
  loading.set(lang, Promise.resolve(list));
  return list;
}
/** The teacher brought some in, or an answer showed how well they are known. */
export function wordsMet(lang: string, words: WordView[]) {
  const list = store.getState()[lang];
  // What isn't here yet will have them when it comes.
  if (!list) return;
  const news = new Map(words.map((w) => [w.word, w]));
  const kept = list.words.map((w) => {
    const now = news.get(w.word);
    news.delete(w.word);
    return now ?? w;
  });
  keep({ ...list, words: [...news.values(), ...kept], today: list.today + news.size });
}

/** Those that are here already. */
export const wordsOf = (lang: string): WordView[] => store.getState()[lang]?.words ?? [];
/** "1 word", "46 words". */
export const countOf = (n: number) => `${n.toLocaleString("en")} word${n === 1 ? "" : "s"}`;

/** `lang`: none asks for nothing. */
export function useWords(lang?: string): WordList | undefined {
  useEffect(() => void (lang && loadWords(lang).catch(() => {})), [lang]);
  return store((s) => (lang ? s[lang] : undefined));
}

const made = new Map<string, { list: WordView[]; of: string; vocabulary: Vocabulary }>();
/** The same object until there are other words: an answer that only shows how well
    they know them doesn't have every reply rendered again. */
function vocabulary(lang: string, list: WordView[]): Vocabulary {
  const had = made.get(lang);
  if (had?.list === list) return had.vocabulary;
  const of = JSON.stringify(list.map((w) => [w.word, w.meaning, w.forms, w.kind, w.status === "new"]));
  const now = { list, of, vocabulary: had?.of === of ? had.vocabulary : vocabularyOf(lang, list) };
  made.set(lang, now);
  return now.vocabulary;
}
const NONE: Vocabulary[] = [];
/** With what the card of a reply introduces. */
function withCard(known: Vocabulary[], question?: Question): Vocabulary[] {
  const card = question?.kind === "write" ? { lang: question.lang, fresh: question.fresh } : question?.kind === "say" ? { lang: question.phrase.lang, fresh: question.fresh } : undefined;
  return known.map((one) => (card?.fresh?.length && card.lang === one.lang ? introducing(one, card.fresh) : one));
}
/** What `useVocabulary` gives, by the words that are here by now. */
export const vocabularies = (taught: string, question?: Question): Vocabulary[] =>
  withCard(taught.split(" ").filter(isLearning).map((lang) => vocabulary(lang, store.getState()[lang]?.words ?? NOBODYS)), question);
/** What tells the forgotten phrases of a reply, and the new ones. `taught`: "vi" or "vi es", what its chat
    taught when it came. `question`: its card, which can introduce words. */
export function useVocabulary(taught: string, question?: Question): Vocabulary[] {
  const langs = useLearnt(taught);
  useEffect(() => {
    if (langs) for (const lang of langs.split(" ")) void loadWords(lang).catch(() => {});
  }, [langs]);
  const known = store(useShallow((s) => (langs ? langs.split(" ").map((lang) => vocabulary(lang, s[lang]?.words ?? NOBODYS)) : NONE)));
  return useMemo(() => (known.length ? withCard(known, question) : NONE), [known, question]);
}
