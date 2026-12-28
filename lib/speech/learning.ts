"use client";

// The languages this account is learning, with the accent and the voice of each.
// They are saved on the server with the voice settings (app/v2/voice/learning)
// and asked for when somebody first needs them.
import { useEffect } from "react";
import { create } from "zustand";
import { api } from "@/lib/api";
import type { Learning } from "@/lib/schema/speech";
import type { LearningChange } from "@/lib/schema/voice";
import { firstAccent } from "./languages";

const NONE: Learning[] = [];
const store = create<{ learning?: Learning[] }>()(() => ({}));
let loading: Promise<Learning[]> | undefined;

/** Asks once; again only after it failed. */
export function loadLearning(): Promise<Learning[]> {
  loading ??= api.learning().then(
    ({ learning }) => (store.setState({ learning }), learning),
    (e) => {
      loading = undefined;
      throw e;
    },
  );
  return loading;
}
/** Saves a change, and has it everywhere on the page. */
export async function changeLearning(change: LearningChange): Promise<Learning[]> {
  const { learning } = await api.learning(change);
  loading = Promise.resolve(learning);
  store.setState({ learning });
  return learning;
}
/** The teacher changed it: what is shown of it is asked for again. */
export function learningChanged() {
  loading = undefined;
  void loadLearning().catch(() => {});
}
/** Empty until it is here, and where no language was chosen. */
export function useLearning(): Learning[] {
  useEffect(() => void loadLearning().catch(() => {}), []);
  return store((s) => s.learning) ?? NONE;
}
/** One language, as chosen or as it starts. Without a `voice`, one can still be chosen. */
export function learningOf(lang: string): Learning {
  const chosen = store.getState().learning?.find((l) => l.lang === lang);
  const accent = chosen?.accent ?? firstAccent(lang);
  return { ...(chosen ?? { lang }), ...(accent && { accent }) };
}
/** One of them, null when it isn't, and undefined until that is known. */
export function useLearningOf(lang: string): Learning | null | undefined {
  useEffect(() => void loadLearning().catch(() => {}), []);
  return store((s) => s.learning && (s.learning.find((l) => l.lang === lang) ?? null));
}
/** Those of "vi es" that they learn. Asks only when there are some. */
export function useLearnt(langs: string): string {
  useEffect(() => void (langs && loadLearning().catch(() => {})), [langs]);
  return store((s) => (langs ? langs.split(" ").filter((lang) => s.learning?.some((l) => l.lang === lang)).join(" ") : ""));
}
/** Whether it is one of them, as far as that is known by now. */
export const isLearning = (lang: string): boolean => !!store.getState().learning?.some((l) => l.lang === lang);
/** Tells when any of it changes. */
export const onLearning = (changed: () => void) => store.subscribe(changed);
