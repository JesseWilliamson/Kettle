// What the page, the server and the store agree on.
import { z } from "zod";

/** A language's code as Pronunciada and ElevenLabs write it, such as "vi". */
export const Lang = z.string().regex(/^[a-z]{2,3}$/);

/** Word classes, which the word cloud groups by. */
export const TYPES = ["noun", "pronoun", "verb", "adjective", "phrase", "adverb", "number", "classifier", "question", "connector", "particle"] as const;
export const WordType = z.enum(TYPES);
export type WordType = z.infer<typeof WordType>;
export const TYPE_NAMES: Record<WordType, string> = {
  phrase: "Phrases",
  pronoun: "Pronouns",
  noun: "Nouns",
  verb: "Verbs",
  adjective: "Adjectives",
  adverb: "Adverbs",
  number: "Numbers",
  classifier: "Classifiers",
  question: "Question words",
  connector: "Connectors",
  particle: "Particles",
};

const short = (n: number) => z.string().trim().min(1).max(n);
/** A word as a deck, Claude or the learner gives it. */
export const NewWord = z.object({
  text: short(60),
  meaning: short(120),
  type: WordType,
  /** What it is about, such as "food". Words of one theme aren't taught together. */
  theme: short(30),
  example: z.string().trim().max(160).optional(),
  exampleMeaning: z.string().trim().max(200).optional(),
});
export type NewWord = z.infer<typeof NewWord>;
export const Word = NewWord.extend({
  id: z.string().max(80),
  lang: Lang,
  /** Its place in the deck: lower comes first. */
  rank: z.number(),
  from: z.enum(["deck", "talk", "own"]),
});
export type Word = z.infer<typeof Word>;

/** recognise: from the word to its meaning. recall: from the meaning to the word. */
export type Skill = "recognise" | "recall";
/** 1 didn't have it, 2 with effort or help, 3 had it. */
export type Grade = 1 | 2 | 3;
/** One moment that showed whether a word was there. The log of these is the
    record; everything else about memory is worked out from it. */
export const Review = z.object({
  word: z.string().max(80),
  lang: Lang,
  skill: z.enum(["recognise", "recall"]),
  grade: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  at: z.number().positive(),
  /** "met": its first showing, which tests nothing. */
  from: z.enum(["met", "cards", "talk", "read"]),
});
export type Review = z.infer<typeof Review>;

/** Nation's four strands. */
export const STRANDS = ["input", "output", "study", "fluency"] as const;
export type Strand = (typeof STRANDS)[number];
/** Time spent, for the balance between the strands. */
export const Spent = z.object({ lang: Lang, strand: z.enum(STRANDS), at: z.number(), seconds: z.number().min(0).max(86_400) });
export type Spent = z.infer<typeof Spent>;

/** One word of a sentence as it is set on the page: the word over its gloss. */
export const Token = z.object({
  /** As written, with its punctuation. */
  t: z.string().max(80),
  /** Its dictionary form. */
  base: z.string().max(80),
  gloss: z.string().max(80),
  /** A name of a person or place, which nobody has to learn. */
  name: z.boolean(),
});
export type Token = z.infer<typeof Token>;
export const Line = z.object({ words: z.array(Token).min(1).max(40), meaning: z.string().max(400) });
export type Line = z.infer<typeof Line>;

/** Something to put right: the hint comes first, the answer only when asked for or after another try. */
export const Slip = z.object({ said: z.string().max(300), hint: z.string().max(400), better: z.string().max(300) });
export type Slip = z.infer<typeof Slip>;

export type Mode = "learn" | "fluency";
/** What Claude sends for one turn, once checked. */
export const TutorTurn = z.object({
  aside: z.string().max(700),
  lines: z.array(Line).max(6),
  goal: z.string().max(240),
  slip: Slip.nullable(),
  used: z.array(z.object({ text: z.string().max(60), right: z.boolean() })).max(30),
  added: z.array(NewWord).max(4),
});
export type TutorTurn = z.infer<typeof TutorTurn>;
/** How many of the running words were met before. */
export type Coverage = { words: number; met: number; unmet: string[] };
export type Turn = { role: "learner"; text: string; at: number } | ({ role: "tutor"; at: number; coverage: Coverage; fresh: string[] } & TutorTurn);

export const Story = z.object({ title: z.string().max(100), lines: z.array(Line).min(1).max(24), added: z.array(NewWord).max(6) });
export type Story = z.infer<typeof Story>;

/** What Claude is told about the learner's words. Nothing else about them leaves the browser. */
const Texts = z.array(z.string().max(60)).max(1500);
const Common = z.object({ lang: Lang, accent: z.string().max(40).optional(), met: Texts, weave: z.array(NewWord.pick({ text: true, meaning: true })).max(6) });
export const TalkRequest = Common.extend({
  mode: z.enum(["learn", "fluency"]),
  topic: z.string().max(200),
  /** The one word this turn may introduce. */
  fresh: NewWord.nullable(),
  history: z.array(z.object({ role: z.enum(["learner", "tutor"]), text: z.string().max(2000) })).max(40),
  /** What was hinted at in the turn before: this is their second try. */
  hinted: Slip.nullable(),
});
export type TalkRequest = z.infer<typeof TalkRequest>;
export const StoryRequest = Common.extend({ topic: z.string().max(200), fresh: z.array(NewWord).max(4) });
export type StoryRequest = z.infer<typeof StoryRequest>;
export const DeckRequest = z.object({ lang: Lang, accent: z.string().max(40).optional(), have: Texts, about: z.string().max(120) });
export type DeckRequest = z.infer<typeof DeckRequest>;
