// Colours that formulas give: rgb(255, 0, 0) and hsv(0, 1, 1), as #rrggbb.
import { whole, type Figure, type Num, type Scope } from "./compile";

const MOST = 2000;

/** One, or as many as its shortest list. What isn't a number is none of that colour. */
export function hexes({ figure, of }: Figure, scope: Scope): string[] {
  const parts = of.map((v) => (v.k === "list" ? whole(v, scope) : (v as Num).run(scope)));
  const count = Math.min(MOST, ...parts.flatMap((p) => (typeof p === "number" ? [] : [p.length])));
  const some = parts.some((p) => typeof p !== "number") ? count : 1;
  return Array.from({ length: some }, (_, i) => {
    const [a, b, c] = parts.map((p) => (typeof p === "number" ? p : p[i])).map((v) => (Number.isFinite(v) ? v : 0));
    return "#" + (figure === "hsv" ? fromHsv(a, b, c) : [a, b, c]).map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("");
  });
}
/** The hue in degrees, the other two from 0 to 1. */
function fromHsv(h: number, s: number, v: number) {
  const [strong, bright] = [s, v].map((x) => Math.min(1, Math.max(0, x)));
  return [5, 3, 1].map((n) => {
    const k = (n + (((h % 360) + 360) % 360) / 60) % 6;
    return 255 * (bright - bright * strong * Math.max(0, Math.min(k, 4 - k, 1)));
  });
}
