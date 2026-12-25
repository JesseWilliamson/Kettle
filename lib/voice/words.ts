// Joining and cutting recognised words.

const split = (text: string) => text.split(/\s+/).filter(Boolean);
export const wordsOf = split;

/** Adds words to the end of a text, with one space between. */
export function join(text: string, phrase: string) {
  const add = split(phrase).join(" ");
  if (!add) return text;
  return text && !/\s$/.test(text) ? text + " " + add : text + add;
}

/** The end of a text, from a whole word, at most `max` characters long. */
export function latest(text: string, max: number) {
  if (text.length <= max) return text;
  const tail = text.slice(-max);
  return /^\s/.test(tail) || /\s$/.test(text.slice(0, -max)) ? tail.trimStart() : tail.replace(/^\S*\s*/, "");
}

const plain = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** 0 the same word, ½ one that was probably corrected into the other, else 1. */
function difference(a: string, b: string) {
  if (a === b) return 0;
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  return same && same * 2 >= Math.min(a.length, b.length) ? 0.5 : 1;
}

/**
 * How many words at the start of `now` say what `then` said. The recogniser
 * revises a phrase while it is being spoken, so the words sent as "because root
 * fo" come back as "because route four and" — the first three of those are gone
 * already. It is the start of `now` with the smallest edit distance to `then`.
 */
export function alreadySaid(then: string[], now: string[]) {
  const a = then.map(plain);
  const b = now.map(plain);
  // A guess is revised, not replaced: with nothing in common this is another
  // phrase, and repeating a misheard word is better than losing what was said.
  if (a.length > 2 && b.length >= a.length && !b.slice(0, a.length + 1).some((word) => a.some((sent) => difference(sent, word) < 1))) return 0;
  let row = b.reduce((out, _, j) => [...out, j + 1], [0]);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + difference(a[i - 1], b[j - 1])));
    row = next;
  }
  let best = 0;
  // Between equals: one that ends on the last word sent, then the same length.
  const rank = (j: number) => [row[j], j && a.length && b[j - 1] === a.at(-1) ? 0 : 1, Math.abs(j - a.length)];
  for (let j = 1; j <= b.length; j++) {
    const [x, y] = [rank(j), rank(best)];
    const k = x.findIndex((value, at) => value !== y[at]);
    if (k >= 0 && x[k] < y[k]) best = j;
  }
  return best;
}
