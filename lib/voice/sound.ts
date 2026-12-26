// Plays sound that arrives in pieces, one after the other without a gap.

/** Such as a voice made elsewhere: 16 bits, one channel, 24 kHz. */
export const SOUND_RATE = 24_000;
export type Sound = {
  /** Lets it play later. Call it in a tap. */
  unlock(): void;
  /** Whether time passes in it. Browsers may hold it until a tap. */
  runs(): boolean;
  /** Where it is, in seconds. */
  now(): number;
  /** Plays a piece after the ones before. Gives when it ends. */
  play(samples: Int16Array): number;
  stop(): void;
};
/** Before the first piece, so that the second is there in time. */
const LEAD_S = 0.12;

export function openSound(): Sound {
  let audio: AudioContext | undefined;
  let end = 0;
  const playing = new Set<AudioBufferSourceNode>();
  const context = () => (audio ??= new AudioContext({ sampleRate: SOUND_RATE, latencyHint: "interactive" }));
  return {
    unlock: () => void context().resume().catch(() => {}),
    runs() {
      if (context().state !== "running") void context().resume().catch(() => {});
      return context().state === "running";
    },
    now: () => context().currentTime,
    play(samples) {
      const audio = context();
      const buffer = audio.createBuffer(1, Math.max(1, samples.length), SOUND_RATE);
      buffer.getChannelData(0).set(Float32Array.from(samples, (s) => s / 0x8000));
      const node = audio.createBufferSource();
      node.buffer = buffer;
      node.connect(audio.destination);
      const from = end > audio.currentTime ? end : audio.currentTime + LEAD_S;
      node.start(from);
      playing.add(node);
      node.onended = () => playing.delete(node);
      return (end = from + buffer.duration);
    },
    stop() {
      for (const node of playing) node.stop();
      playing.clear();
      end = 0;
    },
  };
}
