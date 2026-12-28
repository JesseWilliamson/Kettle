// The letters, marks and tones that an English keyboard lacks: the keys a language
// gets under a field, and what they do to what is being written there.
//
// The keyboard does the same: a number right after a letter puts the mark of that
// number on it. Vietnamese has the numbers its own typists use (VNI: 1 to 5 are the
// tones, 6 to 9 the marks). Elsewhere it is the first, second … form of the letter:
// n1 is ñ. The same number once more takes it back and stays, so that "a1" can be
// written too.

/** Replaces `from` to `to` of a text, and leaves the cursor at `at`. */
export type Change = { from: number; to: number; text: string; at: number };
export type Key = {
  /** The number that does the same after a letter. */
  digit?: string;
} & (
  | { put: string; /** The letter that the number comes after. */ after?: string }
  | { tone: string; name: string; sounds: string }
);

const KEYS: Record<string, string> = {
  ca: "à ç é è í ï ó ò ú ü ·",
  cs: "á č ď é ě í ň ó ř š ť ú ů ý ž",
  da: "æ ø å",
  de: "ä ö ü ß",
  es: "á é í ó ú ü ñ ¿ ¡",
  fi: "ä ö",
  fil: "ñ",
  fr: "é è ê ë à â ç î ï ô ù û œ æ",
  hr: "č ć đ š ž",
  hu: "á é í ó ö ő ú ü ű",
  it: "à è é ì ò ù",
  nb: "æ ø å",
  nl: "é ë ï ó ö ü",
  pl: "ą ć ę ł ń ó ś ź ż",
  pt: "á â ã à ç é ê í ó ô õ ú",
  ro: "ă â î ș ț",
  sk: "á ä č ď é í ĺ ľ ň ó ô ŕ š ť ú ý ž",
  sv: "å ä ö",
  tr: "ç ğ ı ö ş ü",
};
const BASES: Record<string, string> = { đ: "d", ł: "l", ß: "s", ø: "o", æ: "a", œ: "o", ı: "i", "¿": "?", "¡": "!" };
const baseOf = (letter: string) => BASES[letter] ?? letter.normalize("NFD")[0];

const [ACUTE, GRAVE, HOOK, TILDE, DOT] = ["\u0301", "\u0300", "\u0309", "\u0303", "\u0323"];
const VIETNAMESE: Key[] = [
  ...[["ă", "8", "a"], ["â", "6", "a"], ["đ", "9", "d"], ["ê", "6", "e"], ["ô", "6", "o"], ["ơ", "7", "o"], ["ư", "7", "u"]].map(([put, digit, after]) => ({ put, digit, after })),
  { tone: ACUTE, name: "sắc", sounds: "rising", digit: "1" },
  { tone: GRAVE, name: "huyền", sounds: "falling", digit: "2" },
  { tone: HOOK, name: "hỏi", sounds: "dipping", digit: "3" },
  { tone: TILDE, name: "ngã", sounds: "broken, rising", digit: "4" },
  { tone: DOT, name: "nặng", sounds: "short and low", digit: "5" },
];

const made = new Map<string, Key[]>();
/** None for a language that needs none, and for other scripts. */
export function keysOf(lang: string): Key[] {
  if (lang === "vi") return VIETNAMESE;
  const had = made.get(lang);
  if (had) return had;
  const count = new Map<string, number>();
  const keys = (Object.hasOwn(KEYS, lang) ? KEYS[lang].split(" ") : []).map((put): Key => {
    const after = baseOf(put);
    // It stands between two letters and belongs to none.
    if (after === put) return { put };
    const digit = (count.get(after) ?? 0) + 1;
    count.set(after, digit);
    return { put, after, digit: String(digit) };
  });
  made.set(lang, keys);
  return keys;
}

/** The scripts that only a keyboard of their own can write. */
const SCRIPTS: Record<string, RegExp> = {
  ar: /\p{Script=Arabic}/u,
  bg: /\p{Script=Cyrillic}/u,
  el: /\p{Script=Greek}/u,
  he: /\p{Script=Hebrew}/u,
  hi: /\p{Script=Devanagari}/u,
  ja: /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u,
  ko: /\p{Script=Hangul}/u,
  ru: /\p{Script=Cyrillic}/u,
  th: /\p{Script=Thai}/u,
  uk: /\p{Script=Cyrillic}/u,
  zh: /\p{Script=Han}/u,
};
export const scriptOf = (lang: string): RegExp | undefined => (Object.hasOwn(SCRIPTS, lang) ? SCRIPTS[lang] : undefined);

// Vietnamese --------------------------------------------------------------------
const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;
const MARKS = /[\u0302\u0306\u031b]/g;
const V = "aăâeêioôơuưy";
/** Its last syllable: what it begins with, its vowels, and what closes it. qu and gi are consonants, unless there is no other vowel: gì. */
const SYLLABLE = new RegExp(`(gi(?=[${V}])|qu|[^${V}]*)([${V}]+)([^${V}]*)$`, "iu");
const without = (text: string, marks: RegExp) => text.normalize("NFD").replace(marks, "").normalize("NFC");
const put = (letters: string[], at: number, mark: string) => (letters[at] = (letters[at] + mark).normalize("NFC"));

/** Which of its vowels carries the tone. `had`: the one that has it already. */
function carrier(vowels: string, closed: boolean, had: number): number {
  const low = vowels.toLowerCase();
  // One with a mark of its own always does, and of ươ the second.
  const marked = Math.max(...[..."ăâêôơư"].map((v) => low.lastIndexOf(v)));
  if (marked >= 0) return marked;
  if (closed) return low.length - 1;
  if (low.length > 2) return 1;
  // hòa and hoà are both right. Theirs stays, and the older way is the usual one.
  return had === 1 && /^(?:oa|oe|uy)$/.test(low) ? 1 : 0;
}

type Word = { from: number; to: number; text: string };
/** The word at the cursor. `back`: or else the one before it. */
function wordAt(text: string, at: number, back: boolean): Word | undefined {
  let end = at;
  let left = /[\p{L}\p{M}]+$/u.exec(text.slice(0, end))?.[0];
  if (!left && back) {
    end = text.slice(0, at).trimEnd().length;
    left = /[\p{L}\p{M}]+$/u.exec(text.slice(0, end))?.[0];
  }
  if (!left) return;
  const right = /^[\p{L}\p{M}]*/u.exec(text.slice(end))![0];
  return { from: end - left.length, to: end + right.length, text: left + right };
}
/** The last syllable of the word at the cursor, taken apart. */
function syllableAt(text: string, at: number, back = false) {
  const word = wordAt(text, at, back);
  if (!word) return;
  const whole = word.text.normalize("NFC");
  const bare = without(whole, TONES);
  const found = SYLLABLE.exec(bare);
  if (!found) return;
  const [all, onset, vowels, close] = found;
  const before = whole.slice(0, found.index);
  const tone = whole.slice(found.index).normalize("NFD").match(TONES)?.at(-1);
  const had = [...whole.slice(found.index + onset.length)].findIndex((letter) => without(letter, TONES) !== letter);
  return {
    onset,
    vowels: [...vowels],
    tone,
    /** The word with this in the place of the syllable, and `more` typed at the cursor. */
    with(onset: string, vowels: string[], tone = "", more = ""): Change {
      const letters = [...vowels];
      if (tone) put(letters, carrier(vowels.join(""), !!close, had), tone);
      const now = before + onset + letters.join("") + close;
      // The cursor stays between the same letters.
      const cursor = at >= word.to ? now.length : text.slice(word.from, at).normalize("NFC").length;
      const next = now.slice(0, cursor) + more + now.slice(cursor);
      return { from: word.from, to: word.to, text: next, at: Math.max(at - word.to, 0) + word.from + cursor + more.length };
    },
    all,
  };
}

/** A letter that goes in at the cursor may move the tone that is there: hòa, but hoàn. */
function followed(text: string, at: number, letter: string): Change | undefined {
  const next = text.slice(0, at) + letter + text.slice(at);
  const it = syllableAt(next, at + letter.length);
  if (!it?.tone) return;
  const { from, to, ...moved } = it.with(it.onset, it.vowels, it.tone);
  return moved.text === next.slice(from, to).normalize("NFC") ? undefined : { ...moved, from, to: to - letter.length };
}
/** Puts a tone on the syllable at the cursor, or takes it off when it is there. */
function toned(text: string, at: number, tone: string, digit?: string): Change | undefined {
  const it = syllableAt(text, at, !digit);
  if (!it) return;
  const { onset, vowels } = it;
  return it.tone === tone ? it.with(onset, vowels, "", digit) : it.with(onset, vowels, tone);
}
const OF_DIGIT: Record<string, { letters: string; mark: string }> = { 6: { letters: "aeo", mark: "\u0302" }, 7: { letters: "uo", mark: "\u031b" }, 8: { letters: "a", mark: "\u0306" } };
/** Puts a mark on the letter of the syllable that can have it. */
function marked(text: string, at: number, digit: string): Change | undefined {
  if (digit === "9") {
    const word = wordAt(text, at, false);
    if (!word || !/^[dđ]/iu.test(word.text)) return;
    const [first, rest] = [word.text[0], word.text.slice(1)];
    const back = /đ/iu.test(first);
    const now = ({ d: "đ", D: "Đ", đ: "d", Đ: "D" } as Record<string, string>)[first] + rest;
    const cursor = at - word.from;
    return { from: word.from, to: word.to, text: back ? now.slice(0, cursor) + digit + now.slice(cursor) : now, at: at + (back ? 1 : 0) };
  }
  const it = syllableAt(text, at);
  const { letters, mark } = OF_DIGIT[digit] ?? {};
  if (!it || !letters) return;
  const bases = it.vowels.map((v) => without(v, MARKS));
  const vowels = [...it.vowels];
  const has = (i: number) => vowels[i].normalize("NFD").includes(mark);
  const set = (i: number, on: boolean) => (vowels[i] = on ? (bases[i] + mark).normalize("NFC") : bases[i]);
  const low = bases.join("").toLowerCase();
  const pair = digit === "7" ? low.indexOf("uo") : -1;
  if (pair >= 0) {
    // ươ far more often than uơ, which is what the same number makes of it next.
    const [u, o] = [has(pair), has(pair + 1)];
    if (!u && o) set(pair + 1, false);
    else (set(pair, !(u && o)), set(pair + 1, true));
    return it.with(it.onset, vowels, it.tone, !u && o ? digit : "");
  }
  // lưu has it on its first.
  const i = low === "uu" ? 0 : Math.max(...[...letters].map((l) => low.lastIndexOf(l)));
  if (i < 0) return;
  const had = has(i);
  set(i, !had);
  return it.with(it.onset, vowels, it.tone, had ? digit : "");
}

// What a key and a number do ----------------------------------------------------
/** What a key does, with `from` to `to` selected. */
export function press(key: Key, text: string, from: number, to = from): Change | undefined {
  if ("tone" in key) return toned(text, to, key.tone);
  const moved = from === to && VIETNAMESE.includes(key) && followed(text, from, key.put);
  return moved || { from, to, text: key.put, at: from + key.put.length };
}
/** What a number does right after a letter, and a letter after a tone, if anything but going in. */
export function typed(lang: string, text: string, at: number, digit: string): Change | undefined {
  if (lang === "vi" && /^\p{L}$/u.test(digit)) return followed(text, at, digit);
  if (!/^[1-9]$/.test(digit)) return;
  if (lang === "vi") {
    const tone = VIETNAMESE.find((key) => key.digit === digit && "tone" in key) as { tone: string } | undefined;
    return tone ? toned(text, at, tone.tone, digit) : marked(text, at, digit);
  }
  const before = /\p{L}\p{M}*$|[?!¿¡]$/u.exec(text.slice(0, at))?.[0];
  if (!before) return;
  const letter = before.normalize("NFC");
  const low = letter.toLowerCase();
  const base = baseOf(low);
  const key = keysOf(lang).find((k) => "put" in k && k.after === base && k.digit === digit) as { put: string } | undefined;
  if (!key) return;
  const again = key.put === low;
  const form = again ? base : key.put;
  const large = letter !== low && form.toUpperCase().length === form.length ? form.toUpperCase() : form;
  const now = large + (again ? digit : "");
  return { from: at - before.length, to: at, text: now, at: at - before.length + now.length };
}
export const changed = (text: string, { from, to, text: put }: Change) => text.slice(0, from) + put + text.slice(to);
