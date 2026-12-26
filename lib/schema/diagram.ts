// Interactive diagrams (cloud/DIAGRAMS.md): data that the teacher writes and
// the app draws. This is the checked form that is stored on a reply;
// lib/diagram/check.ts makes it from the teacher's call. Everything in it is
// sent to the browser, so nothing in it is secret.
import { z } from "zod";

/** An expression, as text. */
const Expr = z.string();
export const COLORS = ["ink", "accent", "muted", "green", "amber", "red"] as const;
export const Color = z.enum(COLORS);
export type Color = z.infer<typeof Color>;

/** What the learner changes. A choice counts from 0, a switch is 0 or 1. */
export const Control = z.object({
  name: z.string(),
  kind: z.enum(["slider", "choice", "switch"]),
  /** Without one, only a point that is dragged changes it. */
  label: z.string().optional(),
  unit: z.string().optional(),
  min: z.number(),
  max: z.number(),
  step: z.number(),
  value: z.number(),
  options: z.array(z.string()).optional(),
  play: z.boolean().optional(),
});
export type Control = z.infer<typeof Control>;

/** A number worked out from others, or with `of` a function of that variable. */
export const Value = z.object({ name: z.string(), of: z.string().optional(), expr: Expr, edit: z.boolean().optional() });
export type Value = z.infer<typeof Value>;

/** A place: a point's name, or x and y. */
export const Place = z.union([z.string(), z.tuple([Expr, Expr])]);
export type Place = z.infer<typeof Place>;

export const Point = z.object({
  name: z.string(),
  at: z.tuple([Expr, Expr]),
  /** The one or two controls that dragging it changes. */
  drag: z.array(z.string()).optional(),
  dot: z.boolean().optional(),
  label: z.string().optional(),
  color: Color.optional(),
  show: Expr.optional(),
});
export type Point = z.infer<typeof Point>;

const look = {
  label: z.string().optional(),
  color: Color.optional(),
  dashed: z.boolean().optional(),
  fill: z.boolean().optional(),
  show: Expr.optional(),
  /** Drawn once for each whole number from the first to the last. */
  repeat: z.tuple([z.string(), Expr, Expr]).optional(),
};
export const Shape = z.discriminatedUnion("type", [
  z.object({ type: z.literal("line"), points: z.array(Place), arrow: z.boolean().optional(), extend: z.boolean().optional(), ...look }),
  z.object({ type: z.literal("polygon"), points: z.array(Place), ...look }),
  z.object({ type: z.literal("rect"), from: Place, to: Place, ...look }),
  z.object({ type: z.literal("circle"), center: Place, r: Expr, ...look }),
  /** Angles in radians, anticlockwise. */
  z.object({ type: z.literal("arc"), center: Place, r: Expr, from: Expr, to: Expr, ...look }),
  z.object({ type: z.literal("angle"), points: z.array(Place), ...look }),
  z.object({ type: z.literal("curve"), of: z.string(), from: Expr.optional(), to: Expr.optional(), x: Expr.optional(), y: Expr, ...look }),
  z.object({ type: z.literal("text"), at: Place, ...look }),
]);
export type Shape = z.infer<typeof Shape>;

export const Diagram = z.object({
  /** What it shows, for someone who can't see it. */
  alt: z.string(),
  controls: z.array(Control),
  values: z.array(Value),
  points: z.array(Point),
  shapes: z.array(Shape),
  notes: z.array(z.object({ text: z.string(), show: Expr.optional() })),
  view: z.object({
    x: z.tuple([Expr, Expr]).optional(),
    y: z.tuple([Expr, Expr]).optional(),
    axes: z.boolean().optional(),
    grid: z.boolean().optional(),
    equal: z.boolean().optional(),
    xlabel: z.string().optional(),
    ylabel: z.string().optional(),
  }),
});
export type Diagram = z.infer<typeof Diagram>;

/** On a stored reply. */
export const DiagramRef = z.object({ id: z.string().regex(/^d_[0-9A-Za-z]{12}$/), version: z.number(), title: z.string(), diagram: Diagram });
export type DiagramRef = z.infer<typeof DiagramRef>;
/** A finished diagram, ready to show; or, before that, that one is being drawn. */
export const DiagramEvent = z.object({ type: z.literal("diagram"), ref: DiagramRef.optional() });
