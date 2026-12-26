// Notes the person writes in Fillament. Files they import are sources
// (graph.ts); the Library shows both.
import { z } from "zod";

export const NoteId = z.string().regex(/^note_[0-9A-Za-z]{12}$/);
/** The longest note, in characters. */
export const noteLimit = 500_000;
export const titleLimit = 200;

export const Note = z.object({
  id: NoteId,
  /** May be empty. */
  title: z.string(),
  /** Markdown. */
  text: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Goes up with every change; a save names the one it started from. */
  rev: z.number(),
});
export type Note = z.infer<typeof Note>;

export const NoteSummary = z.object({
  id: NoteId,
  /** The title, or the note's first words, or "Untitled". */
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  chars: z.number(),
});
export type NoteSummary = z.infer<typeof NoteSummary>;

/** `rev` is the version these words were changed from, 0 for a new note. */
export const NoteSave = z.object({
  id: NoteId,
  title: z.string().max(titleLimit),
  text: z.string().max(noteLimit),
  rev: z.number().int().nonnegative(),
});
export type NoteSave = z.infer<typeof NoteSave>;

/** What a list calls a note. */
export function noteName({ title, text }: { title: string; text: string }) {
  const named = title.replace(/\s+/g, " ").trim();
  if (named) return named;
  const first = text.slice(0, 2000).split("\n").find((line) => /[\p{L}\p{N}]/u.test(line)) ?? "";
  const words = first.replace(/^[\s#>*+-]+/, "").replace(/\s+/g, " ").trim();
  return (words.length > 60 ? words.slice(0, 59).replace(/[\ud800-\udbff]$/, "").trimEnd() + "…" : words) || "Untitled";
}
