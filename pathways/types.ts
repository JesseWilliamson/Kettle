// The shapes a pathway takes: as stored, as the app sees it, and as evidence.
// Shared by the server modules here and the app's components.

export type PieceState = "new" | "working" | "shown";
export type Mark = "known" | "skipped";

export type Piece = {
  /** A slug Claude chose once; it never changes. */
  id: string;
  title: string;
  /** What they will be able to do or explain, in one line. */
  goal: string;
  /** Ids of the pieces this one builds on. */
  needs: string[];
  state: PieceState;
  /** The user's own word, kept apart from what they have shown. */
  mark?: Mark;
  /** Shown pieces: what in their answers showed it, written for them. */
  because?: string;
  /** Propositions in their graph that belong to this piece. */
  propositions?: string[];
  /** The piece this one was split from. */
  partOf?: string;
  partOfTitle?: string;
};
/** As stored, with bookkeeping that never leaves the server. */
export type StoredPiece = Piece & {
  /** The message whose question showed it. */
  from?: string;
  /** A reopened piece: the question that no longer counts. */
  spent?: string;
};
export type StoredPathway = { topic: string; pieces: StoredPiece[]; current: string | null };

/** As the app sees it. */
export type Pathway = {
  topic: string;
  /** Pieces shown, of those not skipped. */
  shown: number;
  total: number;
  /** The piece being worked on, unless it is finished or set aside. */
  current: string | null;
  /** The piece that makes sense next. */
  next: string | null;
  /** In an order where each piece follows what it builds on. */
  pieces: Piece[];
};
/** For the chat list. */
export type PathwaySummary = { topic: string; shown: number; total: number; at?: string };

/** One answered question in the chat, oldest first. */
export type Evidence = {
  /** Id of the message that asked. */
  question: string;
  /** The piece it was about, if any. */
  piece?: string;
  /** Whether the answer could show understanding at all, by the graph's rule. */
  counts: boolean;
};
