// Plays sound that arrives in pieces, one after the other without a gap, and
// between them sounds that are complete, such as a phrase in another voice.

/** Such as a voice made elsewhere: 16 bits, one channel, 24 kHz. */
export const SOUND_RATE = 24_000;
export type Sound = {
  /** Lets it play later. Call it in a tap. */
  unlock(): void;
  /** Whether time passes in it. Browsers may hold it until a tap. */
  runs(): boolean;
  /** Where it is, in seconds. */
  now(): number;
  /** Plays a piece after the ones before. Gives when it ends. `ready`: what comes
      after it is there too, so nothing has to be waited for. */
  play(samples: Int16Array, ready?: boolean): number;
  /** Plays a sound that is complete after what plays now, about as loud as the
      pieces were, and a short pause. Gives when that ends. */
  whole(sound: AudioBuffer): number;
  stop(): void;
};
/** Before the first piece, so that the second is there in time. */
const LEAD_S = 0.12;
/** Before a sound that is all there. */
const SOON_S = 0.02;
/** After one, as between two words that one wants to be noticed. Its own silence
    is cut off: it can be anything from nothing to half a second. */
const PAUSE_S = 0.2;
/** A cut in the middle of a sound would click. */
const FADE_S = 0.008;

const FRAME_S = 0.02;
/** Quieter than this isn't a voice (mean power, so −45 dB). */
const SILENT = 3e-5;
function powers(samples: Float32Array, rate: number): number[] {
  const size = Math.round(rate * FRAME_S);
  return Array.from({ length: Math.ceil(samples.length / size) }, (_, i) => {
    const frame = samples.subarray(i * size, (i + 1) * size);
    return frame.reduce((sum, s) => sum + s * s, 0) / frame.length;
  });
}
/** Where in a sound somebody speaks, in seconds, and how loud that is (mean power). */
export function voiceIn(samples: Float32Array, rate: number): { from: number; to: number; power: number } {
  const all = powers(samples, rate);
  const most = Math.max(...all);
  const seconds = samples.length / rate;
  if (!(most > 0)) return { from: 0, to: seconds, power: 0 };
  // Soft sounds at its ends, such as an [h] or an [s], belong to it: 40 dB below.
  const soft = (power: number) => power > most / 1e4;
  const voiced = all.filter((power) => power > most / 300);
  return {
    from: Math.max(0, all.findIndex(soft) * FRAME_S - 0.03),
    to: Math.min(seconds, (all.findLastIndex(soft) + 1) * FRAME_S + 0.06),
    power: voiced.reduce((sum, power) => sum + power, 0) / voiced.length,
  };
}

export function openSound(): Sound {
  let audio: AudioContext | undefined;
  let end = 0;
  /** How loud the voice is that comes in pieces, over about its last second (mean power). */
  let usual = 0;
  const playing = new Set<AudioBufferSourceNode>();
  const context = () => (audio ??= new AudioContext({ sampleRate: SOUND_RATE, latencyHint: "interactive" }));
  function start(buffer: AudioBuffer, to: AudioNode) {
    const node = context().createBufferSource();
    node.buffer = buffer;
    node.connect(to);
    playing.add(node);
    node.onended = () => playing.delete(node);
    return node;
  }
  return {
    unlock: () => void context().resume().catch(() => {}),
    runs() {
      if (context().state !== "running") void context().resume().catch(() => {});
      return context().state === "running";
    },
    now: () => context().currentTime,
    play(samples, ready) {
      const audio = context();
      const buffer = audio.createBuffer(1, Math.max(1, samples.length), SOUND_RATE);
      const sound = Float32Array.from(samples, (s) => s / 0x8000);
      buffer.getChannelData(0).set(sound);
      for (const power of powers(sound, SOUND_RATE)) if (power > SILENT) usual += (power - usual) * (usual ? 0.02 : 1);
      const from = end > audio.currentTime ? end : audio.currentTime + (ready ? SOON_S : LEAD_S);
      start(buffer, audio.destination).start(from);
      return (end = from + buffer.duration);
    },
    whole(sound) {
      const audio = context();
      const samples = sound.getChannelData(0);
      const { from, to, power } = voiceIn(samples, sound.sampleRate);
      const peak = samples.reduce((most, s) => Math.max(most, Math.abs(s)), 0);
      // A voice that is much louder than the one before would also be taken for
      // somebody who talks over it (hearing.ts).
      const gain = usual && power ? Math.min(Math.max(Math.sqrt(usual / power), 0.25), 4, 0.98 / peak) : 1;
      const at = Math.max(end, audio.currentTime + SOON_S);
      const over = at + to - from;
      const volume = audio.createGain();
      volume.gain.setValueAtTime(0, at);
      volume.gain.linearRampToValueAtTime(gain, at + FADE_S);
      volume.gain.setValueAtTime(gain, Math.max(at + FADE_S, over - FADE_S));
      volume.gain.linearRampToValueAtTime(0, over);
      volume.connect(audio.destination);
      start(sound, volume).start(at, from, to - from);
      return (end = over + PAUSE_S);
    },
    stop() {
      for (const node of playing) node.stop();
      playing.clear();
      end = 0;
    },
  };
}
