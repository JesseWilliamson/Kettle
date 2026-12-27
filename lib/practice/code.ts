// Writing code in a plain text box: what Tab, Shift+Tab and Enter do there.
// Nothing here runs the code, and neither does the server.

/** What to put in place of a stretch of the text, and the selection after it. */
export type Edit = { from: number; to: number; text: string; start: number; end: number };

const names: Record<string, string> = {
  c: "C", cpp: "C++", "c++": "C++", cs: "C#", "c#": "C#", css: "CSS", glsl: "GLSL", hlsl: "HLSL", html: "HTML", js: "JavaScript", javascript: "JavaScript", jsx: "JSX", php: "PHP", py: "Python", sql: "SQL", ts: "TypeScript", typescript: "TypeScript", tsx: "TSX", wgsl: "WGSL",
};
export const languageName = (code: string) => names[code] ?? code[0].toUpperCase() + code.slice(1);

const narrow = new Set(["js", "javascript", "jsx", "ts", "typescript", "tsx", "html", "css", "ruby", "rb", "lua", "sql"]);
/** One step of indentation, as is usual in the language. */
export const step = (code: string) => (narrow.has(code) ? "  " : "    ");

const lineStart = (text: string, at: number) => text.lastIndexOf("\n", at - 1) + 1;
/** The lines a selection touches. One that ends at the start of a line doesn't touch it. */
function lines(text: string, start: number, end: number) {
  const from = lineStart(text, start);
  const last = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const next = text.indexOf("\n", last);
  const to = next < 0 ? text.length : next;
  return { from, to, list: text.slice(from, to).split("\n") };
}

/** Tab: up to the next step, or every selected line one step in. */
export function indent(text: string, start: number, end: number, unit: string): Edit {
  if (!text.slice(start, end).includes("\n")) {
    const column = start - lineStart(text, start);
    const put = unit.slice(column % unit.length);
    return { from: start, to: end, text: put, start: start + put.length, end: start + put.length };
  }
  const { from, to, list } = lines(text, start, end);
  const made = list.map((l) => (l ? unit + l : l)).join("\n");
  return { from, to, text: made, start: from, end: from + made.length };
}

/** Shift+Tab: the lines one step out. Nothing when they have no indentation. */
export function outdent(text: string, start: number, end: number, unit: string): Edit | undefined {
  const { from, to, list } = lines(text, start, end);
  const less = list.map((l) => (l.startsWith("\t") ? 1 : Math.min(unit.length, l.length - l.trimStart().length)));
  const made = list.map((l, i) => l.slice(less[i])).join("\n");
  if (made.length === to - from) return;
  if (list.length > 1) return { from, to, text: made, start: from, end: from + made.length };
  const back = (at: number) => Math.max(from, at - less[0]);
  return { from, to, text: made, start: back(start), end: back(end) };
}

/** Enter: the next line begins under this one, and a step further in after something that opens. */
export function newLine(text: string, start: number, end: number, unit: string): Edit {
  const before = text.slice(lineStart(text, start), start);
  const put = "\n" + /^[ \t]*/.exec(before)![0] + (/[{([:]\s*$/.test(before) ? unit : "");
  return { from: start, to: end, text: put, start: start + put.length, end: start + put.length };
}

/** Does it as typing would, so that undo takes it back. */
export function edit(box: HTMLTextAreaElement, { from, to, text, start, end }: Edit) {
  box.setSelectionRange(from, to);
  if (!document.execCommand(text ? "insertText" : "delete", false, text)) {
    box.setRangeText(text, from, to);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  }
  box.setSelectionRange(start, end);
}
