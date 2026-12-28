// What the teacher reads about a language that somebody learns, with their messages:
// once in a chat what they know, and with every later message of a lesson what to
// bring back. It must be short, and say what to do next.
import type { Learning } from "@/lib/schema/speech";
import { accentsOf, firstAccent, languageName } from "@/lib/speech/languages";
import { countOf, lastSeen, plan, statusOf, type Model, type WordsDoc } from "./words";

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const listed = (words: string[]) => words.map(escaped).join(", ");
/** The most words a note names. Beyond it their number says enough, because every sentence is checked anyway. */
const NAMED = 400;
const MOST = { due: 12, shaky: 40, patterns: 40, meaningless: 20 };
const LEVELS = {
  new: "They began knowing next to nothing.",
  some: "They knew words and simple sentences before they began here, so their list has gaps.",
  good: "They got by in it before they began here. Their list has only what came up here, so take sentences of their level.",
};
const orOf = (names: string[]) => (names.length > 1 ? names.slice(0, -1).join(", ") + " or " + names.at(-1) : names[0]);
/** Which accents there are to choose from, or nothing where there is one. */
export const accentsOffered = (lang: string): string | undefined => (accentsOf(lang).length > 1 ? orOf(accentsOf(lang).map((a) => a.name)) : undefined);
/** What the teacher should still ask at the start. Another accent than the first is one they chose. */
export function stillToAsk({ lang, level, goal, accent }: Learning): string | undefined {
  if (level) return;
  const accents = !accent || accent === firstAccent(lang) ? accentsOffered(lang) : undefined;
  const open = [`how much ${languageName(lang)} they know`, ...(goal ? [] : ["what they want it for"]), ...(accents ? [`who they want to talk with, because that decides the accent (${accents})`] : [])];
  return open.length > 1 ? `${open.slice(0, -1).join(", ")} and ${open.at(-1)}` : open[0];
}
const opening = ({ lang, accent }: Learning) => `<language name="${languageName(lang)}" code="${lang}"${accent && accentsOffered(lang) ? ` accent="${escaped(accent)}"` : ""}>`;

/** What they know. The words that matter now come first. */
export function languageNote(learner: Learning, doc: WordsDoc, at: number, model: Model): string {
  const { lang, level, goal, pace } = learner;
  const all = Object.entries(doc.words).filter(([, w]) => w.k !== "name").sort((a, b) => lastSeen(b[1]) - lastSeen(a[1]));
  const words = all.filter(([, w]) => !w.k);
  const patterns = all.filter(([, w]) => w.k === "grammar").slice(0, MOST.patterns);
  const { due, today, most } = plan(doc, at, model, pace);
  const shaky = words.filter(([, w]) => statusOf(w, model) === "new" || w.n).slice(0, MOST.shaky);
  const first = new Set([...due.slice(0, MOST.due), ...shaky.map(([key]) => key)]);
  const named = [...words.filter(([key]) => first.has(key)), ...words.filter(([key]) => !first.has(key))].slice(0, NAMED).map(([key]) => key);
  const meaningless = words.filter(([, w]) => !w.m).slice(0, MOST.meaningless).map(([key]) => key);
  return [
    opening(learner),
    ...(level ? [LEVELS[level]] : [`Not saved yet: ${stillToAsk(learner)}. Ask for it in one short message, unless they have said so, and save it with learn_language.`]),
    ...(goal ? [`They want it for this: ${escaped(goal)}.`] : []),
    words.length
      ? `Words they have met (${words.length > named.length ? `${named.length} of ${words.length}, the latest first` : words.length}): ${listed(named)}`
      : level === "some" || level === "good"
        ? "Their list is still empty. Give them sentences of their level, and put each word that they clearly know in knows of your next question."
        : "They have met no words yet, so everything that a sentence has goes in new, at most three words at once.",
    ...(patterns.length ? [`Patterns they have met: ${patterns.map(([key, w]) => escaped(key) + (w.m ? ` (${escaped(w.m)})` : "")).join(", ")}`] : []),
    ...(shaky.length ? [`Of these still new or shaky: ${shaky.map(([key, w]) => escaped(key) + (w.n ? ` (${escaped(w.n)})` : "")).join(", ")}`] : []),
    ...(due.length ? [`Due, so use these first: ${listed(due.slice(0, MOST.due))}${due.length > MOST.due ? `, and ${due.length - MOST.due} more` : ""}`] : []),
    ...(meaningless.length ? [`They added these without a meaning: ${listed(meaningless)}. Give it in knows of your next question, as "word = meaning".`] : []),
    `New words today: ${today} of ${most}.`,
    "</language>",
  ].join("\n");
}
/** The accent the chat was last told of, if it was told of the language at all. */
export function toldOf(context: string, lang: string): { accent?: string } | undefined {
  const at = context.lastIndexOf(`<language name="${languageName(lang)}" code="${lang}"`);
  return at < 0 ? undefined : { accent: /^[^>]* accent="([^"]*)"/.exec(context.slice(at))?.[1] };
}

/** With each later message of a lesson. `unmet`: what their last sentence had that they haven't met. */
export function wordsNote(lang: string, doc: WordsDoc, at: number, model: Model, { pace, unmet = [] }: { pace?: number; unmet?: string[] } = {}): string {
  const { soon, due, today, most } = plan(doc, at, model, pace);
  return `<words language="${lang}">${[
    ...(soon.length ? [`Bring back: ${listed(soon.slice(0, 6))}.`] : []),
    ...(due.length ? [`Due: ${listed(due.slice(0, 6))}.`] : []),
    `New words today: ${today} of ${most}.${today >= most ? " That is enough for today, unless they ask for more." : countOf(doc) ? "" : " They have met no words yet."}`,
    ...(unmet.length ? [`Your last sentence had words they haven't met: ${listed(unmet)}. Explain them, or leave them out from now on.`] : []),
  ].join(" ")}</words>`;
}

const called = ({ lang, accent }: Learning) => languageName(lang) + (accent && accentsOffered(lang) ? ` (${escaped(accent)})` : "");
/** In a new chat that isn't about a language they learn. */
export const elsewhere = (learning: Learning[]): string =>
  `<languages>They are learning ${learning.map(called).join(" and ")}. This chat needn't be about it, so don't bring it up. If they want to go on with it, learn_language gives you their words.</languages>`;
export const declinedNote = (langs: string[]): string => `<languages>They don't want to be taught ${langs.map(languageName).join(" or ")} here, so answer what they ask and don't offer it.</languages>`;
