"use client";

// Says a phrase: with ElevenLabs where the server has a key for it
// (lib/server/voice.ts), or else with a voice the browser has.
import { api } from "@/lib/api";
import type { Phrase } from "@/lib/speech/schema";
import { bestVoice, browserSpeaker } from "@/lib/voice/browser-voice";
import { isLanguage } from "./languages";
import { serverHas } from "@/lib/settings";

/** ElevenLabs, the browser's own, or none for this language. */
export type Speaks = "voice" | "browser" | false;

const synth = () => (typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window ? window.speechSynthesis : undefined);
export function speaks(lang: string): Speaks {
  if (serverHas().voice && isLanguage(lang) && typeof OfflineAudioContext !== "undefined") return "voice";
  // Browsers may list their voices only a moment after they are first asked.
  return bestVoice(synth()?.getVoices() ?? [], lang) ? "browser" : false;
}

const MOST_KEPT = 200;
/** By language and words. */
const kept = new Map<string, Promise<AudioBuffer>>();

/** The phrase in its language's voice. Rejects with an ApiError whose message is
    for the person, such as when the service refuses. */
export async function spoken({ lang, text }: Phrase): Promise<AudioBuffer> {
  const key = JSON.stringify([lang, text]);
  let sound = kept.get(key);
  if (!sound) {
    sound = api.say({ lang, text }).then((mp3) => new OfflineAudioContext(1, 1, 44_100).decodeAudioData(mp3));
    kept.set(key, sound);
    sound.catch(() => kept.get(key) === sound && kept.delete(key));
    if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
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
