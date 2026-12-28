// What chats look like on both sides: stored messages, the events of a
// streamed reply, and the requests. The server's private fields (a question's
// answer key, a message's context) are in lib/server/chats.ts and never here.
import { z } from "zod";
import type { Moment } from "./moments";
import type { Timeline } from "./timeline";
import { CalculatorEvent, CalculatorRef, type CalculatorTurn } from "@/lib/plot/hand";
import { BoardEvent, BoardRef, type BoardTurn } from "@/lib/draw/hand";
import { DiagramEvent, DiagramRef } from "./diagram";
import { SketchEvent, SketchRef } from "./sketch";
import { InteractiveEvent, InteractiveRef, type UsedInteractive } from "./interactive";
import { LookupEvent, Source } from "./lookup";
import type { Mind } from "./models";
import { Pathway, type PathwaySummary } from "./pathway";
import { LearningNews, Phrase, Reading, SpeechLanguage } from "./speech";
import { Checked, Fresh, WordView, WriteTask } from "./words";

const id = (prefix: string) => z.string().regex(new RegExp("^" + prefix + "_[0-9A-Za-z]{12}$"));
export const ChatId = id("c");

const Sent = z.object({
  id: z.string(),
  /** A plot from the graphing calculator, and not something drawn. */
  kind: z.literal("plot").optional(),
  /** The drawing is the last one. Some older messages have pictures of earlier
   *  versions before it, which nothing shows or sends any more. */
  images: z.array(z.object({ w: z.number(), h: z.number() })),
  /** What was typed on it. Of a plot, all that is on it (lib/plot/describe.ts). */
  text: z.string().optional(),
  /** Whether it can be opened again to continue. */
  scene: z.boolean().optional(),
  /** The accent colour in the picture, so that it can be shown in another. */
  accent: z.string().optional(),
  /** Its colours that aren't of the app's list, as "$#rrggbb", for the same. */
  custom: z.array(z.string()).optional(),
  /** There is a photo on it, so it is shown as it is and not in the colours of the page. */
  photo: z.literal(true).optional(),
});
/** A drawing or a plot sent with a message. Its pictures are fetched one by one. */
export const Drawing = Sent.extend({
  /** The plot sent beside a drawing. One sent without a drawing is in its place. */
  plot: Sent.optional(),
});
export type Drawing = z.infer<typeof Drawing>;
/** What was drawn and what was plotted, of what a message was sent with. */
export const partsOf = (sent?: Drawing): { drawing?: Drawing; plot?: Drawing } => (sent?.kind === "plot" ? { plot: sent } : { drawing: sent, plot: sent?.plot });

/** A file or a picture sent with a message. What is in it is fetched apart. */
export const Attached = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["picture", "text", "pdf"]),
  /** A picture's size. */
  w: z.number().optional(),
  h: z.number().optional(),
  /** How long the text is. */
  chars: z.number().optional(),
  /** Which PDF it is, as a source in the Library has it. */
  pdf: z.object({ hash: z.string(), pages: z.number(), lost: z.array(z.number()).optional() }).optional(),
  /** The pages of a PDF without text, which are kept as pictures. */
  scans: z.array(z.number()).optional(),
});
export type Attached = z.infer<typeof Attached>;
/** The most files that go with one message. */
export const MAX_FILES = 10;

/** Whether a question invites the user to draw the answer. */
const Sketch = z.boolean().optional();

/** A question that ends a reply. */
export const Question = z.discriminatedUnion("kind", [
  z.object({
    id: z.string(),
    kind: z.literal("choice"),
    question: z.string(),
    options: z.array(z.string()),
    confidence: z.boolean(),
    sketch: Sketch,
  }),
  z.object({
    id: z.string(),
    kind: z.literal("open"),
    question: z.string(),
    placeholder: z.string().optional(),
    confidence: z.boolean(),
    sketch: Sketch,
  }),
  /** Something to say aloud in a language being learnt. `question` is what to do. */
  z.object({ id: z.string(), kind: z.literal("say"), question: z.string(), phrase: Phrase, fresh: z.array(Fresh).optional() }),
  /** Something to write in a language being learnt. The right answer stays on the server. */
  z.object({
    id: z.string(),
    kind: z.literal("write"),
    task: WriteTask,
    lang: SpeechLanguage,
    /** The card's heading, such as "Write this in Vietnamese". For `own`, what to write about. */
    question: z.string(),
    /** What they read. translate: the meaning. understand and copy: the sentence.
        gap: the sentence with a GAP for each missing word. listen, dictation and
        own have none. */
    shown: z.string().optional(),
    /** gap: what the sentence means. */
    meaning: z.string().optional(),
    by: z.enum(["keyboard", "hand", "either"]),
    /** Words the card introduces. */
    fresh: z.array(Fresh).optional(),
    /** listen and dictation, only where the browser's own voice has to say it. It
        is never shown. Everywhere else its sound is asked for by the question's id. */
    say: z.string().optional(),
  }),
]);
export type Question = z.infer<typeof Question>;

export const MOST_TRIES = 99;
export const Answer = z.object({
  questionId: z.string(),
  /** Choice questions: the option's index, or "I don't know". */
  choice: z.union([z.number(), z.literal("unknown")]).optional(),
  /** Open questions: the answer. */
  text: z.string().optional(),
  /** 0–100 */
  confidence: z.number().optional(),
  /** Typed or dictated; may be long and messy. */
  thinking: z.string().optional(),
  /** Some of it was dictated. */
  dictated: z.boolean().optional(),
  /** Something to say: how it was said. Without it the answer is "not now". */
  reading: Reading.optional(),
  /** How many times they said it before sending it, this one included. */
  tries: z.number().int().min(1).max(MOST_TRIES).optional(),
  /** Something to write: they asked to see the answer, or can't listen now. For a
      gap, `text` is the whole sentence with their words in it. */
  pass: z.enum(["show", "later"]).optional(),
  /** What the app made of it. Only the server sets it. */
  check: Checked.optional(),
});
export type Answer = z.infer<typeof Answer>;

/** The most a message keeps of what was said aloud with it (`spoken`), in characters. */
export const maxSpoken = 24_000;

/** A tool Claude used on the way to a reply. */
export const Step = z.object({ tool: z.string(), label: z.string(), detail: z.string().optional() });
export type Step = z.infer<typeof Step>;

/** A proposition that Claude put in the graph with a reply. `had`: it was there already. */
export const Added = z.object({ id: z.string(), name: z.string(), how: z.enum(["gap", "told"]), had: z.boolean().optional() });
export type Added = z.infer<typeof Added>;

/** A stored message as the browser sees it. A new kind of message part is a new optional field. */
export const ChatMessage = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  text: z.string(),
  at: z.string(),
  steps: z.array(Step).optional(),
  usd: z.number().optional(),
  /** Replies: the model that was asked. Older ones don't have it. */
  model: z.string().optional(),
  /** User messages: ids of the propositions attached as context. */
  attachments: z.array(z.string()).optional(),
  /** Replies: the question the reply ended with. */
  question: Question.optional(),
  /** User messages: the answer to the question before it. */
  answer: Answer.optional(),
  /** User messages: a drawing or a plot, as or with the answer or text. */
  drawing: Drawing.optional(),
  /** User messages: files and pictures sent with the answer or text. */
  files: z.array(Attached).optional(),
  /** User messages, older ones only: what a microphone left on had heard since the one before. */
  spoken: z.string().optional(),
  /** Replies: the pathway piece the question is about. */
  piece: z.string().optional(),
  /** User messages: nothing they wrote. They started a review, which the teacher opens. */
  opens: z.literal(true).optional(),
  /** Replies: how the pathway's map changed, e.g. "Mapped out Trigonometry". */
  map: z.string().optional(),
  /** Replies: the interactive pages in it, placed by [[i_…]] in the text. */
  interactives: z.array(InteractiveRef).optional(),
  /** Replies: the diagrams in it, placed by [[d_…]] in the text. */
  diagrams: z.array(DiagramRef).optional(),
  /** Replies: the sketches in it, placed by [[s_…]] in the text. */
  sketches: z.array(SketchRef).optional(),
  /** Replies: the graphing calculator, once the teacher has changed it. */
  calculator: CalculatorRef.optional(),
  /** Replies: the whiteboard, once the teacher has worked on it. */
  board: BoardRef.optional(),
  /** Replies: what was added to the graph with it. */
  added: z.array(Added).optional(),
  /** Replies: the web pages it rests on, in the order they are numbered. */
  sources: z.array(Source).optional(),
  /** Replies: what the teacher saved about a language they learn, one for each. */
  learning: z.array(LearningNews).optional(),
  /** Replies: why the reply ended early. */
  error: z.string().optional(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

export const Chat = z.object({
  id: z.string(),
  title: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  messages: z.array(ChatMessage),
  pathway: Pathway.optional(),
});
export type Chat = z.infer<typeof Chat>;
/** What someone ever did in their chats, deleted ones too: messages sent, and which of them answered a question. */
export type Totals = { sent: number; answered: number };
export type ChatSummary = Omit<Chat, "messages" | "pathway"> & { messages: number; pathway?: PathwaySummary };

/**
 * One line of a streamed reply (NDJSON), in this order: chat (its id, new or
 * existing), heard if the message had speech with it, checked if it answered something to write, text and tool events, a question if the reply ends with one, an
 * error if it failed, and done.
 */
export const ChatEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("chat"), id: z.string(), title: z.string() }),
  /** Speech was sent and is stored with the message, whatever comes of the reply. */
  z.object({ type: z.literal("heard") }),
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("tool"), name: z.string(), label: z.string().optional(), detail: z.string().optional() }),
  z.object({ type: z.literal("question"), question: Question }),
  /** The chat's pathway as it is now. `map` as on a message, when its shape changed. */
  z.object({ type: z.literal("pathway"), pathway: Pathway, map: z.string().optional() }),
  InteractiveEvent,
  DiagramEvent,
  SketchEvent,
  CalculatorEvent,
  BoardEvent,
  z.object({ type: z.literal("added"), added: Added }),
  LookupEvent,
  /** What the app made of the answer that was just sent, before the teacher says anything. */
  z.object({ type: z.literal("checked"), answer: Answer }),
  /** A language was saved, changed, stopped or declined. The newest of a language counts. */
  z.object({ type: z.literal("learning"), learning: LearningNews }),
  /** Words that are new or stand differently now. */
  z.object({ type: z.literal("words"), lang: SpeechLanguage, words: z.array(WordView) }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.literal("done"), messageId: z.string().nullish(), usd: z.number().optional(), model: z.string().optional() }),
]);
export type ChatEvent = z.infer<typeof ChatEvent>;

/** The most colours of its own that a drawing is sent with. */
export const MAX_CUSTOM = 40;
/** A drawing or a plot on its way to the server, with the plot that goes beside a drawing. */
export type DrawingTurn = SentTurn & { plot?: SentTurn };
type SentTurn = {
  kind?: "plot";
  /** Its picture, a PNG, base64-encoded. */
  images: [{ data: string }];
  text?: string;
  /** What can be opened again, a JSON array, gzipped and base64-encoded: the marks of a drawing, or one plot. */
  scene?: string;
  accent?: string;
  custom?: string[];
  photo?: true;
};

/** What the browser sends for a turn. Without a chatId it starts a chat. */
export type ChatTurn = {
  chatId?: string;
  /** Sent during a voice conversation, in which the reply is read aloud: whether it was said or typed. */
  aloud?: "spoken" | "typed";
  drawing?: DrawingTurn;
  /** What is on the graphing calculator, sent or not. */
  calculator?: CalculatorTurn;
  /** What is on the whiteboard, beside its picture or without it. */
  board?: BoardTurn;
  /** What was changed on the two since the last message, and what was said meanwhile. */
  timeline?: Timeline;
  /** Pictures of what stood there meanwhile. */
  moments?: Moment[];
  /** Files that were uploaded before (app/v2/chats/attach). The name is for a new chat's title. */
  files?: { id: string; name: string }[];
  /** How the interactive pages used since the last turn were left. */
  interactives?: UsedInteractive[];
} & Partial<Mind> & (
  /** `jump`: the pathway piece the person chose on the map. */
  | { text: string; attachments?: string[]; jump?: string }
  /** The teacher opens the review that this chat is. */
  | { text: ""; opens: true }
  | { answer: Answer }
);

/** A short-lived pass to the chat endpoint, which can't see the session cookie. */
export type ChatGrant = { url: string; token: string; expires: number };
