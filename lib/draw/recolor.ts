import { colors, customIn, OLD_STROKES, rgb, STROKES } from "./palette";

/** What a picture was painted with, beside the colours of the list. */
export type Made = { accent?: string; custom?: string[]; /** With a photo on it, whose colours stay. */ photo?: true };

/**
 * Repaints a picture of a drawing, made in the light colours on white, with
 * other colours on another surface. Every pixel is some share of one stroke
 * colour over white: that share is laid over the new surface in the new
 * colour. Shades, and marks that let the paper through, are a share of their
 * colour too, so they follow.
 */
export function recolor(
  pixels: Uint8ClampedArray,
  /** The accent colour it was made with, which drawings from before colours had names don't have, and its own colours. */
  { accent, custom = [] }: Made,
  to: Record<string, string>,
  [r0, g0, b0]: readonly [number, number, number],
  /** How often it is laid down: more than once makes thin lines stronger. */
  coats = 1,
) {
  const now = accent ? colors({ dark: false, accent }) : undefined;
  // The accent first: it wins over a colour of the list that is the same.
  const made = now ? ["$accent", ...STROKES].map((name) => [now[name], name]) : Object.entries(OLD_STROKES);
  made.push(...custom.map((name) => [name.slice(1), name]));
  const pairs = made.map(([color, name]) => {
    const [r, g, b] = rgb(color)!;
    // From white towards the colour.
    const [x, y, z] = [255 - r, 255 - g, 255 - b];
    return { x, y, z, length: Math.hypot(x, y, z), ink: rgb(to[name] ?? customIn(name, to))! };
  });
  const known = new Map<number, number>();
  for (let i = 0; i < pixels.length; i += 4) {
    const seen = (pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2];
    let next = known.get(seen);
    if (next === undefined) {
      const [x, y, z] = [255 - pixels[i], 255 - pixels[i + 1], 255 - pixels[i + 2]];
      let best = pairs[0];
      let along = -1;
      for (const pair of pairs) {
        const dot = (x * pair.x + y * pair.y + z * pair.z) / pair.length;
        if (dot > along) [best, along] = [pair, dot];
      }
      const share = 1 - (1 - Math.min(1, along / best.length)) ** coats;
      const [r, g, b] = [r0, g0, b0].map((v, k) => Math.round(v + (best.ink[k] - v) * share));
      next = (r << 16) | (g << 8) | b;
      known.set(seen, next);
    }
    pixels[i] = next >> 16;
    pixels[i + 1] = (next >> 8) & 255;
    pixels[i + 2] = next & 255;
    pixels[i + 3] = 255;
  }
}
