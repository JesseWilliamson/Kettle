// A learning pathway as both sides see it (cloud/PATHWAYS.md): a broad topic as
// a small graph of pieces with prerequisites. What the server keeps on top of
// this is in lib/server/pathways.ts.
import { z } from "zod";

export const Mark = z.enum(["known", "skipped"]);
export type Mark = z.infer<typeof Mark>;

export const Piece = z.object({
  /** A slug that never changes. */
  id: z.string(),
  title: z.string(),
  /** What they will be able to do or explain, in one line. */
  goal: z.string(),
  /** Ids of the pieces this one builds on. */
  needs: z.array(z.string()),
  state: z.enum(["new", "working", "shown"]),
  /** The person's own word, kept apart from what they have shown. */
  mark: Mark.optional(),
  /** Shown pieces: what in their answers showed it, written for them. */
  because: z.string().optional(),
  /** Propositions in their graph that belong to this piece. */
  propositions: z.array(z.string()).optional(),
  /** The piece this one was split from. */
  partOf: z.string().optional(),
  partOfTitle: z.string().optional(),
});
export type Piece = z.infer<typeof Piece>;

export const Pathway = z.object({
  topic: z.string(),
  /** Pieces shown, of those not skipped. */
  shown: z.number(),
  total: z.number(),
  /** The piece being worked on, unless it is finished or set aside. */
  current: z.string().nullable(),
  /** The piece that makes sense next. */
  next: z.string().nullable(),
  /** In an order where each piece follows what it builds on. */
  pieces: z.array(Piece),
});
export type Pathway = z.infer<typeof Pathway>;
/** For the chat list. */
export type PathwaySummary = Pick<Pathway, "topic" | "shown" | "total">;

/** How a message's `map` begins in the reply that started the pathway. */
export const MAPPED_OUT = "Mapped out ";
