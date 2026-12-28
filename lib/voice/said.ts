// What was dictated into a text that isn't sent yet, piece by piece, with when each
// word was said. Only what is still in the text is told: nobody learns what
// somebody took out again before it was sent.
import type { Word } from "@/lib/schema/timeline";

/** With less of it left the text is theirs by hand, and not what they said. */
const LEFT = 0.5;
/** Of one piece, the last of them. */
const MOST_WORDS = 1_000;

/** Put right by hand, a word is the same with a capital letter or a comma. */
const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "") || word;

/** Where in `text` each word of `said` is, in order, for as many as can be, or -1. */
function places(said: readonly string[], text: readonly string[]): number[] {
  const wide = text.length + 1;
  /** How many can be found from the i-th word on in the text from the k-th on. */
  const most = new Uint16Array((said.length + 1) * wide);
  for (let i = said.length - 1; i >= 0; i--)
    for (let k = text.length - 1; k >= 0; k--) most[i * wide + k] = said[i] === text[k] ? most[(i + 1) * wide + k + 1] + 1 : Math.max(most[(i + 1) * wide + k], most[i * wide + k + 1]);
  let k = 0;
  return said.map((word, i) => {
    // Without this word there are as many: it is gone, or stands further on in the text.
    while (k < text.length && word !== text[k] && most[i * wide + k] === most[i * wide + k + 1]) k++;
    return word === text[k] ? k++ : -1;
  });
}

/** The words that are still in the text, as they are written there now. None when most are gone. */
export function stillIn(pieces: readonly (readonly Word[])[], text: string): Word[] | undefined {
  const written = text.split(/\s+/).filter(Boolean);
  const free = written.map(plain);
  const said = pieces.map((piece) => piece.slice(-MOST_WORDS));
  const left = said.flatMap((piece) =>
    places(piece.map((w) => plain(w.text)), free).flatMap((k, i) => {
      if (k < 0) return [];
      // It is taken: the next piece may have been put before this one.
      free[k] = "";
      return [{ text: written[k], at: piece[i].at }];
    }),
  );
  return left.length && left.length >= said.flat().length * LEFT ? left : undefined;
}
