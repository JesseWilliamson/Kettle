"use client";

// Plays one speech sound: its recording, fetched when it is first asked for, or
// a hum. Through the player like everything else, so that one thing plays at a
// time and a conversation by voice waits.
import { hum, HUM_RATE } from "../hum";
import { phraseKey, play, playPhrase } from "../player";
import { type About, type Plays, recordingOf } from "./index";

const kept = new Map<string, Promise<AudioBuffer>>();
function recorded(sign: string): Promise<AudioBuffer> {
  let sound = kept.get(sign);
  if (!sound) {
    sound = fetch("/sounds/" + recordingOf(sign)!.file).then(async (answer) => {
      if (!answer.ok) throw Error("No recording of " + sign);
      return new OfflineAudioContext(1, 1, 44_100).decodeAudioData(await answer.arrayBuffer());
    });
    kept.set(sign, sound);
    sound.catch(() => kept.delete(sign));
  }
  return sound;
}

/** Between two sounds in a row. */
export const PAUSE_S = 0.14;
/** One after the other, as one sound. */
function row(parts: Float32Array[], rate: number): AudioBuffer {
  const pause = Math.round(PAUSE_S * rate);
  const sound = new AudioBuffer({ length: parts.reduce((sum, p) => sum + p.length, pause * (parts.length - 1)), sampleRate: rate, numberOfChannels: 1 });
  let at = 0;
  for (const part of parts) {
    sound.getChannelData(0).set(part, at);
    at += part.length + pause;
  }
  return sound;
}

export const soundKey = (lang: string, shown: string) => "sound " + lang + " " + shown;
/** What plays while it's heard, or nothing where only the practised word has it. */
export const keyOf = ({ plays, shown }: About, lang: string) => plays && ("word" in plays ? phraseKey({ lang, text: plays.word }) : soundKey(lang, shown));
/** Rejects when its recording can't be had. */
export function playSound(key: string, plays: Plays, lang: string): Promise<void> {
  // A word is said as any phrase is.
  if ("word" in plays) return playPhrase({ lang, text: plays.word });
  return play(key, async () => {
    if ("hums" in plays) return { sound: row(plays.hums.map(hum), HUM_RATE) };
    const sounds = await Promise.all(plays.signs.map(recorded));
    if (sounds.length === 1) return { sound: sounds[0], to: plays.cut };
    return { sound: row(sounds.map((s) => s.getChannelData(0)), sounds[0].sampleRate) };
  });
}
