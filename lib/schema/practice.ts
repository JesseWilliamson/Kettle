// Practice as the browser sees it (cloud/PRACTICE.md): what the page starts
// from, and a session with its questions. A question's answer key is in
// lib/server/practice.ts and comes along only once it has been answered.
import { z } from "zod";
import { demands, formIds, places, type FormId, type Place } from "@/lib/practice/forms";
import { whys } from "@/lib/practice/choose";
import type { Answer, DrawingTurn } from "./chat";
import type { Mind } from "./models";
import { SketchRef } from "./sketch";

const Form = z.enum(formIds as [FormId, ...FormId[]]);
export const results = ["right", "half", "wrong"] as const;
/** "void": the question itself was at fault, so the answer counts for nothing. */
export const Outcome = z.enum([...results, "void"]);
export type Outcome = z.infer<typeof Outcome>;

/** How a question is put. "choice" and "open" are what chats ask with (lib/schema/chat.ts). */
export const PracticeQuestion = z.discriminatedUnion("kind", [
  z.object({ id: z.string(), kind: z.literal("choice"), question: z.string(), options: z.array(z.string()), confidence: z.boolean() }),
  z.object({
    id: z.string(),
    kind: z.literal("open"),
    question: z.string(),
    placeholder: z.string().optional(),
    confidence: z.boolean(),
    sketch: z.boolean().optional(),
    /** The answer is code in this language. */
    code: z.string().optional(),
  }),
  /** Steps to put in order, as they are first shown. */
  z.object({ id: z.string(), kind: z.literal("order"), question: z.string(), steps: z.array(z.string()) }),
]);
export type PracticeQuestion = z.infer<typeof PracticeQuestion>;

/**
 * As in a chat; "unknown", for I don't know, answers any question. For steps:
 * their places in the list as shown, in the order chosen.
 */
export type PracticeAnswer = Answer & { order?: number[] };
const StoredAnswer = z.object({
  questionId: z.string(),
  choice: z.union([z.number(), z.literal("unknown")]).optional(),
  text: z.string().optional(),
  confidence: z.number().optional(),
  thinking: z.string().optional(),
  dictated: z.boolean().optional(),
  order: z.array(z.number()).optional(),
});

/** Drawing of ./chat, which can't be imported here: that file reads this one. */
const Sent = z.object({ id: z.string(), kind: z.literal("plot").optional(), images: z.array(z.object({ w: z.number(), h: z.number() })), text: z.string().optional(), scene: z.boolean().optional(), accent: z.string().optional(), custom: z.array(z.string()).optional() });
const Drawn = Sent.extend({ plot: Sent.optional() });
/** A piece and how sure one could be of it before and after an answer, 0 to 1. `basis`: what that rests on now (`Recall`). */
export const Change = z.object({ id: z.string(), name: z.string(), from: z.number().optional(), to: z.number(), basis: Form.optional() });
export type Change = z.infer<typeof Change>;

export const Reason = z.object({ why: z.enum(whys), /** The name of the piece that rests on it, or that it goes with. */ for: z.string().optional() });

/** Doing it again after a miss. It counts for nothing, so only the latest try is kept. */
export const Retry = z.object({ answer: StoredAnswer, drawing: Drawn.optional(), outcome: Outcome.optional(), feedback: z.string().optional(), error: z.string().optional() });
export const PracticeItem = z.object({
  question: PracticeQuestion,
  demand: z.enum(demands),
  form: Form,
  reason: Reason,
  /** A picture that belongs to the question. */
  figure: SketchRef.optional(),
  answer: StoredAnswer.optional(),
  drawing: Drawn.optional(),
  /** Once judged. */
  outcome: Outcome.optional(),
  feedback: z.string().optional(),
  /** What it was about. Not before, because its name may be the answer. */
  piece: z.object({ id: z.string(), name: z.string() }).optional(),
  changes: z.array(Change).optional(),
  /** The right option, or the right order, once judged. */
  key: z.union([z.number(), z.array(z.number())]).optional(),
  retry: Retry.optional(),
  /** Why it wasn't judged. */
  error: z.string().optional(),
});
export type PracticeItem = z.infer<typeof PracticeItem>;

export const PracticeSession = z.object({
  id: z.string(),
  at: z.string(),
  /** Questions planned. It may end sooner when nothing else needs practice. */
  length: z.number(),
  /** What it is about, when it isn't about everything: a topic, or a piece with what goes with it. */
  about: z.string().optional(),
  topic: z.string().optional(),
  node: z.string().optional(),
  items: z.array(PracticeItem),
  /** An answer is being judged or a question written. */
  busy: z.boolean().optional(),
  /** Over: all asked, nothing left to ask, or stopped. */
  done: z.boolean().optional(),
  /** When the pieces asked here will have faded, in minutes since 1970. */
  due: z.array(z.number()).optional(),
});
export type PracticeSession = z.infer<typeof PracticeSession>;

export type NextPiece = { id: string; name: string; reason: z.infer<typeof Reason>; /** The chance now; unset when it was never asked. */ chance?: number; /** What that rests on (`Recall`). */ basis?: FormId; /** When it was last asked. */ asked?: string };
/** Pieces that came from one chat or note. `ready`: how many of them could be practised now. */
export type Topic = { key: string; name: string; pieces: number; ready: number };
/** What the page shows before a session. Points in time are in minutes since 1970. */
export type PracticeHome = {
  /** Every answer that tested something, wherever it was given. */
  answers: number[];
  next: NextPiece[];
  /** How many could be practised now. */
  ready: number;
  /** When others will have faded, soonest first. */
  due: number[];
  /** Pieces there are at all. */
  pieces: number;
  topics: Topic[];
  /** A session that isn't over. */
  open?: { id: string; asked: number; length: number; about?: string };
};
export const lengths = [5, 10, 20] as const;
export type PracticeStart = { length: number; place: Place; topic?: string; node?: string };

/**
 * A turn of a session, sent to the chat's endpoint. ask: write the question
 * that comes next, or one that fits this device in place of `instead`. answer:
 * judge this one, and write the next. again: judge another try at the last one.
 * judge: the answer is there and wasn't judged.
 */
export type PracticeTurn = { practice: string; place: Place } & Partial<Mind> & ({ do: "ask"; instead?: string } | { do: "judge" } | { do: "answer" | "again"; answer: PracticeAnswer; drawing?: DrawingTurn });

/** How a session changed, on the stream of a turn. `outcome` comes before the feedback's text. */
export const PracticeEvent = z.object({ type: z.literal("practice"), session: PracticeSession.optional(), outcome: Outcome.optional() });
