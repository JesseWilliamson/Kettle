// What happened on the whiteboard and the calculator before a message, and when,
// with the times of the words where it was said. The server puts it in one
// short list for the teacher (lib/server/timeline.ts).
import { z } from "zod";

/** Milliseconds of the page's clock. */
export const At = z.number().int().min(0).max(1e14);
const id = z.string().min(1).max(60);
export const Change = z.object({
  at: At,
  /** When it ended: a stroke, or a stay of the pointer. */
  to: At.optional(),
  on: z.enum(["board", "plot"]),
  /** "read": what a small model made of the handwriting that came until then. */
  do: z.enum(["add", "change", "move", "remove", "point", "read"]),
  /** Elements of the board or rows of the calculator, or VIEW or SETTINGS. */
  ids: z.array(id).max(400),
  /** What it was before it changed or went, or what was read. */
  was: z.string().max(400).optional(),
  /** What it had become when the change ended, on the calculator. */
  now: z.string().max(400).optional(),
  /** Where the pointer was, or a thing before it was moved, in the units of the board or the calculator. */
  place: z.tuple([z.number(), z.number()]).optional(),
});
export type Change = z.infer<typeof Change>;
/** What of the calculator isn't a row: the part it shows, and degrees, axes and the like. */
export const VIEW = "view";
export const SETTINGS = "settings";
/** A word, or a few, and when it began. */
export const Word = z.object({ text: z.string().max(200), at: At });
export type Word = z.infer<typeof Word>;
export const Timeline = z.object({ changes: z.array(Change).max(1000).optional(), said: z.array(Word).max(5000).optional() });
export type Timeline = z.infer<typeof Timeline>;
