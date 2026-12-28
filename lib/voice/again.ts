// The sound of the reply that was read last. Somebody who learns has things read more
// than once: then it begins at once, and isn't paid for again.

/** About ten minutes, or 30 MB. */
const MOST = 10 * 60 * 24_000;
type Sounds = Map<string, Int16Array[]>;
const size = (sounds: Sounds) => [...sounds.values()].flat().reduce((samples, piece) => samples + piece.length, 0);

export function createKept(most = MOST) {
  /** By the words of each sentence: from before, and from what is read now. */
  let last: Sounds = new Map();
  let now: Sounds = new Map();
  /** What is read now is what was read before. */
  let same = false;
  return {
    /** The sound of a sentence, once all of it is there. */
    put: (text: string, pieces: Int16Array[]) => void (size(now) < most && now.set(text, pieces)),
    has: (text: string) => last.has(text),
    get(text: string) {
      const pieces = last.get(text);
      if (pieces) same = true;
      return pieces;
    },
    /** That was all of it, or as much as they wanted to hear. */
    over() {
      if (!same && now.size) last = now;
      else if (size(last) + size(now) < most) for (const [text, pieces] of now) last.set(text, pieces);
      now = new Map();
      same = false;
    },
    /** Another voice was chosen. */
    clear: () => (last.clear(), now.clear()),
  };
}
export type Kept = ReturnType<typeof createKept>;
