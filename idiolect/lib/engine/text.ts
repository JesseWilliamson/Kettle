// Comparing words as written. For Vietnamese a mark is part of the word: ba, bà
// and bá are three words, so a missing one is never waved through.
const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;

export const norm = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[’ʼ]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}\p{M}]+$/gu, "")
    .replace(/\s+/g, " ");
/** Without any marks: "đường" is "duong". */
export const bare = (text: string) => norm(text).replace(/đ/g, "d").normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
/** The same for every accepted spelling: hoà and hòa put one tone on two letters. */
export const keyOf = (lang: string, text: string) =>
  lang !== "vi"
    ? norm(text)
    : norm(text)
        .split(" ")
        .map((syllable) => {
          const parts = syllable.normalize("NFD");
          return parts.replace(TONES, "").normalize("NFC") + (parts.match(TONES)?.[0] ?? "");
        })
        .join(" ");
export const wordId = (lang: string, text: string) => lang + ":" + keyOf(lang, text);

/** How many letters differ, up to 2. */
function apart(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return Math.min(2, row[b.length]);
}
/** marks: every letter is right and a mark isn't. close: one letter off in a longer word. */
export type Match = "right" | "marks" | "close" | "wrong";
export function match(lang: string, typed: string, wanted: string): Match {
  if (keyOf(lang, typed) === keyOf(lang, wanted)) return "right";
  const [a, b] = [bare(typed), bare(wanted)];
  if (!a) return "wrong";
  if (a === b) return "marks";
  return b.length >= 5 && apart(a, b) === 1 ? "close" : "wrong";
}

/** The senses of a meaning: "to eat; to have (a meal)" is "eat" and "have". */
const senses = (meaning: string) =>
  meaning
    .toLowerCase()
    .replace(/\([^)]*\)/g, "")
    .split(/[;,/]/)
    .map((s) => s.trim().replace(/^(to|a|an|the) /, ""))
    .filter(Boolean);
export const sameMeaning = (a: string, b: string) => senses(a).some((s) => senses(b).includes(s));

/** What the keyboard may not have. The tones go onto the last vowel typed. */
export const LETTERS: Record<string, { letters: string[]; tones?: [mark: string, name: string][] }> = {
  vi: { letters: ["ă", "â", "đ", "ê", "ô", "ơ", "ư"], tones: [["\u0300", "à"], ["\u0301", "á"], ["\u0309", "ả"], ["\u0303", "ã"], ["\u0323", "ạ"]] },
  es: { letters: ["á", "é", "í", "ó", "ú", "ñ", "ü"] },
  fr: { letters: ["à", "â", "ç", "è", "é", "ê", "î", "ô", "œ", "ù"] },
  de: { letters: ["ä", "ö", "ü", "ß"] },
  pt: { letters: ["á", "â", "ã", "ç", "é", "ê", "í", "ó", "ô", "õ", "ú"] },
};
/** Puts a tone on the last syllable typed, in place of the one it has. */
export function toned(text: string, mark: string): string {
  const at = text.search(/\S+$/);
  if (at < 0) return text;
  const plain = text.slice(at).normalize("NFD").replace(TONES, "").normalize("NFC");
  const vowels = [...plain.matchAll(/[aăâeêioôơuưy]/gi)].filter((m) => !(m.index === 1 && /^(qu|gi)/i.test(plain) && plain.length > 2));
  if (!vowels.length) return text;
  // The letter with a mark of its own takes it, then the one before a last consonant, then the first of two.
  const own = vowels.filter((m) => /[ăâêôơư]/i.test(m[0])).at(-1);
  const closed = !/[aăâeêioôơuưy]$/i.test(plain);
  const place = own ?? (closed || vowels.length === 1 ? vowels.at(-1)! : vowels.at(-2)!);
  const done = plain.slice(0, place.index) + (place[0] + mark).normalize("NFC") + plain.slice(place.index + 1);
  return text.slice(0, at) + done;
}
