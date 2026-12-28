// @vitest-environment node
// What comes from pages needs a browser: tests/browser/note-editor.spec.ts.
import { expect, test } from "vitest";
import { EditorState, TextSelection } from "prosemirror-state";
import { blocksFrom, pasteBlocks, textOf } from "./clipboard";
import { open, write, writeBlocks } from "./text";

const from = (html: string, text = "") => writeBlocks(blocksFrom({ html, text }));

test("cells from a spreadsheet", () => {
  expect(from("", "a\tb\n1\t2\n")).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |");
  expect(from("", "one\ttab here")).toBe("one	tab here");
});
test("Markdown is read as Markdown", () => {
  expect(from("", "# A\n- [ ] b\n\n$$\nx\n$$")).toBe("# A\n\n- [ ] b\n\n$$\nx\n$$");
  expect(blocksFrom({ html: "", text: "# not", plain: true })[0].type.name).toBe("paragraph");
});
test("what is copied here comes back whole", () => {
  const note = "> [!toggle]- T\n> ==x== and $y$\n\n- [x] a\n  - b\n\n![[pic_Abc123def456.png|c|20]]\n\n[^1]: n";
  const { doc } = open(note);
  const slice = doc.slice(0, doc.content.size);
  const text = textOf(slice);
  expect(text).toBe(note);
  expect(writeBlocks(blocksFrom({ html: "<p data-learnbetter-note></p>", text }))).toBe(note);
});
test("pasting goes where the cursor is", () => {
  const paste = (note: string, text: string) => {
    const source = open(note.replace("|", ""));
    let at = 0;
    open(note).doc.descendants((n, pos) => void (n.isText && n.text!.includes("|") && (at = pos + n.text!.indexOf("|"))));
    let state = EditorState.create({ doc: source.doc, selection: TextSelection.create(source.doc, at) });
    state = state.apply(pasteBlocks(state, blocksFrom({ html: "", text })));
    state.doc.check();
    state = state.apply(state.tr.replaceSelectionWith(state.schema.text("^"), false));
    return write(state.doc, source);
  };
  expect(paste("a|b", "x **y**")).toBe("ax **y**^b");
  expect(paste("a|b", "x\n\ny")).toBe("ax\n\ny^\n\nb");
  expect(paste("a|\n\nz", "# x\n\ny")).toBe("a\n\n# x\n\ny^\n\nz");
  expect(paste("- a|\n- b", "- x\n- y")).toBe("- a\n- x\n- y^\n- b");
  expect(paste("# a|", "x\n\ny")).toBe("# ax<br>y^");
});
