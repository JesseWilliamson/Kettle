// The two large parts of maths, each loaded when it is first needed: the
// typesetter (lib/maths/set.ts), for LaTeX that is being written, and the
// letters (lib/maths/draw.ts), for formulas that are to be drawn.
import type { Formula } from "./formula";

type Typesetter = typeof import("./set");
type Painter = typeof import("./draw");
let typesetter: Typesetter | undefined;
let painter: Painter | undefined;
let typesetterComing: Promise<Typesetter> | undefined;
let painterComing: Promise<Painter> | undefined;

/** Tries again next time when it didn't come, such as without a connection. */
export const loadTypesetter = () =>
  (typesetterComing ??= import("./set").then(
    (m) => (typesetter = m),
    (e) => {
      typesetterComing = undefined;
      throw e;
    },
  ));
export const loadPainter = () =>
  (painterComing ??= import("./draw").then(
    (m) => (painter = m),
    (e) => {
      painterComing = undefined;
      throw e;
    },
  ));
export const typesetterReady = () => !!typesetter;
export const painterReady = () => !!painter;

/** Sets a formula, or throws a Mistake. After loadTypesetter. */
export function setFormula(tex: string, display: boolean): Formula {
  if (!typesetter) throw new Error("The typesetter isn’t loaded.");
  return typesetter.setFormula(tex, display);
}
/** Draws a formula in the canvas's own colour. False if the letters aren't here yet. */
export function paintFormula(...of: Parameters<Painter["paintFormula"]>): boolean {
  painter?.paintFormula(...of);
  return !!painter;
}
