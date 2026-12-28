// The microphone: its sound in small pieces, and how loud it is. The sound
// goes where the caller sends it and is never stored.
import { createResampler, decibels, loudness } from "./pcm";
import { VoiceTrouble } from "./types";

export type Mic = {
  /** 0 to 1, for the pictures. */
  level(): number;
  /** Closed for a while, without giving it up. */
  mute(on: boolean): void;
  close(): void;
};
export type MicOptions = {
  /** Takes the page's own sound out, for talking while it reads aloud. */
  calls: boolean;
  /** Each piece, at 16 kHz, and its loudness in decibels. */
  heard?: (samples: Float32Array, db: number) => void;
  /** Each piece as the microphone gave it, at `rate`. */
  raw?: (samples: Float32Array, db: number, rate: number) => void;
  /** Something else took it. */
  ended: () => void;
};

export const canOpenMic = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== "undefined";
/**
 * Whether the page may hold the microphone while the browser's own recognition
 * does. On phones and in Safari only one of the two gets sound.
 */
export function canShareMic() {
  if (!canOpenMic()) return false;
  const ua = navigator.userAgent;
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return false;
  return /Chrom(e|ium)\//.test(ua) || !/AppleWebKit/.test(ua);
}

const PIECE_S = 0.05;
const worklet = `registerProcessor("learnbetter-mic", class extends AudioWorkletProcessor {
  constructor() { super(); this.piece = new Float32Array(Math.round(sampleRate * ${PIECE_S})); this.at = 0; }
  process([input]) {
    const samples = input[0];
    if (samples) for (let i = 0; i < samples.length; i++) {
      this.piece[this.at++] = samples[i];
      if (this.at === this.piece.length) { this.port.postMessage(this.piece); this.at = 0; }
    }
    return true;
  }
});`;

/** Calls `take` with the sound, off the main thread where the browser allows it. */
async function tap(audio: AudioContext, source: AudioNode, take: (samples: Float32Array) => void) {
  // Nodes that lead nowhere aren't run, so it ends in silence.
  const silence = audio.createGain();
  silence.gain.value = 0;
  silence.connect(audio.destination);
  try {
    const url = URL.createObjectURL(new Blob([worklet], { type: "text/javascript" }));
    try {
      await audio.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
    const node = new AudioWorkletNode(audio, "learnbetter-mic", { numberOfOutputs: 1 });
    node.port.onmessage = (e) => take(e.data);
    source.connect(node).connect(silence);
  } catch {
    // Older browsers, or a policy that refuses the worklet.
    const node = audio.createScriptProcessor(2048, 1, 1);
    node.onaudioprocess = (e) => take(e.inputBuffer.getChannelData(0).slice());
    source.connect(node).connect(silence);
  }
}

/** Opens the microphone. Call it in the tap: phones start no sound otherwise. */
export async function openMic({ calls, heard, raw: given, ended }: MicOptions): Promise<Mic> {
  if (!canOpenMic()) throw new VoiceTrouble("device");
  // At 16 kHz the browser converts better than we do; Firefox can't here.
  let audio = new AudioContext({ sampleRate: 16_000 });
  void audio.resume().catch(() => {});
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: calls, noiseSuppression: calls, autoGainControl: calls, channelCount: 1 },
    });
  } catch (e: any) {
    void audio.close().catch(() => {});
    throw new VoiceTrouble(e?.name === "NotAllowedError" || e?.name === "SecurityError" ? "blocked" : e?.name === "NotReadableError" ? "busy" : "device");
  }
  const track = stream.getAudioTracks()[0];
  let closed = false;
  const close = () => {
    closed = true;
    stream.getTracks().forEach((t) => t.stop());
    if (audio.state !== "closed") void audio.close().catch(() => {});
  };
  let source: MediaStreamAudioSourceNode;
  try {
    source = audio.createMediaStreamSource(stream);
  } catch {
    void audio.close().catch(() => {});
    audio = new AudioContext();
    void audio.resume().catch(() => {});
    source = audio.createMediaStreamSource(stream);
  }
  track?.addEventListener("ended", () => {
    if (closed) return;
    close();
    ended();
  });
  // The room's own noise falls fast and rises slowly; the voice's loudest rises
  // at once and falls slowly. The level is where sound sits between, so quiet
  // and loud microphones look alike.
  let floor = -52;
  let top = -22;
  let level = 0;
  const resample = createResampler(audio.sampleRate);
  await tap(audio, source, (raw) => {
    if (closed) return;
    const now = decibels(loudness(raw));
    floor = Math.max(-62, floor + (now - floor) * (now < floor ? 0.1 : 0.002));
    top = Math.max(now, top - 0.02, floor + 18);
    const rest = Math.max(floor + 6, top - 30);
    level = Math.min(1, Math.max(0, (now - rest) / (top - rest))) ** 1.6;
    heard?.(resample(raw), now);
    given?.(raw, now, audio.sampleRate);
  });
  return {
    level: () => (closed || !track?.enabled ? 0 : level),
    mute: (on) => track && (track.enabled = !on),
    close,
  };
}
