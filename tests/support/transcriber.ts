// A stand-in for a streaming speech service, such as one we may add: a pass from
// our server, then a connection that takes 16 kHz sound and sends words while
// they are said and an event when the person has finished. It hears a word in
// every 200 ms of sound, and is strict about what it is sent and when.
import { loudness, RATE } from "../../lib/voice/pcm";
import { type Transcriber, VoiceTrouble } from "../../lib/voice/types";

export function streamingService(sentences: string[], { turnAfter = 900, connects = 300, silent = false } = {}) {
  const state = {
    broken: [] as string[],
    /** Seconds of sound for each stretch of speech. */
    seconds: [] as number[],
    /** The next end fails, as many times as this. */
    failures: 0,
    open: 0,
  };
  const transcriber: Transcriber = {
    ownMic: false,
    turns: true,
    start({ words, turn, trouble: _ }) {
      const waiting: Float32Array[] = [];
      const index = state.seconds.push(0) - 1;
      const all = (sentences.shift() ?? "").split(" ");
      let connected = false;
      let over = false;
      let loud = 0;
      let quiet = 0;
      let turned = false;
      state.open++;
      const heard = () => all.slice(0, Math.floor(loud / 200)).join(" ");
      function take(samples: Float32Array) {
        const ms = (samples.length / RATE) * 1000;
        state.seconds[index] += ms / 1000;
        const before = heard();
        if (loudness(samples) > 0.01) [loud, quiet] = [loud + ms, 0];
        else quiet += ms;
        if (heard() !== before) words?.(heard());
        if (silent || turned || !heard() || quiet < turnAfter) return;
        turned = true;
        turn?.();
      }
      setTimeout(() => {
        connected = true;
        waiting.splice(0).forEach(take);
      }, connects);
      return {
        hear(samples) {
          if (over) state.broken.push("sound after the end");
          if (samples.length !== RATE / 20) state.broken.push("not 50 ms at 16 kHz");
          if (connected) take(samples);
          else waiting.push(samples);
        },
        async finish() {
          if (!over) state.open--;
          over = true;
          await new Promise((resolve) => setTimeout(resolve, connected ? 100 : connects));
          if (state.failures && state.failures--) throw new VoiceTrouble("service");
          return all.slice(0, Math.ceil(loud / 200)).join(" ");
        },
        cancel() {
          if (!over) state.open--;
          over = true;
        },
      };
    },
  };
  return { transcriber, state };
}
