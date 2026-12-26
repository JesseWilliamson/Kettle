// Sound as speech services take it: 16 kHz, one channel.

export const RATE = 16_000;

/** Turns a stream of samples at one rate into 16 kHz, averaging what falls
    into each new sample. */
export function createResampler(from: number) {
  const step = from / RATE;
  let left = new Float32Array(0);
  /** Where the next sample starts in `left`. */
  let at = 0;
  return (input: Float32Array): Float32Array => {
    if (from === RATE) return input;
    const all = new Float32Array(left.length + input.length);
    all.set(left);
    all.set(input, left.length);
    const count = Math.max(0, Math.floor((all.length - (step < 1 ? 1 : 0) - at) / step));
    const out = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const start = at + i * step;
      if (step < 1) {
        const k = Math.floor(start);
        out[i] = all[k] + (all[k + 1] - all[k]) * (start - k);
        continue;
      }
      const end = Math.max(Math.floor(start) + 1, Math.floor(start + step));
      let sum = 0;
      for (let k = Math.floor(start); k < end; k++) sum += all[k];
      out[i] = sum / (end - Math.floor(start));
    }
    const next = at + count * step;
    const whole = Math.min(all.length, Math.floor(next));
    left = all.slice(whole);
    at = next - whole;
    return out;
  };
}

export const loudness = (samples: Float32Array) => {
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / Math.max(1, samples.length));
};
export const decibels = (rms: number) => 20 * Math.log10(Math.max(rms, 1e-6));

/** As 16-bit numbers, which services take. */
export const toPcm = (samples: Float32Array) => Int16Array.from(samples, (s) => Math.max(-1, Math.min(1, s)) * 0x7fff);
