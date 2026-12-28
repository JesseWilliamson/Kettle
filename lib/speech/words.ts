"use client";

// The words this account has met, of each language. They are saved on the server
// (app/v2/words) and asked for when somebody first needs them. After that the
// stream of a reply says what is new (`words` in lib/schema/chat.ts).
import { useEffect } from "react";
import { create } from "zustand";
import { api } from "@/lib/api";
import type { WordList, WordsChange, WordView } from "@/lib/schema/words";

const store = create<Record<string, WordList>>()(() => ({}));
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
/** As it is said: "năm (year)" and "stehe … auf" have more in them. */
export const spokenOf = (word: string) => word.replace(/\s*\([^)]*\)/g, "").replace(/\s*(?:…|\.\.\.)\s*/g, " ").trim();
/** "1 word", "46 words". */
export const countOf = (n: number) => `${n.toLocaleString("en")} word${n === 1 ? "" : "s"}`;

/** `lang`: none asks for nothing. */
export function useWords(lang?: string): WordList | undefined {
  useEffect(() => void (lang && loadWords(lang).catch(() => {})), [lang]);
  return store((s) => (lang ? s[lang] : undefined));
}
