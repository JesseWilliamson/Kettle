// Reading aloud with the voices the browser has (speechSynthesis).
import { type Speaker, VoiceTrouble } from "./types";

/** The best voice for a language. Voices on the device start at once, work
    offline and don't stop after 15 seconds, so they come first. */
export function bestVoice<V extends Pick<SpeechSynthesisVoice, "name" | "lang" | "localService" | "default">>(voices: V[], language: string): V | undefined {
  const norm = (tag: string) => tag.toLowerCase().replace("_", "-");
  const want = norm(language);
  const score = (v: V) => {
    const lang = norm(v.lang);
    if (lang.split("-")[0] !== want.split("-")[0]) return -1;
    return (
      (v.localService ? 100 : 0) +
      (/premium|enhanced|natural|neural|siri/i.test(v.name) ? 40 : 0) +
      (lang === want ? 20 : 0) +
      (v.default ? 5 : 0) -
      // Robots and jokes that Apple and eSpeak list among the rest.
      (/espeak|compact|eloquence|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|ralph|junior|kathy/i.test(v.name) ? 60 : 0)
    );
  };
  return voices.map((v) => [score(v), v] as const).filter(([s]) => s >= 0).sort((a, b) => b[0] - a[0])[0]?.[1];
}

/** Sentences one by one: Chrome's voices stop in the middle of long texts. */
export function shortPieces(text: string, most = 180): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > most) {
    const head = rest.slice(0, most + 1);
    const cut = [/^[\s\S]*[;:.!?](?=\s)/, /^[\s\S]*,(?=\s)/, /^[\s\S]*(?=\s)/].map((r) => r.exec(head)?.[0].length ?? 0).find((n) => n > most / 3) ?? most;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  return rest ? [...out, rest] : out;
}

/** It has begun by now, or it never will: some browsers have no voice at all. */
const START_MS = 4_000;

export function browserSpeaker(synth: SpeechSynthesis, Utterance: typeof SpeechSynthesisUtterance, language: string): Speaker {
  let stopNow: (() => void) | undefined;
  // Kept here: Chrome drops an utterance nobody holds, and its end with it.
  let current: SpeechSynthesisUtterance | undefined;
  function one(text: string): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const utterance = (current = new Utterance(text));
      const voice = bestVoice(synth.getVoices(), language);
      if (voice) utterance.voice = voice;
      utterance.lang = voice?.lang ?? language;
      const over = (end: () => void) => {
        clearTimeout(timer);
        utterance.onstart = utterance.onend = utterance.onerror = null;
        stopNow = undefined;
        end();
      };
      let timer = setTimeout(() => over(() => (synth.cancel(), reject(new VoiceTrouble("mute")))), START_MS);
      utterance.onstart = () => {
        clearTimeout(timer);
        // Now and then the end is never reported.
        timer = setTimeout(() => over(() => (synth.cancel(), resolve(true))), 4_000 + text.length * 150);
      };
      utterance.onend = () => over(() => resolve(true));
      utterance.onerror = (e) => over(() => (e.error === "interrupted" || e.error === "canceled" ? resolve(false) : reject(new VoiceTrouble("mute"))));
      stopNow = () => over(() => resolve(false));
      synth.speak(utterance);
    });
  }
  return {
    unlock() {
      const silent = new Utterance(" ");
      silent.volume = 0;
      synth.cancel();
      synth.speak(silent);
    },
    async say(text) {
      for (const piece of shortPieces(text)) if (!(await one(piece))) return false;
      return true;
    },
    stop() {
      stopNow?.();
      synth.cancel();
      current = undefined;
    },
  };
}
