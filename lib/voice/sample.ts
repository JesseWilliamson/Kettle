// Plays a few seconds of a voice, one at a time. Through Web Audio, as the page
// may load no media from anywhere (proxy.ts).
import { create } from "zustand";
import { api } from "@/lib/api";
import { voice as pageVoice } from "@/lib/voice";

/** The voice that is heard, and how long its sample is (s) once it sounds. */
export const useSample = create<{ voice?: string; seconds?: number }>(() => ({}));

let audio: AudioContext | undefined;
let stopNow: (() => void) | undefined;
/** The last ones, ready to play: somebody who compares goes back and forth. */
const ready = new Map<string, Promise<AudioBuffer>>();
const MOST_READY = 12;

function sound(voice: string) {
  let buffer = ready.get(voice);
  if (!buffer) {
    const context = (audio ??= new AudioContext());
    buffer = api.voiceSample(voice).then((bytes) => context.decodeAudioData(bytes));
    buffer.catch(() => ready.delete(voice));
  }
  ready.delete(voice);
  ready.set(voice, buffer);
  if (ready.size > MOST_READY) ready.delete(ready.keys().next().value!);
  return buffer;
}

export const stopSample = () => stopNow?.();
/** Plays one instead of any other. Resolves when it sounds or was stopped before.
    Call it in a tap or a key press. `next`: the one likely to be wanted after it. */
export async function playSample(voice: string, next?: string): Promise<void> {
  stopSample();
  audio ??= new AudioContext();
  void audio.resume().catch(() => {});
  let node: AudioBufferSourceNode | undefined;
  const stop = () => {
    if (stopNow !== stop) return;
    stopNow = undefined;
    node?.stop();
    useSample.setState({ voice: undefined, seconds: undefined });
    giveBack();
  };
  const giveBack = pageVoice.lend("player", stop);
  stopNow = stop;
  useSample.setState({ voice, seconds: undefined });
  try {
    const buffer = await sound(voice);
    if (stopNow !== stop) return;
    node = audio.createBufferSource();
    node.buffer = buffer;
    node.connect(audio.destination);
    node.onended = stop;
    node.start();
    useSample.setState({ seconds: buffer.duration });
    if (next) sound(next).catch(() => {});
  } catch (e) {
    if (stopNow !== stop) return;
    stop();
    throw e;
  }
}
