// Numbers as they are written on the plot and in its rows.

const RAISED: Record<string, string> = { "-": "⁻", 0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹" };

/** Rounded to this many digits, without zeros at the end: 0.5, −3, 1.2 × 10⁹. */
export function written(v: number, digits = 6): string {
  if (Number.isNaN(v)) return "undefined";
  if (Math.abs(v) === Infinity) return v > 0 ? "∞" : "−∞";
  if (!v) return "0";
  const size = Math.floor(Math.log10(Math.abs(v)));
  if (size >= Math.max(digits, 9) || size < -5) {
    const [times, power] = v.toExponential(Math.min(digits, 6) - 1).split("e");
    return `${minus(String(Number(times)))} × 10${[...String(Number(power))].map((c) => RAISED[c]).join("")}`;
  }
  return minus(String(Number(v.toPrecision(digits))));
}
export const minus = (text: string) => text.replace("-", "−");

/** As LaTeX, to be put in a row. */
export function latexOf(v: number, digits = 12): string {
  if (!v || !Number.isFinite(v)) return "0";
  const [times, power] = v.toExponential(digits - 1).split("e");
  if (Number(power) >= 12 || Number(power) < -7) return `${Number(times)}\\cdot10^{${Number(power)}}`;
  return Number(v.toPrecision(digits)).toLocaleString("en", { useGrouping: false, maximumFractionDigits: 20 });
}

/** The step between lines about `least` apart that reads well: 1, 2 or 5 times a power of ten. `minor` is the number of parts in it. */
export function niceStep(least: number): { step: number; minor: number } {
  const power = 10 ** Math.floor(Math.log10(least));
  const times = least / power;
  if (times <= 1) return { step: power, minor: 5 };
  if (times <= 2) return { step: 2 * power, minor: 4 };
  if (times <= 5) return { step: 5 * power, minor: 5 };
  return { step: 10 * power, minor: 5 };
}
/** A number moved to the nearest that reads well where a pixel is this wide: dragging gives 1.25, not 1.2487. */
export function snapped(v: number, pixel: number) {
  const step = 10 ** Math.floor(Math.log10(Math.max(pixel, 1e-300) * 4));
  return Number((Math.round(v / step) * step).toPrecision(12));
}
