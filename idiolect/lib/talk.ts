// A conversation from the page's side: what Claude is told before a turn, and
// what a turn shows about the learner's words.
import type { Chat } from "./db";
import { chance, type Known } from "./engine/memory";
import { isDue, settled } from "./engine/pace";
import { bare, keyOf, wordId } from "./engine/text";
import type { NewWord, Review, TalkRequest, Turn, TutorTurn, Word } from "./types";

/** Turns that Claude is reminded of. */
const REMEMBERED = 16;
/** Words brought back at a time. */
const WOVEN = 4;
/** A fluency round needs enough firm words to talk with. */
export const FLUENT_FROM = 30;

export const textOf = (turn: Turn) => (turn.role === "learner" ? turn.text : [turn.aside, ...turn.lines.map((l) => sentence(l.words.map((w) => w.t)))].filter(Boolean).join("\n"));
/** Words as a sentence. Languages that write without spaces get none. */
export const sentence = (words: string[]) => words.reduce((all, w) => all + (all && !/[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}]$/u.test(all.replace(/\p{P}+$/u, "")) ? " " : "") + w, "");
/** As NewWord has it: what the app keeps besides isn't Claude's to know. */
export const plain = ({ text, meaning, type, theme, example, exampleMeaning }: NewWord): NewWord => ({ text, meaning, type, theme, ...(example && { example }), ...(exampleMeaning && { exampleMeaning }) });

const firm = (k: Known) => k.stage === "known" || k.stage === "lasting";
/** The due words likeliest to be forgotten, for the tutor to ask for. */
export const toWeave = (words: Word[], of: (w: Word) => Known, now: number) =>
  words
    .filter((w) => isDue(of(w), now))
    .sort((a, b) => chance((of(a).recall ?? of(a).recognise)!, now) - chance((of(b).recall ?? of(b).recognise)!, now))
    .slice(0, WOVEN)
    .map(({ text, meaning }) => ({ text, meaning }));

export function requestFor(chat: Chat, { words, of, fresh, accent, now }: { words: Word[]; of: (w: Word) => Known; fresh: Word[]; accent?: string; now: number }): TalkRequest {
  const quick = chat.mode === "fluency";
  const same = (a: string, b: string) => keyOf(chat.lang, a) === keyOf(chat.lang, b);
  const last = chat.turns.findLast((t) => t.role === "tutor");
  return {
    lang: chat.lang,
    ...(accent && { accent }),
    met: words.filter((w) => (quick ? firm(of(w)) : of(w).stage !== "unmet")).map((w) => w.text).slice(-1500),
    weave: quick ? [] : toWeave(words, of, now),
    mode: chat.mode,
    topic: chat.topic,
    fresh: !quick && fresh[0] && settled(chat.turns, same) ? plain(fresh[0]) : null,
    history: chat.turns.slice(-REMEMBERED).map((t) => ({ role: t.role, text: textOf(t).slice(0, 2000) })),
    hinted: last?.slip ?? null,
  };
}

/** Whether a message has a word in it, as `form` writes both. */
const has = (message: string, word: string, form: (s: string) => string) => {
  const words = " " + message.split(/[^\p{L}\p{M}\p{N}'’]+/u).filter(Boolean).map(form).join(" ") + " ";
  const parts = word.split(/[^\p{L}\p{M}\p{N}'’]+/u).filter(Boolean).map(form).join(" ");
  return !!parts && (words.includes(" " + parts + " ") || (/[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}]/u.test(parts) && words.includes(parts)));
};
/**
 * What the learner's last message shows. A word they found themselves was
 * recalled. One the tutor said just before may only have been repeated, so it
 * proves nothing. Claude names the words, and only those that are really in the
 * message count.
 */
export function evidence(chat: Chat, used: TutorTurn["used"], word: (id: string) => Known): Omit<Review, "at" | "lang">[] {
  const at = chat.turns.findLastIndex((t) => t.role === "learner");
  const message = chat.turns[at];
  if (message?.role !== "learner") return [];
  const before = chat.turns.slice(0, at).filter((t) => t.role === "tutor").slice(-2).map(textOf).join("\n");
  const out = new Map<string, Omit<Review, "at" | "lang">>();
  for (const { text, right } of used) {
    const id = wordId(chat.lang, text);
    if (word(id).stage === "unmet") continue;
    const key = (s: string) => keyOf(chat.lang, s);
    if (right ? !has(message.text, text, key) || has(before, text, key) : !has(message.text, text, bare)) continue;
    out.set(id, { word: id, skill: "recall", grade: right ? 3 : 1, from: "talk" });
  }
  return [...out.values()];
}
