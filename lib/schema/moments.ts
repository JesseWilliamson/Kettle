// Pictures of what stood on the whiteboard and the calculator before something was
// said aloud. The page makes them (lib/timeline/shoot.ts), and they go with one
// message, for its reply alone (lib/server/moments.ts).
import { z } from "zod";
import { At } from "./timeline";

/** How much of it goes along, as chosen in Settings. */
export const FIDELITIES = ["off", "few", "usual", "detailed"] as const;
export const Fidelity = z.enum(FIDELITIES);
export type Fidelity = z.infer<typeof Fidelity>;

export type Level = {
  /** The most pictures with a message. */
  most: number;
  /** What was there when a sentence began, and one at least so often in steady work, in milliseconds. */
  steps: boolean;
  every: number;
  /** The most that one picture costs, at a token for 28 × 28 pixels. */
  tokens: number;
  /** How high a capital letter is in it, in pixels. Below 16 handwriting gets hard to read. */
  letters: number;
  /** How large a picture of the calculator is, where 1 has 200,000 pixels. */
  plot: number;
};
export const LEVELS: Record<Exclude<Fidelity, "off">, Level> = {
  few: { most: 3, steps: false, every: Infinity, tokens: 300, letters: 18, plot: 0.7 },
  usual: { most: 8, steps: true, every: 12_000, tokens: 400, letters: 20, plot: 0.7 },
  detailed: { most: 16, steps: true, every: 5_000, tokens: 800, letters: 28, plot: 1 },
};

/** The longest side of a picture, in pixels. */
export const MOST_SIDE = 1200;
/** In characters: of one picture, 96 KB, and of all that go with a message. */
export const MOST_IMAGE = 130_000;
export const MOST_IMAGES = 600_000;

const n = z.number().min(-1e7).max(1e7);
export const Moment = z.object({
  /** Until when it looked like this. */
  at: At,
  on: z.enum(["board", "plot"]),
  /** The next change took away or altered something in it. */
  lost: z.literal(true).optional(),
  /** Or else it moved something in it, or the calculator's view. */
  moved: z.literal(true).optional(),
  /** What it shows of the whiteboard, in the board's own units: x, y, width and height. */
  part: z.tuple([n, n, n.positive(), n.positive()]).optional(),
  /** A PNG in base64. */
  image: z.string().max(MOST_IMAGE),
});
export type Moment = z.infer<typeof Moment>;
export const Moments = z.array(Moment).max(16);
