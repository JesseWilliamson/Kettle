// The colours of drawings. A drawing stores names ("$ink", "$red"), and each
// name takes its colour from the site's current theme when it is shown, so
// old and new drawings follow the theme and the accent colour alike.
// The drawing engine in vendor/excalidraw paints through paint().
//
// There are no colours outside this list. A picture that was sent is dark on
// white, and is shown on other pages by finding each pixel's colour here
// (recolor.ts): a colour somebody mixed would have no counterpart in the other
// theme, and would be taken for its neighbour in the list.

/** Every colour at its full strength. `$accent` is the person's accent colour. */
export const STROKES = [
  "$ink", "$accent", "$brown", "$red", "$pink", "$grape", "$purple", "$blue", "$cyan", "$teal", "$green", "$yellow", "$orange",
] as const;
export type Stroke = (typeof STROKES)[number];
/** The paper itself, to cover something with. */
export const SURFACE = "$surface";
export const TRANSPARENT = "transparent";

export type Look = { dark: boolean; accent: string; surface?: string };
export const LIGHT_SURFACE = "#ffffff";
export const DARK_SURFACE = "#1c1c1c";

// Each is legible on the surface, and in the light ones no two point the same
// way from white, which is how recolor.ts tells them apart.
const LIGHT = {
  $ink: "#1d1d1f", $brown: "#855043", $red: "#c62828", $pink: "#cf2a86", $grape: "#a62bb5", $purple: "#7b3fc4", $blue: "#1767b8",
  $cyan: "#0b7f95", $teal: "#0a8069", $green: "#1d7a3e", $yellow: "#9a8200", $orange: "#b45f06",
};
const DARK = {
  $ink: "#e6e6e6", $brown: "#cfa08d", $red: "#ff7b72", $pink: "#fb8fc4", $grape: "#e39af2", $purple: "#bb9cf5", $blue: "#6cb2f7",
  $cyan: "#5cc8dc", $teal: "#4fd0b8", $green: "#67d08f", $yellow: "#e6d95a", $orange: "#e8b64c",
};

/** How much of the colour is in each of its shades; the rest is paper. The name is the colour's with this after it. */
export const SHADES = { "-faint": 0.12, "-soft": 0.24, "-half": 0.48, "-strong": 0.74, "": 1 } as const;
export type Shade = keyof typeof SHADES;
/** "$red-soft" is ["$red", "-soft"]. */
export const parts = (color: string): [string, Shade] => {
  const at = color.indexOf("-");
  return at < 0 ? [color, ""] : [color.slice(0, at), color.slice(at) as Shade];
};

type Rgb = [number, number, number];
export function rgb(hex: string): Rgb | null {
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])[0-9a-f]?$/i.exec(hex);
  const full = short ? `#${short.slice(1).map((c) => c + c).join("")}` : hex;
  const pairs = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i.exec(full);
  return pairs ? [parseInt(pairs[1], 16), parseInt(pairs[2], 16), parseInt(pairs[3], 16)] : null;
}
const hex = (color: Rgb) => `#${color.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
export const mix = (a: string, b: string, share: number) => {
  const [from, to] = [rgb(b) ?? [0, 0, 0], rgb(a) ?? [0, 0, 0]];
  return hex(from.map((v, i) => v + (to[i] - v) * share) as Rgb);
};

const luminance = (color: string) =>
  (rgb(color) ?? [0, 0, 0])
    .map((v) => v / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

/** The accent, moved towards black or white until a line in it can be read. */
export function legible(accent: string, surface: string, least = 3.2) {
  const towards = luminance(surface) > 0.4 ? "#000000" : "#ffffff";
  let color = rgb(accent) ? accent : "#339cff";
  for (let step = 0; step < 20 && contrast(color, surface) < least; step++) color = mix(towards, color, 0.08);
  return color;
}

/** Every name's colour in one look. */
export function colors({ dark, accent, surface = dark ? DARK_SURFACE : LIGHT_SURFACE }: Look): Record<string, string> {
  const strokes: Record<string, string> = { ...(dark ? DARK : LIGHT), $accent: legible(accent, surface) };
  const all: Record<string, string> = { ...strokes, $surface: surface };
  for (const [name, color] of Object.entries(strokes))
    for (const [shade, share] of Object.entries(SHADES)) if (shade) all[name + shade] = mix(color, surface, share);
  all.$select = strokes.$accent;
  all["$select-soft"] = `${strokes.$accent}40`;
  all.$grid = mix(strokes.$ink, surface, 0.08);
  all["$grid-bold"] = mix(strokes.$ink, surface, 0.14);
  return all;
}

// --- what the engine paints with -------------------------------------------------

let current = colors({ dark: false, accent: "#339cff" });
let version = 0;
const repaints = new Set<() => void>();

/** The colour behind a name; anything else is a colour already. */
export const paint = (color: string) => (color[0] === "$" ? (current[color] ?? current.$ink) : color);
/** Changes when the colours do: what was drawn before is out of date. */
export const paintVersion = () => version;
export const onPaint = (repaint: () => void) => {
  repaints.add(repaint);
  return () => repaints.delete(repaint);
};
export function setColors(next: Record<string, string>) {
  if (Object.keys(next).every((name) => next[name] === current[name])) return false;
  current = next;
  version++;
  for (const repaint of repaints) repaint();
  return true;
}
/** Paint with other colours for as long as `draw` runs. */
export function withColors<T>(next: Record<string, string>, draw: () => T): T {
  const before = current;
  current = next;
  try {
    return draw();
  } finally {
    current = before;
  }
}

// --- drawings made before colours had names --------------------------------------

/** The strokes and fills of the old palette, by the name they have now. */
export const OLD_STROKES: Record<string, Stroke> = {
  "#1e1e1e": "$ink", "#1971c2": "$accent", "#e03131": "$red", "#f08c00": "$orange", "#2f9e44": "$green", "#6741d9": "$purple",
};
export const OLD_FILLS: Record<string, string> = {
  "#e9ecef": "$ink-soft", "#a5d8ff": "$accent-soft", "#ffc9c9": "$red-soft", "#ffec99": "$orange-soft", "#b2f2bb": "$green-soft", "#d0bfff": "$purple-soft",
};

function byHue(color: string): Stroke {
  const channels = rgb(color);
  if (!channels) return "$ink";
  const [r, g, b] = channels;
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (max - min < 24) return "$ink";
  const hue = (60 * (max === r ? (g - b) / (max - min) + 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4)) % 360;
  if (hue < 18 || hue >= 320) return "$red";
  if (hue < 68) return "$orange";
  if (hue < 172) return "$green";
  return hue < 246 ? "$accent" : "$purple";
}
/** Whether it is a colour a drawing can have. */
export const known = (color: string) => color[0] === "$" && color in current;
export const strokeName = (color: string) =>
  color === TRANSPARENT || known(color) ? color : (OLD_STROKES[color.toLowerCase()] ?? byHue(color));
export function fillName(color: string) {
  if (color === TRANSPARENT || known(color)) return color;
  if (color.toLowerCase() === "#ffffff") return "$surface";
  return OLD_FILLS[color.toLowerCase()] ?? `${byHue(color)}-soft`;
}
