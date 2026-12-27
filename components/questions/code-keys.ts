// A text box that is fit for code: fixed-width letters, and keys that indent.
import type { KeyboardEvent } from "react";
import { edit, indent, newLine, outdent, step } from "@/lib/practice/code";

export const codeBox = "min-h-[220px] overflow-x-auto font-mono text-[13.5px] leading-[1.6] whitespace-pre [tab-size:4]";

/** What a textarea needs for it. Tab indents, unless Escape came before it: nobody is to be caught in the box. */
export function codeKeys(code: string) {
  const unit = step(code);
  return {
    wrap: "off",
    spellCheck: false,
    autoCapitalize: "off",
    autoCorrect: "off",
    onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
      if (e.key === "Shift") return;
      const box = e.currentTarget;
      const { value, selectionStart: start, selectionEnd: end } = box;
      const leaving = "leaving" in box.dataset;
      delete box.dataset.leaving;
      if (e.key === "Escape") box.dataset.leaving = "";
      if (e.ctrlKey || e.metaKey || e.altKey || e.nativeEvent.isComposing) return;
      if (e.key !== "Enter" && (e.key !== "Tab" || leaving)) return;
      const change = e.key === "Enter" ? newLine(value, start, end, unit) : (e.shiftKey ? outdent : indent)(value, start, end, unit);
      e.preventDefault();
      e.stopPropagation();
      if (change) edit(box, change);
    },
  };
}
