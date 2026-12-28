// A typed answer beside the right ones (TEACHER.md, "Teaching a language"): the
// same, only marks wrong, a slip in the letters, another order, or something else,
// which only the teacher can judge.
import type { Checked, CheckedPart } from "@/lib/schema/words";
import { fold, tokens, unspaced, type Token } from "@/lib/speech/text";

export type Compared = { how: Exclude<Checked["how"], "hand" | "shown">; right: string; parts: CheckedPart[] };
type Why = "same" | "tone" | "mark" | "letter" | "word";

/** Letters that Unicode doesn't take apart into a plain one and a mark. */
const PLAIN: Record<string, string> = { đ: "d", ł: "l", ø: "o", ß: "ss", æ: "ae", œ: "oe", ı: "i" };
/** A word as it is typed on a keyboard that has no marks. */
export const bare = (word: string) => word.normalize("NFD").replace(/\p{M}/gu, "").replace(/[đłøßæœı]/gu, (c) => PLAIN[c]);
/** Where a letter without its mark is still that letter. In Hindi and Thai the marks are the vowels. */
const MARKED = /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Hiragana}\p{Script=Katakana}]/u;
/** Below this many letters, one other letter makes another word: "de" and "da". */
const SHORT_WORD = 4;
/** One letter more, less or other, or two that changed places. */
function near(a: string, b: string, least: number): boolean {
  if (Math.abs(a.length - b.length) > 1 || Math.max(a.length, b.length) < least) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const [x, y] = [a.slice(i, a.length - j), b.slice(i, b.length - j)];
  return (x.length <= 1 && y.length <= 1) || (x.length === 2 && x[0] === y[1] && x[1] === y[0]);
}
/** Two words that aren't the same, as `fold` has them. In Vietnamese that ends with the tone. */
function between(lang: string, a: string, b: string, least = SHORT_WORD): Why {
  if (lang === "vi" && a.replace(/\p{M}+$/u, "") === b.replace(/\p{M}+$/u, "")) return "tone";
  if (MARKED.test(b) && bare(a) === bare(b)) return "mark";
  return near(a, b, least) ? "letter" : "word";
}
/** Whether a word was meant to be another one: only its marks or a letter are wrong. */
export const isMeant = (lang: string, theirs: Token, right: Token) => theirs.norm === right.norm || between(lang, theirs.norm, right.norm) !== "word";
/** So that words are put beside the ones they were meant to be. */
const COST = { same: 0, tone: 0.2, mark: 0.3, letter: 0.5, word: 1.1 };
const ALONE = 0.8;

function beside(lang: string, right: string, r: Token[], wrote: string, w: Token[], least?: number): Compared & { cost: number } {
  type Step = { cost: number; go?: "both" | "missing" | "extra"; why?: Why };
  const at: Step[][] = Array.from({ length: r.length + 1 }, () => []);
  for (let i = 0; i <= r.length; i++)
    for (let j = 0; j <= w.length; j++) {
      const ways: Step[] = [];
      if (i && j) {
        const why = w[j - 1].norm === r[i - 1].norm ? "same" : between(lang, w[j - 1].norm, r[i - 1].norm, least);
        ways.push({ cost: at[i - 1][j - 1].cost + COST[why], go: "both", why });
      }
      if (i) ways.push({ cost: at[i - 1][j].cost + ALONE, go: "missing" });
      if (j) ways.push({ cost: at[i][j - 1].cost + ALONE, go: "extra" });
      at[i][j] = ways.length ? ways.reduce((a, b) => (b.cost < a.cost ? b : a)) : { cost: 0 };
    }
  const parts: CheckedPart[] = [];
  for (let i = r.length, j = w.length; i || j; ) {
    const { go, why } = at[i][j];
    if (go === "both") {
      const [text, should] = [w[--j].text, r[--i].text];
      parts.unshift(!why || why === "same" ? { text } : { text, for: should, why });
    } else if (go === "missing") parts.unshift({ text: "", for: r[--i].text, why: "missing" });
    else parts.unshift({ text: w[--j].text, why: "extra" });
  }
  const { cost } = at[r.length][w.length];
  const joined = (list: Token[]) => list.map((t) => t.text.normalize("NFC").toLowerCase()).join("");
  if (r.length !== w.length && w.length && joined(r) === joined(w)) return { how: "letters", right, parts: [{ text: wrote.trim(), for: right, why: "space" }], cost: COST.letter };
  const wrong = parts.flatMap((p) => p.why ?? []);
  const sorted = (list: Token[]) => list.map((t) => t.norm).sort().join(" ");
  const how = !wrong.length
    ? "right"
    : wrong.every((why) => why === "tone" || why === "mark")
      ? "marks"
      : wrong.every((why) => why === "tone" || why === "mark" || why === "letter")
        ? "letters"
        : sorted(r) === sorted(w)
          ? "order"
          : "other";
  return { how, right, parts, cost };
}
/** The nearest of the right answers decides. `isGap`: the sentence tells which word
    they meant, so a short one can have a slip too. Not in Vietnamese, whose words are all short. */
export function compare(lang: string, right: string[], wrote: string, { isGap = false } = {}): Compared {
  const w = tokens(lang, wrote);
  const all = right.map((text) => beside(lang, text, tokens(lang, text), wrote, w, isGap && lang !== "vi" ? 2 : undefined));
  const { cost: _, ...best } = all.reduce((a, b) => (b.cost < a.cost ? b : a));
  return best;
}

/** "I do not" is as right as "I don’t" or "I dont", and thanks as thank you. */
const SHORT: [RegExp, string][] = [
  // Many leave the apostrophe out.
  [/\b(do|does|did|is|are|was|were|has|have|had|ca|wo|could|would|should)nt\b/g, "$1n't"],
  [/\bi(m|ve|ll|d)\b/g, "i'$1"],
  [/\b(you|we|they)(re|ve|ll|d)\b/g, "$1'$2"],
  [/\b(he|she|it)(ll|d)\b/g, "$1'$2"],
  [/\b(it|he|she|that|there|here|what|who|where|how|name|let)s\b/g, "$1's"],
  [/\bcan(?:'t|not)\b/g, "can not"],
  [/\bwon't\b/g, "will not"],
  [/n't\b/g, " not"],
  [/'m\b/g, " am"],
  [/'re\b/g, " are"],
  [/'ll\b/g, " will"],
  [/'ve\b/g, " have"],
  [/\blet's\b/g, "let us"],
  [/\bthanks\b/g, "thank you"],
  [/\bhi\b/g, "hello"],
];
/** He’s is he is or he has, but not in "my mother’s". I’d is I would or I had. */
const ENDINGS = [" is", " has", "s"].flatMap((s) => [" would", " had"].map((d) => [s, d]));
/** Every way to read a text, without its spaces, which are only spelling too. */
function readings(text: string): string[] {
  const full = SHORT.reduce((t, [short, full]) => t.replace(short, full), fold("en", text));
  return ENDINGS.map(([s, d]) => tokens("en", full.replace(/'s\b/g, s).replace(/'d\b/g, d).replace(/'/g, "")).map((t) => t.norm).join(""));
}
const withoutMarks = (text: string) => text.replace(/\p{Script=Latin}+/gu, bare);
/** Without what brackets say about it: "Are you well? (politely, to a parent)". */
function withoutNotes(text: string): string {
  const rest = text.replace(/[(（][^()（）]*[)）]/g, " ");
  return /[\p{L}\p{N}]/u.test(rest) ? rest : text;
}
/** What they understood beside what a sentence means, in whatever language the chat is.
    It is right, or the teacher's to judge: how they spell their own language is no
    business of a lesson, and nobody here can tell "coffe" from "horse" for "house". */
export function compareMeaning(meaning: string, wrote: string): Compared {
  const lang = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(meaning) ? "zh" : /\p{Script=Thai}/u.test(meaning) ? "th" : "en";
  const [means, theirs] = [withoutNotes(meaning), withoutNotes(wrote)];
  const { how, parts } = compare(lang, [means], theirs);
  const isRight = () => {
    const wrote = readings(theirs);
    // "da nang" is what most keyboards write for Đà Nẵng.
    const isPlain = wrote.every((text) => text === withoutMarks(text));
    return readings(means).some((text) => wrote.includes(isPlain ? withoutMarks(text) : text));
  };
  if (how === "right" || (!unspaced(lang) && isRight())) return { how: "right", right: meaning, parts: tokens(lang, wrote).map(({ text }) => ({ text })) };
  const plain = (text = "") => text.replace(/['’]/g, "").toLowerCase();
  return { how: "other", right: meaning, parts: parts.map((p) => (plain(p.text) === plain(p.for) ? { text: p.text } : p)) };
}
