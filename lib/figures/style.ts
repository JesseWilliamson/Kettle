// How drawings look, as numbers: all that can be tried out in the drawing lab
// (/lab, only on one's own computer; cloud/LAB.md). The usual values are here,
// and the ones kept in the lab instead of them are in style.json.
import kept from "./style.json" with { type: "json" };

type More = { unit?: string; about?: string };
const slider = (label: string, value: number, min: number, max: number, step: number, more: More = {}) => ({ kind: "slider" as const, label, value: value as number, min, max, step, ...more });
const toggle = (label: string, value: boolean, about?: string) => ({ kind: "switch" as const, label, value: value as boolean, about });
const choice = <C extends Record<string, string>>(label: string, value: keyof C & string, choices: C, about?: string) => ({ kind: "choice" as const, label, value, choices, about });

export const OPTIONS = {
  /** What the hand does with a finished layout. */
  hand: {
    wobble: slider("Wobble", 1, 0, 2.5, 0.1, { about: "How unsteady the hand is. At 0 lines are straight and circles round." }),
    twice: toggle("Draw lines twice", true, "As one does with a pencil."),
    weight: slider("Line weight", 1, 0.5, 2, 0.05, { unit: "×" }),
    head: slider("Arrowheads", 1, 0.3, 1.6, 0.05, { unit: "×" }),
    fill: choice("Filling", "solid", { solid: "Solid", hachure: "Strokes", "cross-hatch": "Crossed", zigzag: "Zigzag" }),
    shade: slider("Strength of fillings", 1, 0.3, 3, 0.1, { unit: "×" }),
  },
  sketch: {
    width: slider("Width", 560, 360, 760, 10, { unit: "px", about: "The most room a sketch takes on a computer. A phone always gets its own layout." }),
    height: slider("Height", 380, 200, 640, 10, { unit: "px" }),
    phoneHeight: slider("Height on a phone", 340, 200, 560, 10, { unit: "px" }),
    text: slider("Words", 20, 12, 30, 1, { unit: "px" }),
    phoneText: slider("Words on a phone", 17, 11, 26, 1, { unit: "px" }),
    numbers: slider("Numbers on axes", 72, 45, 110, 1, { unit: "%", about: "Beside the size of words." }),
    apart: slider("Room for each number", 44, 24, 120, 2, { unit: "px", about: "Higher gives fewer numbers on an axis." }),
    gap: slider("Room around labels", 1, 0.4, 3, 0.1, { unit: "×" }),
    dot: slider("Dots", 5.5, 2, 10, 0.5, { unit: "px" }),
    wrap: slider("Words wrap at", 170, 80, 320, 10, { unit: "px" }),
    stretch: slider("Shapes on a graph stay true up to", 2.5, 1, 5, 0.1, { unit: "×", about: "A graph with a shape on it has one scale both ways, until one side is this many times as long as the other. Lower fills the room more often." }),
  },
  boxes: {
    text: slider("Words", 18, 12, 28, 1, { unit: "px" }),
    phoneText: slider("Words on a phone", 16, 11, 24, 1, { unit: "px" }),
    beside: slider("Room between neighbours", 36, 10, 100, 2, { unit: "px" }),
    below: slider("Room between steps", 46, 16, 120, 2, { unit: "px" }),
    padding: slider("Room inside a box", 13, 4, 30, 1, { unit: "px" }),
    wrap: slider("Words wrap at", 170, 80, 320, 10, { unit: "px" }),
  },
  live: {
    line: slider("Lines", 1.75, 0.75, 4, 0.25, { unit: "px" }),
    label: slider("Labels", 13.5, 10, 20, 0.5, { unit: "px" }),
    number: slider("Numbers on axes", 11, 8, 16, 0.5, { unit: "px" }),
    apart: slider("Room for each number", 56, 28, 140, 2, { unit: "px", about: "Higher gives fewer numbers on an axis." }),
    gap: slider("Room around labels", 1, 0.4, 3, 0.1, { unit: "×" }),
    dot: slider("Dots", 4.5, 2, 9, 0.5, { unit: "px" }),
    fill: slider("Strength of fillings", 14, 0, 50, 1, { unit: "%" }),
    height: slider("Height", 420, 240, 700, 10, { unit: "px", about: "The most a drawing takes in a reply." }),
    margin: slider("Room at the edge", 22, 6, 70, 2, { unit: "px" }),
  },
  teacher: {
    most: slider("Drawings in a reply", 3, 1, 8, 1, { about: "Sketches and box diagrams together, and interactive diagrams on their own." }),
    tries: slider("Tries in a reply", 5, 1, 12, 1, { about: "After this many the teacher has to go on in words. Every try costs money." }),
    again: toggle("Ask for a better one", true, "A drawing with labels that find no room goes back once, with what is wrong. That costs one more try."),
  },
};
type Options = typeof OPTIONS;
export type Group = keyof Options;
export type Option = ReturnType<typeof slider> | ReturnType<typeof toggle> | ReturnType<typeof choice<Record<string, string>>>;
export type Style = { [G in Group]: { [K in keyof Options[G]]: Options[G][K] extends { value: infer V } ? V : never } };
/** Only what differs from the usual. */
export type Changes = { [G in Group]?: Partial<Style[G]> };

export const GROUPS: { id: Group; label: string; about: string }[] = [
  { id: "hand", label: "The hand", about: "Sketches and box diagrams, also the ones already in chats." },
  { id: "sketch", label: "Sketches", about: "How they are laid out, from now on. The ones in chats stay as they are." },
  { id: "boxes", label: "Box diagrams", about: "How they are laid out, from now on. On a phone everything is closer together." },
  { id: "live", label: "Interactive diagrams", about: "Also the ones already in chats." },
  { id: "teacher", label: "The teacher", about: "From the next reply on." },
];
export const optionsOf = (group: Group) => Object.entries(OPTIONS[group]) as [string, Option][];

/** Whether it is a value this option can have. */
function allowed(option: Option, value: unknown) {
  if (option.kind === "slider") return typeof value === "number" && value >= option.min && value <= option.max;
  return option.kind === "switch" ? typeof value === "boolean" : typeof value === "string" && Object.hasOwn(option.choices, value);
}
/** The usual values with these changes, leaving out what isn't an option or a value. */
export function styleWith(changes: unknown): Style {
  const from = (changes ?? {}) as Record<string, Record<string, unknown> | undefined>;
  return Object.fromEntries(
    GROUPS.map(({ id }) => [id, Object.fromEntries(optionsOf(id).map(([key, option]) => [key, allowed(option, from[id]?.[key]) ? from[id]![key] : option.value]))]),
  ) as Style;
}
/** What of a style isn't the usual. */
export function changesIn(style: Style): Changes {
  const out: Record<string, Record<string, unknown>> = {};
  for (const { id } of GROUPS)
    for (const [key, option] of optionsOf(id)) {
      const value = (style[id] as Record<string, unknown>)[key];
      if (value !== option.value) (out[id] ??= {})[key] = value;
    }
  return out as Changes;
}

// A dev server that is running has older copies of this file too. They follow the newest, and the lab.
const held = globalThis as { learnbetterStyle?: Style };
export const holdStyle = (next: Style) => void (held.learnbetterStyle = next);
holdStyle(styleWith(kept));
/** The style drawings have in the app. */
export const style = () => held.learnbetterStyle!;
