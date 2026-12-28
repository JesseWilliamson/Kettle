// Words in a sentence, for every language the app teaches: where one begins and
// ends, and which of somebody's words a sentence is made of. Both sides use it. The
// server checks with it whether they know the words of a sentence, and the page
// finds phrases that the teacher forgot to mark.

/** Written without spaces, so matched character by character. */
const UNSPACED = new Set(["zh", "ja", "th"]);
export const unspaced = (lang: string) => UNSPACED.has(lang);
/** Words here never change, so one that only looks alike is another word. */
const FIXED = new Set(["vi", "zh", "th"]);
/** Here words take endings and nothing else that likeness could tell from another word. */
const ENDINGS = new Set(["ko", "id", "ms"]);
/** Little words that are written onto the next one: ال + قهوة. */
const JOINED: Record<string, RegExp> = { ar: /^(?:وال|بال|كال|فال|لل|ال|[وفبلك])/u, he: /^[והבלכמש]{1,2}/u };
/** Vowels that Arabic and Hebrew may write or leave out. */
const POINTS = /[\u0591-\u05c7\u0640\u064b-\u0652\u0670]/g;
/** A noun is often taught with its article, and an English verb with "to". */
const ARTICLES: Record<string, RegExp> = {
  ca: /^(?:el|la|els|les|un|una)\s+|^l['’]/iu,
  da: /^(?:en|et|at)\s+/iu,
  de: /^(?:der|die|das|ein|eine)\s+/iu,
  el: /^(?:ο|η|το|οι|τα|ένας|μία|μια|ένα)\s+/iu,
  en: /^(?:a|an|the|to)\s+/iu,
  es: /^(?:el|la|los|las|un|una|unos|unas)\s+/iu,
  fr: /^(?:le|la|les|un|une|des|du)\s+|^l['’]/iu,
  hu: /^(?:a|az)\s+/iu,
  it: /^(?:il|lo|la|i|gli|le|un|uno|una)\s+|^(?:l|un)['’]/iu,
  nb: /^(?:en|ei|et|å)\s+/iu,
  nl: /^(?:de|het|een)\s+/iu,
  pt: /^(?:o|a|os|as|um|uma)\s+/iu,
  ro: /^(?:un|o)\s+/iu,
  sv: /^(?:en|ett|att)\s+/iu,
};
export const withoutArticle = (lang: string, text: string) => text.replace(ARTICLES[lang] ?? /^$/, "") || text;
/** A word of a list as it is said: "năm (year)" and "stehe … auf" have more in them. */
export const spokenOf = (word: string) => word.replace(/\s*\([^)]*\)/g, "").replace(/\s*(?:…|\.\.\.)\s*/g, " ").trim();

const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;
/** A Vietnamese syllable with its tone apart, because the tone may stand on either
    of two vowels: hòa, hoà. And lý is written lí as well. */
function syllable(word: string): string {
  const open = word.normalize("NFD");
  const letters = open.replace(TONES, "").normalize("NFC").replace(/^([hklmstv])y$/u, "$1i").replace(/^qui$/u, "quy");
  return letters + (open.match(TONES) ?? []).join("");
}
/** Two ways to say thank you, both in common use: cám ơn, cảm ơn. As `syllable` leaves them. */
const [CAM, ON, THANKS] = ["cam\u0301", "ơn", "cam\u0309"];
const THANKED = new RegExp(`(?<![\\p{L}\\p{M}])${CAM}(?=\\s+${ON}(?![\\p{L}\\p{M}]))`, "gu");
/** The same for every way of writing the same word. Only for comparing. */
export function fold(lang: string, text: string): string {
  const low = text.normalize("NFC").toLocaleLowerCase(lang).replace(/[’‘ʼ`´]/g, "'");
  if (lang === "vi") return low.replace(/[\p{L}\p{M}]+/gu, syllable).replace(THANKED, THANKS);
  return lang === "ar" || lang === "he" ? low.replace(POINTS, "") : low;
}

/** Making one takes longer than using it. */
const made = new Map<string, Intl.Segmenter>();
function segments(lang: string, by: "word" | "grapheme", text: string) {
  const name = by + lang;
  if (!made.has(name)) made.set(name, new Intl.Segmenter(lang, { granularity: by }));
  return made.get(name)!.segment(text);
}
const bareOf = (lang: string, text: string) => fold(lang, withoutArticle(lang, text.trim())).replace(/[^\p{L}\p{M}\p{N}' -]+/gu, "").trim();
/** Whether a text is an entry of a list, whatever article and punctuation they have. */
export const isEntry = (lang: string, text: string, entry: string): boolean => bareOf(lang, text) === bareOf(lang, spokenOf(entry));

export type Token = {
  text: string;
  /** For comparing. */
  norm: string;
  at: number;
  end: number;
  /** A number, a name or an elided little word (l’, j’), which nobody has to know. */
  free?: true;
};
/** Inside a sentence a capital means a name. Not in German, where every noun has one, and
    in Vietnamese it may be Đức, Germany: there the meaning tells (`namesIn` in word-check.ts). */
const isName = (lang: string, word: string) => lang !== "de" && lang !== "vi" && /^\p{Lu}/u.test(word) && word !== "I";

export function tokens(lang: string, text: string): Token[] {
  const out: Token[] = [];
  const add = (part: string, at: number, free: boolean) => out.push({ text: part, norm: fold(lang, part), at, end: at + part.length, ...(free && { free: true as const }) });
  if (unspaced(lang)) {
    for (const { segment, index } of segments(lang, "grapheme", text))
      if (/[\p{L}\p{M}\p{N}]/u.test(segment)) add(segment, index, /^[\p{N}\p{Script=Latin}]+$/u.test(segment));
    return out;
  }
  let begins = true;
  for (const { segment, index, isWordLike } of segments(lang, "word", text)) {
    if (!isWordLike) {
      if (/[.!?…:;"“”„«»¿¡\n]/.test(segment)) begins = true;
      continue;
    }
    const elided = /^(?:fr|it|ca)$/.test(lang) ? /^(?:\p{L}{1,2}|dell|nell|all|dall|sull|un|quest|quell)['’](?=\p{L})/iu.exec(segment)?.[0] : undefined;
    if (elided) add(elided.slice(0, -1), index, true);
    const at = index + (elided?.length ?? 0);
    const word = segment.slice(elided?.length ?? 0);
    add(word, at, /^\p{N}+(?:[.,:]\p{N}+)*$/u.test(word) || (!begins && !elided && isName(lang, word)));
    begins = false;
  }
  if (lang === "vi") out.forEach((t, i) => t.norm === CAM && out[i + 1]?.norm === ON && (t.norm = THANKS));
  return out;
}

/** Something known, with every way it is written. "stehe … auf" stands in two places. */
export type Item = { key: string; texts: string[] };
type Run = { key: string; words: string[] };
type Index = {
  /** By the first word. */
  runs: Map<string, Run[]>;
  split: { key: string; parts: string[][] }[];
  /** Of one word. */
  singles: { key: string; norm: string }[];
};
const inParts = (lang: string, text: string) => text.split(/\s*(?:…|\.\.\.)\s*/).map((part) => tokens(lang, part).map((t) => t.norm)).filter((part) => part.length);
/** Splitting up a long list takes far longer than finding something in it. */
const indexes = new WeakMap<Item[], Index>();
function indexOf(lang: string, items: Item[]): Index {
  const had = indexes.get(items);
  if (had) return had;
  const index: Index = { runs: new Map(), split: [], singles: [] };
  for (const { key, texts } of items)
    for (const text of texts) {
      const parts = inParts(lang, text);
      const [words] = parts;
      if (!words) continue;
      if (parts.length > 1) index.split.push({ key, parts });
      else {
        const same = index.runs.get(words[0]);
        if (same) same.push({ key, words });
        else index.runs.set(words[0], [{ key, words }]);
        if (words.length === 1) index.singles.push({ key, norm: words[0] });
      }
    }
  indexes.set(items, index);
  return index;
}

/** Where words stand in a sentence, each part of them as [from, to) in its tokens. */
function placesOf(all: Token[], parts: string[][], free: (i: number) => boolean = () => true): [number, number][] | undefined {
  const places: [number, number][] = [];
  let from = 0;
  for (const words of parts) {
    let at = from;
    while (at + words.length <= all.length && !words.every((word, k) => all[at + k].norm === word && free(at + k))) at++;
    if (at + words.length > all.length) return;
    places.push([at, at + words.length]);
    from = at + words.length;
  }
  return places.length ? places : undefined;
}
export const placesIn = (lang: string, sentence: string, text: string) => placesOf(tokens(lang, sentence), inParts(lang, text));

/** A form that shares its beginning with a word they know is most likely one of it. */
function alike(lang: string, a: string, b: string): boolean {
  if (FIXED.has(lang)) return false;
  let same = 0;
  while (same < a.length && a[same] === b[same]) same++;
  // The whole word with a particle or an ending: 커피 + 를.
  if (same === b.length && b.length >= (lang === "ko" ? 1 : 2) && a.length - b.length <= 3) return true;
  if (ENDINGS.has(lang)) return false;
  const share = same / Math.max(a.length, b.length);
  return (same >= 4 && share >= 0.5) || (same >= 3 && share >= 0.6);
}

export type Found = {
  key: string;
  /** The tokens it covers, `to` not included. */
  from: number;
  to: number;
  /** Not when it is only like a word, or when two are written the same. */
  sure: boolean;
};
export type Cover = { found: Found[]; /** What nothing covers, as written, neighbours together. */ unknown: string[]; tokens: Token[] };
/** What a sentence is made of: `items`, and those of `more`, which aren't kept in mind for the next time. */
export function cover(lang: string, sentence: string, items: Item[], more: Item[] = []): Cover {
  const all = tokens(lang, sentence);
  const n = all.length;
  const lists = [indexOf(lang, items), ...(more.length ? [indexOf(lang, more)] : [])];
  const found: Found[] = [];
  const taken = new Array<boolean>(n).fill(false);
  for (const { split } of lists)
    for (const { key, parts } of split)
      for (const [from, to] of placesOf(all, parts, (i) => !taken[i]) ?? []) {
        taken.fill(true, from, to);
        found.push({ key, from, to, sure: true });
      }

  // The way through the sentence that leaves least unknown with the fewest words:
  // cà phê, and not cà and phê.
  type Way = { unknown: number; words: number; keys?: string[]; to: number };
  const best: Way[] = [];
  best[n] = { unknown: 0, words: 0, to: n };
  for (let i = n - 1; i >= 0; i--) {
    best[i] = { unknown: best[i + 1].unknown + (all[i].free || taken[i] ? 0 : 1), words: best[i + 1].words, to: i + 1 };
    if (taken[i]) continue;
    const here = new Map<number, Set<string>>();
    for (const { runs } of lists)
      for (const { key, words } of runs.get(all[i].norm) ?? [])
        if (i + words.length <= n && words.every((word, k) => all[i + k].norm === word && !taken[i + k])) here.set(words.length, (here.get(words.length) ?? new Set()).add(key));
    for (const [length, keys] of here) {
      const { unknown, words } = best[i + length];
      const way: Way = { unknown, words: words + 1, keys: [...keys], to: i + length };
      const now = best[i];
      // A free word that they know is that word: "Chị" isn't always a name.
      if (way.unknown < now.unknown || (way.unknown === now.unknown && (!now.keys || way.words < now.words))) best[i] = way;
    }
  }
  const missing: number[] = [];
  for (let i = 0; i < n; i = best[i].to) {
    const { keys, to } = best[i];
    if (keys) for (const key of keys) found.push({ key, from: i, to, sure: keys.length === 1 });
    else if (!all[i].free && !taken[i]) missing.push(i);
  }
  const singles = lists.flatMap((l) => l.singles);
  const bare = (norm: string) => (JOINED[lang] ? norm.replace(JOINED[lang], "") : norm);
  const unmet = missing.filter((i) => {
    const { norm } = all[i];
    const joined = bare(norm) !== norm && singles.find((s) => s.norm === bare(norm) || bare(s.norm) === bare(norm));
    const near = joined || singles.find((s) => alike(lang, norm, s.norm));
    if (near) found.push({ key: near.key, from: i, to: i + 1, sure: !!joined });
    return !near;
  });

  // Where a word can be several syllables with spaces between, neighbours are named together.
  const together = lang === "vi" || unspaced(lang);
  const unknown: string[] = [];
  let from = -1;
  unmet.forEach((i, k) => {
    if (from < 0) from = i;
    if (together && unmet[k + 1] === i + 1 && !sentence.slice(all[i].end, all[i + 1].at).trim()) return;
    unknown.push(sentence.slice(all[from].at, all[i].end));
    from = -1;
  });
  // Characters are named by the words they are likely to be.
  const named = unspaced(lang) ? unknown.flatMap((text) => [...segments(lang, "word", text)].map((s) => s.segment)) : unknown;
  return { found: found.sort((a, b) => a.from - b.from), unknown: named, tokens: all };
}
