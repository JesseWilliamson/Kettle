"use client";

// Says a phrase in the voice chosen for its language (Settings → Languages). It is
// made by ElevenLabs once and kept on the server (lib/server/speaking.ts), and
// here for as long as the page is open.
import { voiceHost } from "@/lib/account";
import { api } from "@/lib/api";
import type { Phrase } from "@/lib/schema/speech";
import { bestVoice, browserSpeaker } from "@/lib/voice/browser-voice";
import { isLanguage } from "./languages";
import { learningOf, loadLearning, onLearning } from "./learning";

/** ElevenLabs, the browser's own, or none for this language. */
export type Speaks = "voice" | "browser" | false;

const synth = () => (typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window ? window.speechSynthesis : undefined);
export function speaks(lang: string): Speaks {
  if (voiceHost && isLanguage(lang) && typeof OfflineAudioContext !== "undefined") return "voice";
  // Browsers may list their voices only a moment after they are first asked.
  return bestVoice(synth()?.getVoices() ?? [], lang) ? "browser" : false;
}

const MOST_KEPT = 200;
/** By language, voice and words. */
const kept = new Map<string, Promise<AudioBuffer>>();
/** A phrase said by the voice of before isn't what was chosen now. */
export const sayAnew = () => kept.clear();
if (typeof window !== "undefined") onLearning(sayAnew);

/** The phrase in its language's voice. Rejects with an ApiError whose message is
    for the person, such as when the month's budget is used up. */
export async function spoken({ lang, text }: Phrase): Promise<AudioBuffer> {
  await loadLearning().catch(() => {});
  const key = JSON.stringify([lang, learningOf(lang).voice ?? "", text]);
  let sound = kept.get(key);
  if (!sound) {
    sound = api.say({ lang, text }).then((mp3) => new OfflineAudioContext(1, 1, 44_100).decodeAudioData(mp3));
    kept.set(key, sound);
    sound.catch(() => kept.get(key) === sound && kept.delete(key));
    if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
  }
  return sound;
}

/** The sentence of a question that is only to be heard. The page never gets its words. */
export function heard(chatId: string, questionId: string): Promise<AudioBuffer> {
  let sound = kept.get(questionId);
  if (!sound) {
    sound = api.sayQuestion(chatId, questionId).then((mp3) => new OfflineAudioContext(1, 1, 44_100).decodeAudioData(mp3));
    kept.set(questionId, sound);
    sound.catch(() => kept.get(questionId) === sound && kept.delete(questionId));
  }
  return sound;
}

/** Says it with the browser's own voice, to its end. Rejects where that can't. */
export async function browserSays(text: string, lang: string): Promise<void> {
  const own = synth();
  if (!own) throw Error("This browser can’t speak.");
  own.cancel();
  await browserSpeaker(own, SpeechSynthesisUtterance, lang).say(text);
}
