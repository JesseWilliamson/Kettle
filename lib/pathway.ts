// What the map and its lists say about a piece. No DOM and no React.
import type { Pathway, Piece } from "./schema/pathway";

export type Status = "new" | "working" | "current" | "shown" | "known" | "skipped";

export function statusOf(piece: Piece, pathway: Pathway): Status {
  if (piece.state === "shown") return "shown";
  if (piece.mark) return piece.mark;
  if (piece.id === pathway.current) return "current";
  return piece.state === "working" ? "working" : "new";
}
export const statusWords: Record<Status, string> = {
  new: "Not started",
  working: "Started",
  current: "Working on it",
  shown: "Shown",
  known: "You said you know this",
  skipped: "Skipped",
};
export const isDone = (piece: Piece) => piece.state === "shown" || !!piece.mark;
const titles = (pieces: Piece[]) => pieces.map((p) => p.title);
/** "A", "A and B", "A, B and C" */
export function joined(words: string[]) {
  return words.length > 1 ? words.slice(0, -1).join(", ") + " and " + words.at(-1) : (words[0] ?? "");
}
export const needsOf = (piece: Piece, pathway: Pathway) =>
  piece.needs.map((id) => pathway.pieces.find((p) => p.id === id)).filter((p): p is Piece => !!p);
export const leadsTo = (piece: Piece, pathway: Pathway) => pathway.pieces.filter((p) => p.needs.includes(piece.id));
export const missingFor = (piece: Piece, pathway: Pathway) => needsOf(piece, pathway).filter((p) => !isDone(p));

/** Everything the map shows about a piece, for a screen reader. */
export function describe(piece: Piece, pathway: Pathway) {
  const needs = needsOf(piece, pathway);
  return piece.title + ". " + statusWords[statusOf(piece, pathway)] + "." + (needs.length ? " Builds on " + joined(titles(needs)) + "." : "");
}
export const progressText = (pathway: { shown: number; total: number }) => pathway.shown + " of " + pathway.total + " shown";

/**
 * Propositions that belong to a piece: the ones it was mapped with, and the
 * ones its questions put in the graph. asked maps a question's message id to
 * the piece it was about.
 */
export function relatedTo<T extends { id: string; provenance: { source: string; messageId?: string }[] }>(
  piece: Piece,
  chatId: string,
  asked: Map<string, string>,
  nodes: T[],
): T[] {
  const mapped = new Set(piece.propositions);
  const source = "chat:" + chatId;
  const about = (messageId?: string) => {
    const id = messageId && asked.get(messageId);
    return !!id && (id === piece.id || id === piece.partOf);
  };
  return nodes.filter((n) => mapped.has(n.id) || n.provenance.some((p) => p.source === source && about(p.messageId)));
}
