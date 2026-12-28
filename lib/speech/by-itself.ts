"use client";

// What a card says by itself when it appears: the sentence to listen to, or a new
// word. Each once, and never over somebody: the teacher's voice finishes first, and
// a page that isn't looked at waits until it is.
import { preferences } from "@/lib/account";
import { useVoice } from "@/lib/voice";
import { learningOf, loadLearning } from "./learning";

const KEY = "speech:said";
const MOST = 300;
let said: string[] | undefined;
function before(): string[] {
  if (said) return said;
  try {
    const kept: unknown = JSON.parse(preferences.getItem(KEY) ?? "[]");
    said = Array.isArray(kept) ? kept.filter((id) => typeof id === "string") : [];
  } catch {
    said = [];
  }
  return said;
}
function remember(id: string) {
  said = [...before().filter((other) => other !== id), id].slice(-MOST);
  try {
    preferences.setItem(KEY, JSON.stringify(said));
  } catch {} // then it is said again after a reload
}
/** It was heard already, so nothing says it once more by itself. */
export const wasSaid = remember;

const busy = () => {
  const { talking, dictating } = useVoice.getState();
  return document.hidden || !!dictating || (!!talking && talking.phase !== "listening" && talking.phase !== "paused");
};

/** Runs `say` as soon as nobody is in its way, unless it was done before or they
    want to press a button for it. Returns what takes that back. */
export function sayByItself(id: string, lang: string, say: () => Promise<unknown>): () => void {
  const off: (() => void)[] = [];
  let over = false;
  const stop = () => {
    over = true;
    off.splice(0).forEach((undo) => undo());
  };
  const look = () => {
    if (over || busy()) return;
    stop();
    remember(id);
    say().catch(() => {}); // the button is there
  };
  // Without a touch or a key browsers keep the sound back, and would play it with the first one.
  if (before().includes(id) || !navigator.userActivation?.hasBeenActive) return stop;
  void loadLearning()
    .catch(() => {})
    .then(() => {
      if (over || learningOf(lang).quiet) return;
      document.addEventListener("visibilitychange", look);
      off.push(() => document.removeEventListener("visibilitychange", look), useVoice.subscribe(look));
      look();
    });
  return stop;
}
