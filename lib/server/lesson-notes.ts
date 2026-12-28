// What the teacher reads about a language that somebody learns, with their messages:
// once in a chat what they know, and with every later message of a lesson what to
// bring back. It must be short, and say what to do next.
import type { Learning } from "@/lib/schema/speech";
import { accentsOf, firstAccent, languageName } from "@/lib/speech/languages";
import { countOf, isShaky, lastSeen, plan, type Model, type WordsDoc } from "./words";

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const listed = (words: string[]) => words.map(escaped).join(", ");
/** The most words a note names. Beyond it their number says enough, because every sentence is checked anyway. */
const NAMED = 400;
const MOST = { due: 12, shaky: 40, patterns: 40, meaningless: 20, goal: 80 };
const LEVELS = {
  new: "They began knowing next to nothing.",
  some: "They knew words and simple sentences before they began here, so their list has gaps.",
  good: "They got by in it before they began here. Their list has only what came up here, so take sentences of their level.",
};
/** Whoever knew some of it has more to tell than the list says. */
export const knewSome = (level: Learning["level"]) => level === "some" || level === "good";
/** With fewer words than this nobody can say yet what they know. */
const HARDLY_ANY = 30;
/** Whether what they knew before still has to be found out. */
export const isUnexplored = ({ level }: Learning, doc?: WordsDoc) => knewSome(level) && (!doc || countOf(doc) < HARDLY_ANY);
/** What is true of one language or one accent alone, so that no other lesson has to read it. */
const OWN: Record<string, { all: string; accents?: Record<string, string> }> = {
  vi: {
    all: "Words for people say how the two stand to each other, not I and you, and the same word stays with the same person whoever speaks. With a partner's parents the learner is cháu in Hanoi and con in Saigon, and they are bác, cô or chú. Tôi and bạn are for people of their own age whom they don't know well. Say in meaning who speaks to whom, in brackets: I drink water (to her mother).",
    accents: { Saigon: "The judge of pronunciation marks down v said as y, qu without its k, and the i and ê of xin, ít, tên and hết, though all of that is right in Saigon. Don't work on it." },
  },
};
const orOf = (names: string[]) => (names.length > 1 ? names.slice(0, -1).join(", ") + " or " + names.at(-1) : names[0]);
/** Which accents there are to choose from, or nothing where there is one. */
export const accentsOffered = (lang: string): string | undefined => (accentsOf(lang).length > 1 ? orOf(accentsOf(lang).map((a) => a.name)) : undefined);
/** What the teacher should still ask at the start. Another accent than the first is one they chose.
    Asked how much they know, people say too little, so they are asked to write some of it. */
export function stillToAsk({ lang, level, goal, accent }: Learning): string | undefined {
  if (level) return;
  const accents = !accent || accent === firstAccent(lang) ? accentsOffered(lang) : undefined;
  const open = [
    ...(goal ? [] : ["what they want it for"]),
    ...(accents ? [`who they want to talk with, because that decides the accent (${accents})`] : []),
    `if they have had some ${languageName(lang)} before, to write whatever comes back to them`,
  ];
  return open.length > 1 ? `${open.slice(0, -1).join(", ")} and, ${open.at(-1)}` : open[0];
}
/** With every note, or it is forgotten after a few tasks. */
const aim = (goal: string) => escaped(goal.length > MOST.goal ? goal.slice(0, MOST.goal).replace(/\s+\S*$/, "") + " …" : goal);
/** Their pace, and what to do when the day's new words are used up. */
const paceOf = (today: number, most: number, hasWords = true) =>
  today < most
    ? `New words today: ${today} of ${most}.${hasWords ? "" : " They have met no words yet."}`
    : today < most + 2
      ? "Today's new words are used up. Make harder sentences from what they know, and after six to eight tasks end the lesson or offer two more words. If they want something harder before that, begin with the first of the two now."
      : "Today's new words are used up, and so are the two more. Make harder sentences from what they know, and after six to eight tasks end the lesson. Bring in another word only if they ask for one.";
/** What the last sentence had that isn't on their list. */
export type LastSentence = {
  /** Somebody who began with nothing hasn't met these. */
  unmet?: string[];
  /** Somebody who knew some of it may know them. */
  unlisted?: string[];
};
const about = ({ unmet = [], unlisted = [] }: LastSentence): string[] => [
  ...(unmet.length ? [`Your last sentence had words they haven't met: ${listed(unmet)}. Explain them, or leave them out from now on.`] : []),
  ...(unlisted.length ? [`Not on their list yet: ${listed(unlisted.slice(0, MOST.due))}. Put those they knew in last_answer.knows of your next question, each as "word = meaning", and the others in new when a sentence uses them again.`] : []),
];
const opening = ({ lang, accent }: Learning) => `<language name="${languageName(lang)}" code="${lang}"${accent && accentsOffered(lang) ? ` accent="${escaped(accent)}"` : ""}>`;

/** What they know. The words that matter now come first. `isUnderway`: the lesson has begun, and with it finding out what they know. */
export function languageNote(learner: Learning, doc: WordsDoc, at: number, model: Model, last: LastSentence = {}, isUnderway = false): string {
  const { lang, accent, level, goal, pace } = learner;
  const all = Object.entries(doc.words).filter(([, w]) => w.k !== "name").sort((a, b) => lastSeen(b[1]) - lastSeen(a[1]));
  const words = all.filter(([, w]) => !w.k);
  const patterns = all.filter(([, w]) => w.k === "grammar").slice(0, MOST.patterns);
  const { due, today, most } = plan(doc, at, model, pace);
  const shaky = words.filter(([, w]) => isShaky(w)).slice(0, MOST.shaky);
  const first = new Set([...due.slice(0, MOST.due), ...shaky.map(([key]) => key)]);
  const named = [...words.filter(([key]) => first.has(key)), ...words.filter(([key]) => !first.has(key))].slice(0, NAMED).map(([key]) => key);
  const meaningless = words.filter(([, w]) => !w.m).slice(0, MOST.meaningless).map(([key]) => key);
  const own = OWN[lang];
  return [
    opening(learner),
    ...(level
      ? [LEVELS[level]]
      : [`Not saved yet: ${stillToAsk(learner)}. Ask for that once, in one short message, unless they have said it, and save it with learn_language. If they don't say how much they know, a short sentence to understand shows it.`]),
    ...(own ? [own.all, ...(accent && own.accents?.[accent] ? [own.accents[accent]] : [])] : []),
    ...(goal ? [`They want it for this: ${escaped(goal)}.`] : []),
    words.length
      ? `Words they have met (${words.length > named.length ? `${named.length} of ${words.length}, the latest first` : words.length}): ${listed(named)}`
      : knewSome(level)
        ? "Their list is still empty."
        : "They have met no words yet, so everything that a sentence has goes in new, at most three words at once.",
    ...(isUnexplored(learner, doc) && !isUnderway ? ["So find out what they know: sentences to understand, each clearly harder than the last until some go wrong, with nothing in new."] : []),
    ...(patterns.length ? [`Patterns they have met: ${patterns.map(([key, w]) => escaped(key) + (w.m ? ` (${escaped(w.m)})` : "")).join(", ")}`] : []),
    ...(shaky.length ? [`Of these still new or shaky: ${shaky.map(([key, w]) => escaped(key) + (w.n ? ` (${escaped(w.n)})` : "")).join(", ")}`] : []),
    ...(due.length ? [`Due, so use these first: ${listed(due.slice(0, MOST.due))}${due.length > MOST.due ? `, and ${due.length - MOST.due} more` : ""}`] : []),
    ...(meaningless.length ? [`These have no meaning yet: ${listed(meaningless)}. Give it in knows of your next question, as "word = meaning".`] : []),
    ...about(last),
    paceOf(today, most),
    "</language>",
  ].join("\n");
}
/** The accent the chat was last told of, if it was told of the language at all. */
export function toldOf(context: string, lang: string): { accent?: string } | undefined {
  const at = context.lastIndexOf(`<language name="${languageName(lang)}" code="${lang}"`);
  return at < 0 ? undefined : { accent: /^[^>]* accent="([^"]*)"/.exec(context.slice(at))?.[1] };
}

/** With each later message of a lesson. */
export function wordsNote({ lang, goal, pace }: Learning, doc: WordsDoc, at: number, model: Model, last: LastSentence = {}): string {
  const { soon, due, today, most } = plan(doc, at, model, pace);
  return `<words language="${lang}"${goal ? ` goal="${aim(goal)}"` : ""}>${[
    ...(soon.length ? [`Bring back: ${listed(soon.slice(0, 6))}.`] : []),
    ...(due.length ? [`Due: ${listed(due.slice(0, 6))}.`] : []),
    paceOf(today, most, countOf(doc) > 0),
    ...about(last),
  ].join(" ")}</words>`;
}

const called = ({ lang, accent }: Learning) => languageName(lang) + (accent && accentsOffered(lang) ? ` (${escaped(accent)})` : "");
/** In a new chat that isn't about a language they learn. */
export const elsewhere = (learning: Learning[]): string =>
  `<languages>They are learning ${learning.map(called).join(" and ")}. This chat needn't be about it, so don't bring it up. If they want to go on with it, learn_language gives you their words.</languages>`;
export const declinedNote = (langs: string[]): string => `<languages>They don't want to be taught ${langs.map(languageName).join(" or ")} here, so answer what they ask and don't offer it.</languages>`;
