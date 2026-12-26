// A formula that has been set: letters of the handwriting in their places, and
// strokes of its pen. It is finished, so it can be stored and drawn later
// without a typesetter (cloud/SKETCHES.md, "Maths").
import { z } from "zod";

/** Letters: code, x, y, size and so on, all in one list. */
const Letters = z.array(z.number()).max(4 * 600).refine((l) => l.length % 4 === 0);
/** Only what a path is made of, so nothing else can get into a picture. */
const Path = z.string().max(40_000).regex(/^[MLHVCSQZ\d\s.,-]*$/i);
/** How thick the pen is, and where it goes. */
const Strokes = z.array(z.tuple([z.number().min(0).max(500), Path])).max(40);

/**
 * From its left, on the foot of the line, y downwards. Lengths are in
 * thousandths of the size of the text around it.
 */
export const Formula = z.object({
  w: z.number().min(0).max(200_000),
  up: z.number().max(200_000),
  down: z.number().max(200_000),
  letters: Letters.optional(),
  bold: Letters.optional(),
  strokes: Strokes.optional(),
  /** Outlines of letters that the handwriting hasn't, and how much thicker they get. */
  shapes: Strokes.optional(),
});
export type Formula = z.infer<typeof Formula>;
