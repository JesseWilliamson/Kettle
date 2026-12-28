// Something to say aloud (TEACHER.md, "Saying a phrase"): the tool that ends a
// reply with a phrase, how a reading of it is checked, and what the teacher reads
// of it later. The browser judges the recording and sends only numbers
// (lib/schema/speech.ts). They show how it sounded, not what is known, so the
// graph and the memory never get them (answeredExchanges in teacher.ts).
import { MOST_TRIES, type Answer, type Question } from "../schema/chat";
import { Reading, type Sound, type SpokenWord } from "../schema/speech";
import { hasTones, isLanguage, languageName, languages } from "../speech/languages";
import { phraseOf } from "../speech/marks";
import { isOther } from "../speech/scores";
import { Invalid } from "./errors";

export const SAY = "ask_to_say";
export type SayQuestion = Extract<Question, { kind: "say" }>;

/** The tool, which goes with the other question tools (teacher.ts). `message` is
    the field all of them begin with. Not strict: Claude 5.5 and Fable take 24 fields
    that may be left out over all strict tools, which the others use up. */
export const sayTool = (message: object) => ({
  name: SAY,
  description:
    "Only when the user is learning a language: ask them to say one phrase of it aloud, and end your turn. They see a card with your instruction, the phrase and its meaning. They can hear it in a native voice, record themselves, see how clear each word and sound was, and try again as often as they like before they send you a reading, or choose \"Not now\". Make this the only tool call in your turn, and put what you want to say first in message. This tool's result in the next turn gives the chance that a listener would accept each word, the weakest sounds and the number of tries, judged by a program, or says that they chose not to speak or wrote something else.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      message,
      instruction: {
        type: "string",
        description:
          "Shown above the phrase: the one thing to work on while saying it, and how the mouth, tongue or voice makes it. One or two sentences in the chat's language, without marked phrases.",
      },
      phrase: {
        type: "string",
        description: "What to say: two to six words that belong together, in the language's normal spelling with every accent mark. No translation, phonetic spelling, alternatives or gaps.",
      },
      language: { type: "string", description: 'The code of the phrase\'s language, such as "vi" for Vietnamese or "fr" for French.' },
      meaning: { type: "string", description: "What the phrase means, in the language the chat is in. A few words." },
    },
    required: ["message", "instruction", "phrase", "language", "meaning"],
    additionalProperties: false,
  },
});

const MOST_WORDS = 12;
const MOST_CHARACTERS = 90;
const MOST_INSTRUCTION = 600;
/** Of all words together. A phrase of twelve words has about forty. */
const MOST_SOUNDS = 400;
/** Below this a listener would more likely than not have trouble with it. */
export const CLEAR = 0.5;
/** Up to here the words say more than the number for the phrase. */
const FEW_WORDS = 4;

// What was asked ----------------------------------------------------------------

/** How the languages are called elsewhere. */
const ALSO: Record<string, string> = { no: "nb", nn: "nb", tl: "fil", cmn: "zh" };
const codeOf = (value: unknown) => {
  const code = String(value ?? "").trim().toLowerCase().split(/[-_]/)[0];
  return ALSO[code] ?? code;
};
/** The question a call to the tool asks. Throws Invalid, in words for Claude. */
export function sayFromTool(input: Record<string, any>, id: string): SayQuestion {
  const lang = codeOf(input.language);
  if (!isLanguage(lang)) throw new Invalid(`language must be the code of a language that can be judged: ${[...languages].sort().join(", ")}.`);
  const phrase = typeof input.phrase === "string" ? phraseOf("say:" + lang, typeof input.meaning === "string" ? input.meaning : "", input.phrase) : undefined;
  if (!phrase || !/\p{L}/u.test(phrase.text)) throw new Invalid("Write the phrase to say, in the language's own spelling, on one line.");
  if (phrase.text.split(" ").length > MOST_WORDS || phrase.text.length > MOST_CHARACTERS)
    throw new Invalid(`The phrase is too long to say in one go. Keep it to two to six words, and never more than ${MOST_WORDS}.`);
  if (!phrase.meaning) throw new Invalid("Give the phrase's meaning, so that they know what they are saying.");
  const instruction = typeof input.instruction === "string" ? input.instruction.toWellFormed().trim() : "";
  if (!instruction) throw new Invalid("Write the instruction: what to pay attention to while saying it.");
  if (instruction.length > MOST_INSTRUCTION) throw new Invalid(`The instruction has ${instruction.length} characters; keep it to ${MOST_INSTRUCTION} and put the rest in message.`);
  return { id, kind: "say", question: instruction, phrase };
}
/** The call as the model is shown it again in later turns. */
export const sayInput = ({ question, phrase: { lang, text, meaning } }: SayQuestion) => ({ instruction: question, phrase: text, language: lang, ...(meaning && { meaning }) });
/** Only its public fields. */
export const publicSay = ({ id, kind, question, phrase: { lang, text, meaning } }: SayQuestion): SayQuestion => ({ id, kind, question, phrase: { lang, text, ...(meaning && { meaning }) } });

// How it was said -----------------------------------------------------------------

const thousandth = (n: number) => Math.round(n * 1000) / 1000;
const span = ({ prob, start, end }: Sound | SpokenWord) => ({ prob: thousandth(prob), start: thousandth(start), end: thousandth(end) });
const line = (text: string) => text.toWellFormed().replace(/[\p{Cc}\s]+/gu, " ").trim();
/** A reading as the browser sent it, checked and with no more digits than mean
    something. Throws Invalid, in words for the person. */
export function checkReading(value: unknown): Reading {
  const { data } = Reading.safeParse(value);
  if (!data || data.words.reduce((n, w) => n + w.sounds.length, 0) > MOST_SOUNDS) throw new Invalid("That recording couldn’t be read. Say it once more.");
  return {
    prob: thousandth(data.prob),
    seconds: thousandth(data.seconds),
    words: data.words.map((w) => ({
      text: line(w.text),
      ...span(w),
      ...(w.omitted && { omitted: true }),
      sounds: w.sounds.map((s) => ({ ipa: line(s.ipa), ...span(s) })),
      ...(w.tone && { tone: { prob: thousandth(w.tone.prob), ...(w.tone.expected && { expected: line(w.tone.expected) }) } }),
    })),
    ...(data.warnings?.length && { warnings: data.warnings.map(line) }),
    judge: line(data.judge),
  };
}
/** The answer to something to say: a reading, or "not now". */
export function checkSaid(question: SayQuestion, { reading, tries }: Record<string, any>): Answer {
  if (reading === undefined || reading === null) return { questionId: question.id };
  const said = Number.isInteger(tries) && tries > 0 ? Math.min(tries, MOST_TRIES) : 1;
  return { questionId: question.id, reading: checkReading(reading), tries: said };
}
const isClear = (w: SpokenWord) => !w.omitted && w.prob >= CLEAR && (w.tone?.prob ?? 1) >= CLEAR;
/** The answer as the chat's history has it: "Said “xin chào” · 1 of 2 words clear". */
export function saidSummary({ phrase }: SayQuestion, { reading }: Answer) {
  if (!reading) return "Not now";
  if (isOther(reading)) return `Said “${phrase.text}” · couldn’t be matched`;
  const { words } = reading;
  return `Said “${phrase.text}” · ${words.filter(isClear).length} of ${words.length} ${words.length === 1 ? "word" : "words"} clear`;
}

// What the teacher reads -------------------------------------------------------------

const percent = (prob: number) => Math.round(prob * 100) + " %";
const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const MOST_WEAK = 3;
/** The same answer always gives the same words, or the prompt cache is lost. */
export function saidText(question: SayQuestion, { reading, tries = 1 }: Answer) {
  const { phrase, id } = question;
  if (!reading)
    return `The user chose "Not now" for ${id}: they haven't said the phrase, which shows nothing about them. Go on without speaking, and don't ask them to say anything again until they want to.`;
  const sent = `The user said "${escaped(phrase.text)}" (${languageName(phrase.lang)}) for ${id} and sent it ${tries === 1 ? "on the first try" : `after ${tries} tries`}.`;
  if (isOther(reading))
    return `${sent}\nThe program that judges couldn't match the recording to the phrase, so there is no result. That is often its own mistake, such as with an accent, a quiet voice or noise, and the card told them so. Don't say or suggest that they said it wrong. Let them compare their recording with the voice by ear, and go on.`;
  const spoken = reading.words.filter((w) => !w.omitted);
  const left = reading.words.filter((w) => w.omitted);
  const list = (words: SpokenWord[], of: (w: SpokenWord) => string) => words.map((w) => `${escaped(w.text)} ${of(w)}`).join(", ");
  const sounds = spoken.flatMap((w) => w.sounds.map((s) => ({ ...s, in: w.text }))).sort((a, b) => a.prob - b.prob);
  const weak = sounds.filter((s) => s.prob < CLEAR).slice(0, MOST_WEAK);
  const named = (s: (typeof sounds)[number]) => `[${escaped(s.ipa)}] in ${escaped(s.in)} ${percent(s.prob)}`;
  const toned = spoken.filter((w) => w.tone);
  const blind = hasTones(phrase.lang) && !toned.length;
  return [
    sent,
    spoken.length
      ? `A program judged the recording. The chance that a listener would accept each word: ${list(spoken, (w) => percent(w.prob))}.${reading.words.length > FEW_WORDS ? ` The whole phrase: ${percent(reading.prob)}.` : ""}`
      : "A program judged the recording and heard none of the words.",
    ...(left.length && spoken.length ? [`Not said: ${left.map((w) => escaped(w.text)).join(", ")}.`] : []),
    ...(weak.length ? [`Weakest sounds: ${weak.map(named).join(", ")}.`] : sounds.length ? [`No sound is below ${percent(CLEAR)}. The weakest is ${named(sounds[0])}.`] : []),
    ...(toned.length ? [`Tones: ${list(toned, (w) => percent(w.tone!.prob))}.`] : []),
    ...(reading.warnings?.length ? [`It noted about the recording: ${reading.warnings.slice(0, MOST_WEAK).map((w) => `"${escaped(w)}"`).join(", ")}.`] : []),
    `The program can't tell what was said instead of a weak sound${blind ? ", and it didn't judge the tones: a wrong tone scores as well as a right one" : ""}.`,
  ].join("\n");
}
/** What they typed instead of saying it. */
export const typedNotSaid = ({ id }: SayQuestion) =>
  `The user sent the message that follows in the chat instead of saying the phrase of ${id} on its card, so nothing was judged. Respond to what they wrote and don't press them to say it. If they were talking and it looks like the phrase, speech recognition understood them, which doesn't show how it sounded.`;

/** Plain text of one that was never answered. */
export const askedToSay = ({ phrase }: SayQuestion): string => `"${phrase.text}"${phrase.meaning ? ` (${phrase.meaning})` : ""}`;
