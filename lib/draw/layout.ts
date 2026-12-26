// Where the controls of the pad go, by its size. The pad is beside the chat and
// can be anything from 360 px up, so this follows the pad and not the page.
export const TOOLS = [
  "lock", "hand", "selection", "rectangle", "diamond", "ellipse", "arrow", "line", "freedraw", "text", "eraser",
] as const;
export type ToolName = (typeof TOOLS)[number];
/** What goes into the menu at the end of the toolbar first where they don't all fit. */
const SELDOM: ToolName[] = ["lock", "hand", "line", "diamond", "ellipse", "rectangle", "arrow"];

export type Layout = {
  /** The options: all in a panel, icons down the left side, or icons above the toolbar. */
  form: "panel" | "strip" | "row";
  tools: ToolName[];
  more: ToolName[];
  /** Zoom and undo have room beside the toolbar. */
  beside: boolean;
  /** So does the menu, at the right. */
  menuBeside: boolean;
  /** Size of a button in the toolbar. */
  tap: number;
};

const PANEL = 700;
const PANEL_HIGH = 480;
const ROW = 480;

export function layout({ width, height, touch }: { width: number; height: number; touch: boolean }): Layout {
  const tap = touch ? (width < 380 ? 40 : 44) : width < 430 ? 30 : 32;
  const form = touch && width < ROW ? "row" : width >= PANEL && height >= PANEL_HIGH ? "panel" : "strip";
  // On a phone the menu is at the end of the toolbar.
  const room = width - (touch ? 8 : 16) - (form === "row" ? tap + 6 : 0);
  const fits = (count: number, lock: boolean) => count * (tap + 2) + (lock ? 9 : 0) + 10 <= room;
  const more: ToolName[] = [];
  while (more.length < SELDOM.length && !fits(TOOLS.length - more.length + (more.length ? 1 : 0), !more.length)) more.push(SELDOM[more.length]);
  // A menu for one tool takes the room of that tool.
  if (more.length === 1) more.push(SELDOM[1]);
  const bar = TOOLS.length * (tap + 2) + 19;
  return {
    form,
    tools: TOOLS.filter((t) => !more.includes(t)),
    more: TOOLS.filter((t) => more.includes(t)),
    menuBeside: form !== "row" && (width - bar) / 2 >= (touch ? 64 : 52),
    beside: (width - bar) / 2 >= (touch ? 270 : 212),
    tap,
  };
}

/** What the controls cover at each side, so a drawing brought into view isn't under them. */
export function covered(at: Layout) {
  return {
    top: 16,
    right: 16,
    bottom: (at.beside ? 0 : at.tap + 12) + at.tap + 30,
    left: at.form === "row" ? 16 : at.form === "strip" ? at.tap + 32 : 236,
  };
}
