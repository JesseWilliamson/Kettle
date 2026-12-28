"use client";

// Plays what speaking practice has to play: a phrase in its voice, a word cut
// out of it, and one's own recording. One thing at a time on the page, and a
// conversation by voice waits meanwhile.
import { useSyncExternalStore } from "react";
import { create } from "zustand";
import type { Phrase, Reading } from "@/lib/schema/speech";
import { voice } from "@/lib/voice";
import { bestVoice } from "@/lib/voice/browser-voice";
import { judge } from "./ear";
import { listens } from "./hush";
import { learningOf } from "./learning";
import type { Take } from "./recorder";
import { browserSays, heard, speaks, type Speaks, spoken } from "./voice";

/** A sound, or the part of it from one second to another. */
type Clip = { sound: AudioBuffer; from?: number; to?: number; gain?: number };
/** What the browser says itself has no sound to hold. */
type Said = { say: () => Promise<void> };
type Source = () => Clip | Said | Promise<Clip | Said>;

/** What plays, by its key. coming: its sound is on its way. */
const store = create<{ key?: string; at?: "coming" | "sounding" }>()(() => ({}));
export const usePlaying = (key: string) => store((s) => (s.key === key ? s.at : undefined));

let context: AudioContext | undefined;
/** Changes when what plays, and what waits for it, no longer counts. */
let turn = 0;
/** How many play or wait to, and when the last of them is over. */
let waiting = 0;
let line: Promise<void> = Promise.resolve();
let quiet: (() => void) | undefined;
let since: { began: number; from: number } | undefined;
let giveBack: (() => void) | undefined;

function rest() {
  store.setState({ key: undefined, at: undefined });
  giveBack?.();
  giveBack = undefined;
}
export function stopPlaying() {
  if (!waiting) return;
  turn++;
  waiting = 0;
  line = Promise.resolve();
  quiet?.();
  rest();
}
/** Where the sound that plays is, in its own seconds. */
export const playedTo = () => since && context && since.from + Math.max(0, context.currentTime - (context.outputLatency || 0) - since.began);

/**
 * Plays something once it is there. `inTurn`: after what plays now, so that two
 * versions of a word are heard one after the other. Call it in the tap: phones
 * start no sound otherwise. Rejects when there is nothing to play after all.
 */
export async function play(key: string, source: Source, { inTurn = false } = {}): Promise<void> {
  if (!inTurn) {
    listens();
    stopPlaying();
  }
  const mine = turn;
  const before = line;
  giveBack ??= voice.lend("player", stopPlaying);
  void (context ??= new AudioContext()).resume().catch(() => {});
  if (!waiting++) store.setState({ key, at: "coming" });
  const run = async () => {
    const coming = Promise.resolve().then(source);
    coming.catch(() => {});
    await before;
    if (mine !== turn) return;
    store.setState({ key, at: "coming" });
    const found = await coming;
    if (mine !== turn) return;
    store.setState({ key, at: "sounding" });
    await ("say" in found ? say(found) : sound(found));
  };
  const running = run();
  line = running.catch(() => {});
  try {
    await running;
  } finally {
    if (mine === turn && !--waiting) rest();
  }
}
function sound({ sound, from = 0, to = sound.duration, gain = 1 }: Clip): Promise<void> {
  const audio = context!;
  return new Promise((resolve) => {
    const node = audio.createBufferSource();
    const volume = audio.createGain();
    node.buffer = sound;
    node.connect(volume).connect(audio.destination);
    const began = audio.currentTime + 0.02;
    const seconds = Math.max(0.02, to - from);
    // A cut in the middle of a sound would click.
    volume.gain.setValueAtTime(0, began);
    volume.gain.linearRampToValueAtTime(gain, began + 0.008);
    volume.gain.setValueAtTime(gain, began + Math.max(0.01, seconds - 0.02));
    volume.gain.linearRampToValueAtTime(0, began + seconds);
    node.start(began, from, seconds);
    since = { began, from };
    const end = () => {
      node.onended = null;
      quiet = since = undefined;
      resolve();
    };
    node.onended = end;
    quiet = () => (node.stop(), end());
  });
}
function say({ say }: Said): Promise<void> {
  return new Promise((resolve, reject) => {
    const end = () => ((quiet = undefined), resolve());
    quiet = () => (speechSynthesis.cancel(), end());
    say().then(end, (e) => (end(), reject(e)));
  });
}

// What there is to play --------------------------------------------------------
const browserHasOne = (lang: string) => "speechSynthesis" in window && !!bestVoice(speechSynthesis.getVoices(), lang);
/** Browsers may name their voices only a moment after they are asked. */
const onVoices = (changed: () => void) => {
  if (!("speechSynthesis" in window) || !speechSynthesis.addEventListener) return () => {};
  speechSynthesis.addEventListener("voiceschanged", changed);
  return () => speechSynthesis.removeEventListener("voiceschanged", changed);
};
export const useSpeaks = (lang: string): Speaks => useSyncExternalStore(onVoices, () => speaks(lang), () => false);

export const phraseKey = ({ lang, text }: Phrase) => "phrase " + lang + " " + text;
/** Says the whole phrase. When its voice can't be had, the browser's stands in. */
export const playPhrase = (phrase: Phrase, inTurn = false) =>
  play(phraseKey(phrase), async () => {
    const own = { say: () => browserSays(phrase.text, phrase.lang) };
    if (speaks(phrase.lang) !== "voice") return own;
    return spoken(phrase).then(
      (sound) => ({ sound }),
      (e) => {
        if (browserHasOne(phrase.lang)) return own;
        throw e;
      },
    );
  }, { inTurn });

export const questionKey = (id: string) => "question " + id;
/** Says the sentence of a question that asks to listen. `say`: its words, only where the browser's own voice has to say them. */
export const playQuestion = (chatId: string, { id, lang, say }: { id: string; lang: string; say?: string }, inTurn = false) =>
  play(questionKey(id), async () => (say ? { say: () => browserSays(say, lang) } : { sound: await heard(chatId, id) }), { inTurn });

/** Kept with the sound, so another voice is judged anew. */
const readings = new WeakMap<AudioBuffer, Promise<Reading | undefined>>();
/** Kept around a cut word, or its first and last sounds are lost. */
const MARGIN = 0.15;
/** One word of the phrase in its voice. Where the word can't be found in it, or
    the voice itself says it badly, the whole phrase. */
export const playWord = (phrase: Phrase, index: number, text: string, inTurn = true) =>
  play(wordKey(phrase, index), async () => {
    if (speaks(phrase.lang) !== "voice") return { say: () => browserSays(text, phrase.lang) };
    const sound = await spoken(phrase).catch((e) => {
      if (browserHasOne(phrase.lang)) return undefined;
      throw e;
    });
    if (!sound) return { say: () => browserSays(text, phrase.lang) };
    let reading = readings.get(sound);
    if (!reading) {
      reading = samplesOf(sound).then((samples) => judge(samples, phrase, learningOf(phrase.lang).accent)).catch(() => undefined);
      readings.set(sound, reading);
    }
    const word = (await reading)?.words[index];
    // By its sounds: the number of a word is lowered where Pronunciada doubts the whole phrase (isOther).
    if (!word || word.omitted || word.sounds.reduce((sum, s) => sum + s.prob, 0) < word.sounds.length / 2) return { sound };
    return { sound, from: Math.max(0, word.start - MARGIN), to: Math.min(sound.duration, word.end + MARGIN) };
  }, { inTurn });
export const wordKey = (phrase: Phrase, index: number) => phraseKey(phrase) + " " + index;

async function samplesOf(sound: AudioBuffer): Promise<Float32Array> {
  const offline = new OfflineAudioContext(1, Math.ceil(sound.duration * 16_000), 16_000);
  const node = offline.createBufferSource();
  node.buffer = sound;
  node.connect(offline.destination);
  node.start();
  return (await offline.startRendering()).getChannelData(0);
}

export const ownWordKey = (phrase: Phrase, index: number) => "own word " + phrase.text + " " + index;
/** One word of one's own recording. */
export const playOwnWord = (phrase: Phrase, index: number, take: Take, { start, end }: { start: number; end: number }, inTurn = true) =>
  playTake(ownWordKey(phrase, index), take, { from: Math.max(0, start - MARGIN), to: Math.min(take.seconds, end + MARGIN) }, inTurn);

/** One's own recording, or a part of it, as loud as the voice it's compared with. */
export function playTake(key: string, { samples }: Take, part: { from?: number; to?: number } = {}, inTurn = false) {
  return play(key, () => {
    const sound = new AudioBuffer({ length: samples.length, sampleRate: 16_000, numberOfChannels: 1 });
    sound.copyToChannel(new Float32Array(samples), 0);
    let peak = 0;
    for (const s of samples) peak = Math.max(peak, Math.abs(s));
    return { sound, ...part, gain: Math.min(12, 0.8 / Math.max(peak, 0.01)) };
  }, { inTurn });
}
