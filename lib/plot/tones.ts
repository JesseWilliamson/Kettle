// The sound of a tone. It begins only when somebody presses play.

/** As loud as all of it together may get. */
const LOUDEST = 0.22;
/** A change is made in so many seconds, so that it doesn't click. */
const SOFT = 0.02;

export type Tone = { hz: number[]; gain: number[] };

export function openTone() {
  const context = new AudioContext();
  const out = context.createGain();
  out.gain.value = 0;
  out.connect(context.destination);
  const voices: { wave: OscillatorNode; level: GainNode }[] = [];
  let closed = false;
  return {
    set({ hz, gain }: Tone) {
      if (closed) return;
      const now = context.currentTime;
      while (voices.length < hz.length) {
        const [wave, level] = [context.createOscillator(), context.createGain()];
        level.gain.value = 0;
        wave.connect(level).connect(out);
        wave.start();
        voices.push({ wave, level });
      }
      voices.forEach(({ wave, level }, i) => {
        // What can't be heard is silent, and so is what has no value.
        const heard = hz[i] >= 20 && hz[i] <= 20_000;
        const strong = gain[i % gain.length];
        if (heard) wave.frequency.setTargetAtTime(hz[i], now, SOFT);
        level.gain.setTargetAtTime(heard && strong > 0 ? Math.min(1, strong) : 0, now, SOFT);
      });
      out.gain.setTargetAtTime(LOUDEST / Math.sqrt(Math.max(1, hz.length)), now, SOFT);
    },
    close() {
      if (closed) return;
      closed = true;
      out.gain.setTargetAtTime(0, context.currentTime, SOFT);
      setTimeout(() => void context.close(), 8 * SOFT * 1000);
    },
  };
}
