// What an answer proves (cloud/PRACTICE.md). A question tests whether somebody
// could do the whole thing now. Like any test it can be wrong in two ways:
// passed by a lucky or shallow answer, or failed by a slip.
import { forms, type FormId } from "./forms";

export type Test = { guess: number; slip: number };

/**
 * The chance that they can, once they got it right. Short questions share a
 * blind spot, so any number of them proves no more than one faultless answer
 * would about somebody of whom nothing is known: `ceiling`.
 */
export const afterRight = (chance: number, { guess, slip }: Test) =>
  (chance * (1 - slip)) / (chance * (1 - slip) + (1 - chance) * guess);
/** The chance that they can all the same, once they got it wrong. */
export const afterWrong = (chance: number, { guess, slip }: Test) =>
  (chance * slip) / (chance * slip + (1 - chance) * (1 - guess));
export const ceiling = ({ guess }: Pick<Test, "guess">) => 1 / (1 + guess);

/**
 * How a piece came out of an answer that wasn't simply right or wrong.
 * "half": partly right. Of a problem that needed several things and went
 * wrong, "reason": it was this piece that was missing; "within": this one was
 * used rightly there. Wrong without either: nobody can say what was missing.
 */
export type Part = "half" | "reason" | "within";
/** The slip where it was seen that this very piece was missing. */
const SEEN = 0.1;

/** The form a piece was shown in. Used rightly on the way to something that failed, it was used in a new case at most. */
export const shownIn = (form: FormId, part?: Part): FormId => (part === "within" && forms[form].guess < forms.use.guess ? "use" : form);
/** What an answer tested, for one piece. */
export function testOf(form: FormId, part?: Part): Test {
  const { guess, slip } = forms[shownIn(form, part)];
  return { guess, slip: part === "reason" ? Math.min(slip, SEEN) : slip };
}

/** A chance known to be at least this much may be built upon. */
export const LIKELY = 0.8;
/** Forms that alone can't bring a piece that far: its short questions. */
export const isShort = (form: FormId) => ceiling(forms[form]) < LIKELY;
/** Of two forms answered rightly, the one that proves more. */
export const stronger = (a: FormId | undefined, b: FormId) => (a && forms[a].guess <= forms[b].guess ? a : b);
