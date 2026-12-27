// When each word was said. The speech service says so for what it has finished;
// for the rest, and for the browser's recognition, it follows from when the
// words came.
import type { Word } from "@/lib/schema/timeline";

/** Words come about so long after they were said, */
const LATE_MS = 600;
/** and take about so long. */
const WORD_MS = 280;
const split = (text: string) => text.split(/\s+/).filter(Boolean);

/** Follows the words of one stretch of speech that begins now. */
export function createTimes(begun = Date.now()) {
  const at: number[] = [];
  return {
    /** All words so far. */
    hear(text: string) {
      const fresh = split(text).length - at.length;
      const last = at.at(-1) ?? begun;
      const said = Date.now() - LATE_MS;
      for (let i = fresh - 1; i >= 0; i--) at.push(Math.max(last, said - i * WORD_MS));
    },
    /** The words with their times, the first of them as the service gave them. */
    of(text: string, exact: readonly Word[] = []): Word[] {
      const words = split(text);
      const step = Math.min(WORD_MS, (Date.now() - begun) / Math.max(1, words.length));
      let last = 0;
      return words.map((word, i) => {
        last = Math.max(last, Math.round(exact[i]?.at ?? at[i] ?? (at.length ? at.at(-1)! : begun + i * step)));
        return { text: word.slice(0, 200), at: last };
      });
    },
  };
}
