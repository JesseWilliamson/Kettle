// Sketches: still pictures in a reply, in the hand of the drawing pad
// (cloud/SKETCHES.md). The server lays one out from the teacher's few lines and
// stores the result, so the browser only paints it and an old one never changes.
import { z } from "zod";
import { Formula } from "@/lib/maths/formula";

/** A name in lib/draw/palette.ts, so that it follows the theme and the accent. */
const Color = z.string().regex(/^\$[a-z]+(-[a-z]+)?$/);
export const HEADS = ["arrow", "bar", "circle", "triangle", "triangle_outline", "diamond", "diamond_outline", "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many"] as const;
const Head = z.enum(HEADS).nullable();
export type Head = z.infer<typeof Head>;
const look = { color: Color, width: z.number().optional(), dash: z.enum(["dashed", "dotted"]).optional(), fill: Color.optional() };
const box = { x: z.number(), y: z.number(), w: z.number(), h: z.number() };

export const Mark = z.discriminatedUnion("type", [
  z.object({ type: z.literal("rect"), ...box, round: z.boolean().optional(), ...look }),
  z.object({ type: z.literal("ellipse"), ...box, ...look }),
  /** Points as x, y, x, y…; `curve` goes through them smoothly. */
  z.object({ type: z.literal("path"), points: z.array(z.number()), close: z.boolean().optional(), curve: z.boolean().optional(), ends: z.tuple([Head, Head]).optional(), ...look }),
  /** Centred on x, y. `turn` in degrees. */
  z.object({ type: z.literal("text"), x: z.number(), y: z.number(), text: z.string(), size: z.number(), turn: z.number().optional(), color: Color }),
  /** A set formula, its box centred on x, y. Its own lengths are in thousandths of `size`. */
  z.object({ type: z.literal("maths"), x: z.number(), y: z.number(), size: z.number(), turn: z.number().optional(), color: Color, ...Formula.shape }),
]);
export type Mark = z.infer<typeof Mark>;

export const Picture = z.object({ w: z.number(), h: z.number(), marks: z.array(Mark) });
export type Picture = z.infer<typeof Picture>;

/** Made smaller than this, its words are hard to read: it scrolls sideways instead. */
export const LEAST_SCALE = 0.68;
/** Which of its two layouts a sketch is shown in, where there is this much room. */
export const layoutIn = (width: number, wide: Picture) => (width / wide.w >= 0.85 ? "wide" : "narrow");

/** On a stored reply. */
export const SketchRef = z.object({
  id: z.string().regex(/^s_[0-9A-Za-z]{12}$/),
  version: z.number(),
  /** What it shows, for someone who can't see it. */
  alt: z.string(),
  /** What the teacher wrote, to change it later. Stays on the server. */
  source: z.string().optional(),
  /** For a reply on a computer, and for a phone. */
  wide: Picture,
  narrow: Picture,
});
export type SketchRef = z.infer<typeof SketchRef>;
/** A finished sketch, ready to show; or, before that, that one is being drawn. */
export const SketchEvent = z.object({ type: z.literal("sketch"), ref: SketchRef.optional() });
