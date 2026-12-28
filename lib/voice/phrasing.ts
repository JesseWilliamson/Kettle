// The words for sentences with maths. A model puts them better than the rules
// (lib/server/spoken-maths.ts), and is asked while earlier sentences are read.
// Nobody waits for it for long: then the rules' words are read.
import type { Sentence } from "./aloud";

/** How long silence may last because of it. */
export const WAIT_MS = 1_500;
/** Sentences that are put in words before they are due. */
export const AHEAD = 3;
const KEPT = 300;

export function createPhrasing(ask: (maths: string) => Promise<string | null>, changed: () => void) {
  /** By how it is written: its words, null where the rules' are used, or since
      when they are asked for. */
  const known = new Map<string, string | null | number>();
  return {
    /** These are read soon. */
    ahead(sentences: Sentence[]) {
      for (const { maths } of sentences) {
        if (!maths || known.has(maths)) continue;
        known.set(maths, Date.now());
        if (known.size > KEPT) known.delete(known.keys().next().value!);
        const settle = (words: string | null) => (known.set(maths, words), changed());
        ask(maths).then(settle, () => settle(null));
        setTimeout(() => typeof known.get(maths) === "number" && changed(), WAIT_MS + 1);
      }
    },
    /** What is read, or undefined while that is worth waiting for: for as long as
        it takes when something else is being read. */
    words({ said, maths }: Sentence, meanwhile = false): string | undefined {
      const found = maths ? known.get(maths) : null;
      if (typeof found === "string") return found;
      return typeof found === "number" && (meanwhile || Date.now() - found < WAIT_MS) ? undefined : said;
    },
  };
}
