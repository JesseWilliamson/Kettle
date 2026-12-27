// The formulas of a mark set again, from the LaTeX that was kept of it.
import { holdsMaths } from "@/lib/maths/find";
import { Mistake } from "@/lib/diagram/expression";
import type { TeachersMark } from "./hand";
import { laid } from "./text";

/** After loadTypesetter(). */
export function set(mark: TeachersMark): TeachersMark {
  const { originalText = "", fontSize = 20 } = mark as TeachersMark & { fontSize?: number };
  if (mark.type !== "text" || !holdsMaths(originalText)) return mark;
  try {
    return { ...mark, typeset: laid(originalText, fontSize).typeset } as TeachersMark;
  } catch (e) {
    if (!(e instanceof Mistake)) throw e;
    return mark;
  }
}
