import { expect, test } from "vitest";
import { indent, languageName, newLine, outdent, step, type Edit } from "./code";

/** Text with "|" where the caret is, or at both ends of a selection. */
const at = (marked: string) => {
  const start = marked.indexOf("|");
  const end = marked.lastIndexOf("|");
  return { text: marked.replaceAll("|", ""), start, end: end > start ? end - 1 : start };
};
const after = (marked: string, make: (text: string, start: number, end: number, unit: string) => Edit | undefined, unit = "    ") => {
  const { text, start, end } = at(marked);
  const e = make(text, start, end, unit);
  if (!e) return;
  const made = text.slice(0, e.from) + e.text + text.slice(e.to);
  return e.start === e.end ? made.slice(0, e.start) + "|" + made.slice(e.start) : made.slice(0, e.start) + "|" + made.slice(e.start, e.end) + "|" + made.slice(e.end);
};

test("Tab goes to the next step of the line", () => {
  expect(after("|", indent)).toBe("    |");
  expect(after("def f():\n|", indent)).toBe("def f():\n    |");
  expect(after("ab|c", indent)).toBe("ab  |c");
  expect(after("let x|", indent, "  ")).toBe("let x |");
  // What is selected in a line gives way, as with any other key.
  expect(after("a|bc|d", indent)).toBe("a   |d");
});

test("Tab moves all selected lines, but not empty ones", () => {
  expect(after("x\n|a\n\nb|\nc", indent)).toBe("x\n|    a\n\n    b|\nc");
  // The line it only reaches the start of stays.
  expect(after("|a\nb\n|c", indent)).toBe("|    a\n    b|\nc");
});

test("Shift+Tab takes one step away, and no more than there is", () => {
  expect(after("        a|", outdent)).toBe("    a|");
  expect(after("  a|", outdent)).toBe("a|");
  expect(after("\ta|b", outdent)).toBe("a|b");
  expect(after(" |   a", outdent)).toBe("|a");
  expect(after("|    a\n  b\nc|", outdent)).toBe("|a\nb\nc|");
  expect(after("a|", outdent)).toBeUndefined();
});

test("Enter keeps the indentation, and adds a step after what opens", () => {
  expect(after("    a = 1|", newLine)).toBe("    a = 1\n    |");
  expect(after("def f(x):|", newLine)).toBe("def f(x):\n    |");
  expect(after("  if (x) { |", newLine, "  ")).toBe("  if (x) { \n    |");
  expect(after("a|b", newLine)).toBe("a\n|b");
  // In the indentation itself, no more than what is before the caret.
  expect(after("  |  a", newLine)).toBe("  \n  |  a");
});

test("languages by name, with their usual step", () => {
  expect(["python", "py", "glsl", "cpp", "js", "rust"].map(languageName)).toEqual(["Python", "Python", "GLSL", "C++", "JavaScript", "Rust"]);
  expect([step("python"), step("typescript")]).toEqual(["    ", "  "]);
});
