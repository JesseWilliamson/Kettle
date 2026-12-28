// Learning a language word by word: what a writing task asks for, what came of an
// answer, and the words somebody has met. What is kept of a word, and how it is
// counted, is in lib/server/words.ts.
import { z } from "zod";
import { Phrase } from "./speech";

/**
 * What a card asks them to write.
 * translate: they read the meaning and write the sentence. understand: they read
 * the sentence and write what it means. listen: the same, but they only hear it.
 * dictation: they hear it and write it down. gap: words of it are missing. copy:
 * they see it and write it. own: sentences of their own.
 */
export const WriteTask = z.enum(["translate", "understand", "listen", "dictation", "gap", "copy", "own"]);
export type WriteTask = z.infer<typeof WriteTask>;
/** Stands for each missing word in the sentence of a gap. */
export const GAP = "＿";

/** What a sentence has that they haven't met, which its card introduces. */
export const Fresh = z.object({
  /** As a dictionary has it, or a phrase learnt as one. "năm (year)" is another meaning of a word they know. */
  word: z.string(),
  meaning: z.string(),
  /** How the sentence has it, when that is something else: "hablo". */
  as: z.string().optional(),
  /** grammar: a pattern, such as "đang + verb". name: of a person or a place, which nobody has to learn. */
  kind: z.enum(["grammar", "name"]).optional(),
});
export type Fresh = z.infer<typeof Fresh>;

/** What they wrote, word by word, beside the right answer. */
export const CheckedPart = z.object({
  /** Empty where a word is missing. */
  text: z.string(),
  /** What belongs there, when that is something else. */
  for: z.string().optional(),
  /** tone and mark: only that is wrong. space: the letters are right, and not where the words end. */
  why: z.enum(["tone", "mark", "letter", "word", "missing", "extra", "space"]).optional(),
});
export type CheckedPart = z.infer<typeof CheckedPart>;
/** What the app made of an answer, before the teacher has read it. */
export const Checked = z.object({
  /** marks: only marks or tones are wrong. letters: a letter here and there. order:
      the right words in another order. other: only the teacher can tell whether it
      is right. hand: written by hand, which the teacher reads. shown: they asked to
      see the answer. What a sentence means is right or other: how they spell their
      own language is no mistake here. */
  how: z.enum(["right", "marks", "letters", "order", "other", "hand", "shown"]),
  /** The right answer, or of several the one nearest to theirs. Of `understand` and
      `listen` it is the meaning. */
  right: z.string(),
  /** Of a typed answer. */
  parts: z.array(CheckedPart).optional(),
  /** The sentence it was about with its meaning, to hear and to practise. */
  phrase: Phrase,
});
export type Checked = z.infer<typeof Checked>;

/** A word they have met, or a pattern. */
export const WordView = z.object({
  /** Its name in every change. */
  word: z.string(),
  /** Missing where they added it without one, until the teacher gives it. */
  meaning: z.string().optional(),
  kind: z.literal("grammar").optional(),
  /** new: not right yet. known: remembered for weeks, or they said so. */
  status: z.enum(["new", "learning", "known"]),
  /** Other forms that came up. */
  forms: z.array(z.string()).optional(),
  /** What went wrong the last time: "wrote sửa". */
  slip: z.string().optional(),
  /** How clearly it was said, from 0 to 1. It says nothing about whether they know it. */
  said: z.number().optional(),
});
export type WordView = z.infer<typeof WordView>;

export type WordList = {
  lang: string;
  /** Those met last come first. */
  words: WordView[];
  /** How many new ones came today. */
  today: number;
  /** How many should be used again by now. */
  due: number;
};
/** The most that can be added in one go. */
export const MOST_ADDED = 200;
/** What somebody says about their own words. */
export type WordsChange =
  /** They know it. */
  | { known: string }
  /** They don't know it yet. Right after `known` it takes that back. */
  | { unknown: string }
  | { drop: string }
  /** Words they knew before they came. */
  | { add: { word: string; meaning?: string }[] }
  /** Forgets them all. */
  | { clear: true };
