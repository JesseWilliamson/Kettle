// Notes, written here or imported as files: both are the same (cloud/NOTES.md).
import { z } from "zod";
import { splitFront } from "../editor/front";
import { Source } from "./graph";

/** note_… was written here. src_… was imported, and is made from its path. */
export const NoteId = z.string().regex(/^(?:note_[0-9A-Za-z]{12}|src_[0-9a-f]{16})$/);
export const isImported = (id: string) => id.startsWith("src_");
/** How the graph names a note as the place where something came up. */
export const noteOrigin = (id: string) => (isImported(id) ? "src:" : "note:") + id;
/** The longest note, in characters. */
export const noteLimit = 2_000_000;
export const titleLimit = 200;

/** The file a note was imported from. */
export const NoteFile = z.object({
  /** Relative, such as Maths/Primes.md. */
  path: z.string(),
  importedAt: z.string(),
  /** SHA-256 of the text that was imported. When the note's is another, it was edited here since. */
  hash: z.string(),
  pdf: Source.shape.pdf,
});
export type NoteFile = z.infer<typeof NoteFile>;

/** How a note was: last changed `at`, replaced at `until`. Its text is asked for by `rev`. */
export const NoteVersion = z.object({ rev: z.number(), at: z.string(), until: z.string(), chars: z.number() });
export type NoteVersion = z.infer<typeof NoteVersion>;

export const Note = z.object({
  id: NoteId,
  /** May be empty. */
  title: z.string(),
  /** Markdown, in the forms that cloud/NOTES.md lists. */
  text: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Goes up with every change; a save names the one it started from. */
  rev: z.number(),
  file: NoteFile.optional(),
  /** Earlier versions that are kept, newest first. */
  versions: z.array(NoteVersion).optional(),
  /** It is a row of this database, which has its title and its properties. */
  database: z.string().optional(),
});
export type Note = z.infer<typeof Note>;

export const NoteSummary = z.object({
  id: NoteId,
  /** The title, or the note's first words, or "Untitled". */
  name: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  chars: z.number(),
  /** An emoji. */
  icon: z.string().optional(),
  /** Those among its properties and in its text, without #. */
  tags: z.array(z.string()).optional(),
  /** What it links to or shows, as it is written there: an id or a name. */
  links: z.array(z.string()).optional(),
  /** Other names that lead to it: its aliases, and what it was called when others linked to it. */
  also: z.array(z.string()).optional(),
  /** Where it was imported from. */
  path: z.string().optional(),
  /** The database it is a row of. */
  database: z.string().optional(),
});
export type NoteSummary = z.infer<typeof NoteSummary>;

/** The note that a link leads to: by its id, its name, another name of it, or the path it was imported from. */
export function noteAt<N extends Pick<NoteSummary, "id" | "name" | "also" | "path">>(notes: N[], target: string): N | undefined {
  const to = target.split(/[|#]/)[0].trim().toLowerCase();
  if (!to) return;
  const bare = (path: string) => path.toLowerCase().replace(/\.[^./]+$/, "");
  return (
    notes.find((n) => n.id.toLowerCase() === to) ??
    notes.find((n) => n.name.toLowerCase() === to) ??
    notes.find((n) => n.also?.some((name) => name.toLowerCase() === to)) ??
    notes.find((n) => n.path && [n.path.toLowerCase(), bare(n.path)].some((path) => path === to || (to.includes("/") && path.endsWith("/" + to))))
  );
}
/** The other notes that link to this one or show it. */
export const linkedFrom = <N extends Pick<NoteSummary, "id" | "name" | "also" | "path" | "links">>(notes: N[], id: string): N[] =>
  notes.filter((n) => n.id !== id && n.links?.some((to) => noteAt(notes, to)?.id === id));

/** `rev` is the version these words were changed from, 0 for a new note. Tags, the icon and other properties are in the text (lib/editor/front.ts). */
export const NoteSave = z.object({
  id: NoteId,
  title: z.string().max(titleLimit),
  text: z.string().max(noteLimit),
  rev: z.number().int().nonnegative(),
  /** Keeps the version that this replaces, however short it lasted. */
  keep: z.boolean().optional(),
  /** With a new note: the database it is a row of. Its title is changed there from then on. */
  database: z.string().regex(/^db_[0-9A-Za-z]{12}$/).optional(),
});
export type NoteSave = z.infer<typeof NoteSave>;

/** What goes with a drawing's picture, so that it can be drawn on. `scene`: the elements as JSON, gzipped, in base64. */
export type NoteDrawing = { scene: string; accent?: string; custom?: string[]; text?: string };

/** The words in a line of Markdown, for a name. */
const words = (line: string) =>
  line
    .replace(/^[\s>]*(?:\[!\w+[^\]]*\][+-]?\s*)?/, "")
    .replace(/^\s*(?:#{1,6}\s+|(?:[-+*]|\d{1,9}[.)])\s+(?:\[[^\]]\]\s+)?)/, "")
    .replace(/!?\[\[(?:[^[\]|]*\|)?([^[\]]*)\]\]/g, "$1")
    .replace(/!?\[([^[\]]*)\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)*(?:\s+"[^"]*")?\)/g, "$1")
    .replace(/<\/?[a-z][^<>]*>/gi, "")
    .replace(/(\*\*|__|~~|==|`+)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(?<![\p{L}\p{N}*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\p{L}\p{N}*])/gu, "$1")
    .replace(/\s+/g, " ")
    .trim();
/** Lines that only show or mark something: a picture, a page of a PDF, a comment. */
const ASIDE = /^\s*(?:!\[.*|<!--.*|%%.*|\$\$|`{3,}.*|~{3,}.*|\[TOC\])\s*$/i;

/** What a list calls a note. */
export function noteName({ title, text }: { title: string; text: string }) {
  const named = title.replace(/\s+/g, " ").trim();
  if (named) return named;
  const lines = splitFront(text.slice(0, 20_000)).body.slice(0, 4000).split("\n");
  const first = lines.flatMap((line) => (ASIDE.test(line) ? [] : words(line))).find((line) => /[\p{L}\p{N}]/u.test(line)) ?? "";
  return (first.length > 60 ? first.slice(0, 59).replace(/[\ud800-\udbff]$/, "").trimEnd() + "…" : first) || "Untitled";
}
