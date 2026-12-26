// The options somebody drew with last, remembered for the account. The pad
// still opens with the pen in hand: only its colour, width and the rest stay.
import { preferences } from "@/lib/account";
import { known, SURFACE, TRANSPARENT } from "./palette";

const OPTIONS = "draw:options";

/**
 * Each width for the pen and for lines, which look alike side by side. No two
 * are the same number, so a width says which of these it is.
 */
export const WIDTHS = [
  { name: "Thin", pen: 0.6, line: 1.25 },
  { name: "Medium", pen: 1, line: 2 },
  { name: "Thick", pen: 1.9, line: 4 },
];
export const levelOf = (width: number) => {
  const level = WIDTHS.findIndex((w) => w.pen === width || w.line === width);
  return level < 0 ? undefined : level;
};
/** The width of something drawn, which may be from before, when thick strokes were 2. */
export const widthOf = (mark: { type: string; strokeWidth: number }) =>
  levelOf(mark.type === "freedraw" && mark.strokeWidth === 2 ? 1.9 : mark.strokeWidth);

export const ARROWHEADS = [
  null, "arrow", "triangle", "triangle_outline", "circle", "circle_outline", "diamond", "diamond_outline", "bar",
  "crowfoot_one", "crowfoot_many", "crowfoot_one_or_many",
] as const;

const one = (...values: unknown[]) => (v: unknown) => values.includes(v);
const color = (v: unknown) => typeof v === "string" && (v === TRANSPARENT || v === SURFACE || (known(v) && !/^\$(select|grid)/.test(v)));
/** The engine's names for the options, each with what it may be. */
const allowed: Record<string, (value: unknown) => boolean> = {
  currentItemStrokeColor: (v) => color(v) && v !== TRANSPARENT,
  currentItemBackgroundColor: color,
  currentItemFillStyle: one("hachure", "cross-hatch", "solid"),
  currentItemStrokeWidth: one(...WIDTHS.map((w) => w.pen)),
  currentItemStrokeStyle: one("solid", "dashed", "dotted"),
  currentItemRoughness: one(0, 1, 2),
  currentItemOpacity: (v) => typeof v === "number" && v >= 10 && v <= 100,
  currentItemRoundness: one("round", "sharp"),
  currentItemArrowType: one("sharp", "round", "elbow"),
  currentItemStartArrowhead: one(...ARROWHEADS),
  currentItemEndArrowhead: one(...ARROWHEADS),
  currentItemFontFamily: one(5, 20, 8),
  currentItemFontSize: one(16, 20, 28, 36),
  currentItemTextAlign: one("left", "center", "right"),
  gridModeEnabled: one(true, false),
  objectsSnapModeEnabled: one(true, false),
};

// The five colours at hand, for lines and for fills.
export type Kind = "stroke" | "background";
export const PICKS: Record<Kind, string[]> = {
  stroke: ["$ink", "$accent", "$red", "$green", "$orange"],
  background: [TRANSPARENT, "$accent-soft", "$red-soft", "$green-soft", "$orange-soft"],
};
const keyOf = (kind: Kind) => "draw:picks:" + kind;
let picks: Partial<Record<Kind, string[]>> = {};
const changes = new Set<() => void>();
export const onPicks = (changed: () => void) => {
  changes.add(changed);
  return () => changes.delete(changed);
};
export function readPicks(kind: Kind): string[] {
  if (picks[kind]) return picks[kind];
  let own: unknown;
  try {
    own = JSON.parse(preferences.getItem(keyOf(kind)) ?? "null");
  } catch {}
  return (picks[kind] = Array.isArray(own) && own.length === 5 && own.every(color) ? own : PICKS[kind]);
}
export function keepPicks(kind: Kind, next: string[] = PICKS[kind]) {
  picks = { ...picks, [kind]: next };
  if (next === PICKS[kind]) preferences.removeItem(keyOf(kind));
  else preferences.setItem(keyOf(kind), JSON.stringify(next));
  changes.forEach((changed) => changed());
}
/** One more at this place. One that is there already moves, and the others make room. */
export function pinned(now: readonly string[], color: string, to: number) {
  const next = [...now];
  const from = next.indexOf(color);
  if (from < 0) next[to] = color;
  else next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

export type Options = Record<string, unknown>;
/** Only what is known and possible: they may be from another version. */
export const valid = (options: unknown): Options =>
  options && typeof options === "object"
    ? Object.fromEntries(Object.entries(options).filter(([name, value]) => Object.hasOwn(allowed, name) && allowed[name](value)))
    : {};

export function readOptions(): Options {
  try {
    return valid(JSON.parse(preferences.getItem(OPTIONS) ?? "{}"));
  } catch {
    return {};
  }
}
/** What of the canvas's state is to be remembered, as it is stored. */
export function optionsOf(state: object) {
  const now = state as Options;
  const level = levelOf(now.currentItemStrokeWidth as number);
  return JSON.stringify(valid({ ...now, currentItemStrokeWidth: level === undefined ? undefined : WIDTHS[level].pen }));
}
export const keepOptions = (options: string) => preferences.setItem(OPTIONS, options);
