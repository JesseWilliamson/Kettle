// What the keypad types into: the formula or the cell that has the focus.
import { useSyncExternalStore } from "react";

export type Target = {
  /** As if it came from a keyboard. */
  type(text: string): void;
  /** LaTeX, with #? for what is to be filled in and #@ for what stands before it. */
  insert(latex: string): void;
  run(command: string): void;
  enter(): void;
};
let target: Target | undefined;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());
export function take(next: Target) {
  target = next;
  changed();
}
export function release(old: Target) {
  if (target !== old) return;
  target = undefined;
  changed();
}
export const targetNow = () => target;
export const useTarget = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => target,
  );

/** A plain input as a target, which takes the formula's keys as text. */
export function plainTarget(input: HTMLInputElement, enter: () => void): Target {
  const write = (text: string, before = 0) => {
    const { selectionStart: from = 0, selectionEnd: to = 0 } = input as { selectionStart: number; selectionEnd: number };
    input.setRangeText(text, from === to ? Math.max(0, from - before) : from, to, "end");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const plain: Record<string, string> = { "\\pi": "pi", "\\theta": "theta", "\\sqrt{#?}": "sqrt(", "#@^{2}": "^2", "#@^{#?}": "^", "\\frac{#@}{#?}": "/" };
  return {
    type: (text) => write(text),
    insert: (latex) => plain[latex] && write(plain[latex]),
    run(command) {
      if (command === "deleteBackward") write("", 1);
      const at = (input.selectionStart ?? 0) + (command === "moveToPreviousChar" ? -1 : command === "moveToNextChar" ? 1 : 0);
      if (command.startsWith("move")) input.setSelectionRange(Math.max(0, at), Math.max(0, at));
    },
    enter,
  };
}
