// @vitest-environment node
import { expect, test } from "vitest";
import { EditorState, TextSelection, type Command } from "prosemirror-state";
import { BlockSelection } from "./selection";
import { backspace, deleteForward, duplicate, enter, indent, move, moveBlocks, outdent, remove, tick, toColumns, toggleLook, turnInto, type IsOpen } from "./commands";
import { dice, someNote } from "./generate";
import { open, write } from "./text";

const isOpen: IsOpen = (state, pos) => state.doc.nodeAt(pos)!.attrs.open;
/** The note with its cursor at |, or everything between two of them selected. */
function start(text: string) {
  const source = open(text.replaceAll("|", ""));
  // The marks are found by reading the text with them, too.
  const marked = open(text).doc;
  const at: number[] = [];
  marked.descendants((n, pos) => {
    if (n.isText) for (const m of n.text!.matchAll(/\|/g)) at.push(pos + m.index - at.length);
  });
  const doc = source.doc;
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, at[0], at[1] ?? at[0]) });
  const run = (...all: Command[]) => {
    for (const command of all) command(state, (tr) => ((state = state.apply(tr)), state.doc.check()));
    return self;
  };
  const type = (words: string) => ((state = state.apply(state.tr.insertText(words))), self);
  const self = { run, type, text: () => write(state.doc, source), state: () => state, set: (s: EditorState) => ((state = s), self) };
  return self;
}
const after = (text: string, ...all: Command[]) => start(text).run(...all).type("^").text();

test("Enter goes on with a list, and leaves it on an empty line", () => {
  const go = enter(isOpen);
  expect(after("- one|", go)).toBe("- one\n- ^");
  expect(after("- on|e\n- two", go)).toBe("- on\n- ^e\n- two");
  expect(after("- [x] done|", go)).toBe("- [x] done\n- [ ] ^");
  expect(after("- a|\n  - b", go)).toBe("- a\n  - ^\n  - b");
  expect(after("- |a", go)).toBe("- \n- ^a");
  expect(after("- a\n  - b|", go, go)).toBe("- a\n  - b\n- ^");
  expect(after("- a|", go, go)).toBe("- a\n\n^");
  expect(after("3. a|\n4. b", go)).toBe("3. a\n4. ^\n4. b");
  expect(after("# Title|", go)).toBe("# Title\n\n^");
  expect(after("# |Title", go)).toBe("# ^Title");
  expect(after("> a|", go, go)).toBe("> a\n\n^");
  expect(after("> [!toggle]+ a|\n> b", go)).toBe("> [!toggle]+ a\n> ^\n>\n> b");
  expect(after("> [!toggle]- a|\n> b", go)).toBe("> [!toggle]- a\n> b\n\n> [!toggle]- ^");
  expect(after("one t|wo", go)).toBe("one t\n\n^wo");
});
test("Backspace takes off what holds the line, then joins it", () => {
  const back = backspace(isOpen, () => {});
  expect(after("# |a", back)).toBe("^a");
  expect(after("- a\n- |b", back)).toBe("- a\n\n^b");
  expect(after("- a\n- |b", back, back)).toBe("- a^b");
  expect(after("- a\n  - |b\n- c", back)).toBe("- a\n\n  ^b\n- c");
  expect(after("a\n\n|b", back)).toBe("a^b");
  expect(after("> |a", back)).toBe("^a");
  expect(start("a\n\n---\n\n|b").run(back, remove).text()).toBe("a\n\nb");
  expect(start("a|\n\n- b\n  - c").run(deleteForward).text()).toBe("ab\n\n- c");
  expect(start("- a|\n- b").run(deleteForward).text()).toBe("- ab");
});
test("Tab and Shift+Tab", () => {
  expect(after("- a\n- |b\n- c", indent)).toBe("- a\n  - ^b\n- c");
  expect(after("- a\n  - |b\n  - c", outdent)).toBe("- a\n- ^b\n  - c");
  expect(after("- a\n- |b", indent, outdent)).toBe("- a\n- ^b");
  expect(start("|a").run(indent, outdent).text()).toBe("a");
  expect(start("- a\n- |b\n- c|\n- d").run(indent).text()).toBe("- a\n  - b\n  - c\n- d");
});
test("turning blocks into others keeps their words", () => {
  expect(after("a|b", turnInto({ to: "heading", level: 2 }))).toBe("## a^b");
  expect(after("a|b", turnInto({ to: "todo" }))).toBe("- [ ] a^b");
  expect(after("- a|b\n  - c", turnInto({ to: "text" }))).toBe("a^b\n\n- c");
  expect(after("- a|b\n  - c", turnInto({ to: "toggle" }))).toBe("> [!toggle]+ a^b\n> - c");
  expect(start("a| **b**\n\nc|").run(turnInto({ to: "quote" })).text()).toBe("> a **b**\n>\n> c");
  expect(start("a| **b**\n\nc|").run(turnInto({ to: "code" })).text()).toBe("```\na b\nc\n```");
  expect(start("|a\nb").run(turnInto({ to: "code" }), turnInto({ to: "text" })).text()).toBe("a\nb");
  expect(start("|a|\n\n- b").run(toggleLook({ to: "bullet" }), toggleLook({ to: "bullet" })).text()).toBe("a\n\n- b");
  expect(start("- [ ] a|").run(tick).text()).toBe("- [x] a");
});
test("moving, copying and deleting blocks", () => {
  expect(after("a\n\n|b\n\nc", move(false))).toBe("^b\n\na\n\nc");
  expect(after("a\n\n|b\n\nc", move(true))).toBe("a\n\nc\n\n^b");
  expect(after("- a\n  - |b\n- c", move(false))).toBe("- ^b\n- a\n- c");
  expect(start("a|\n\nb").run(duplicate).text()).toBe("a\n\na\n\nb");
  expect(start("a|").run(remove).text()).toBe("");
  expect(start("a|\n\nb").run(toColumns(2)).text()).toBe("> [!columns]\n> > [!column]\n> > a\n>\n> > [!column]\n> >\n\nb");
});
test("dropping blocks beside each other makes columns, and taking them out ends them", () => {
  const s = start("a|\n\nb\n\nc");
  const drop = (from: number, to: number, target: number, side?: "left" | "right") => s.run((state, dispatch) => (dispatch?.(moveBlocks(state.tr, from, to, target, side)), true));
  drop(6, 9, 0, "right");
  expect(s.text()).toBe("> [!columns]\n> > [!column]\n> > a\n>\n> > [!column]\n> > c\n\nb");
  expect(s.state().selection).toBeInstanceOf(BlockSelection);
  // b becomes a third, on the left.
  drop(12, 15, 0, "left");
  expect(s.text()).toBe("> [!columns]\n> > [!column]\n> > b\n>\n> > [!column]\n> > a\n>\n> > [!column]\n> > c");
  drop(2, 5, s.state().doc.content.size);
  drop(2, 5, s.state().doc.content.size);
  expect(s.text()).toBe("c\n\nb\n\na");
});

test("commands leave a sound document, and other blocks as they were written", () => {
  const all: Command[] = [enter(isOpen), backspace(isOpen, () => {}), deleteForward, indent, outdent, move(true), move(false), duplicate, remove, turnInto({ to: "bullet" }), turnInto({ to: "text" }), turnInto({ to: "toggle" }), turnInto({ to: "code" }), turnInto({ to: "quote" }), turnInto({ to: "heading", level: 1 }), toColumns(2)];
  for (let seed = 1; seed <= 300; seed++) {
    const d = dice(seed);
    const roll = d.next;
    const note = someNote(d);
    const source = open(note);
    let state = EditorState.create({ doc: source.doc });
    const size = state.doc.content.size;
    const tail = "\n\nThe *very* __last__   words.";
    const [a, b] = [Math.floor(roll() * size), Math.floor(roll() * size)];
    state = state.apply(state.tr.setSelection(roll() < 0.6 ? TextSelection.near(state.doc.resolve(a)) : TextSelection.between(state.doc.resolve(a), state.doc.resolve(b))));
    for (let i = 0; i < 4; i++) all[Math.floor(roll() * all.length)](state, (tr) => void (state = state.apply(tr)));
    expect(() => state.doc.check(), "seed " + seed).not.toThrow();
    expect(() => write(state.doc, source), "seed " + seed).not.toThrow();
    // A change at the top leaves the rest.
    const long = open("First.\n\n" + note.replace(/^---[^]*?\n---\n/, "") + tail);
    let other = EditorState.create({ doc: long.doc });
    other = other.apply(other.tr.setSelection(TextSelection.create(other.doc, 3)));
    all[Math.floor(roll() * all.length)](other, (tr) => void (other = other.apply(tr)));
    expect(write(other.doc, long).endsWith("The *very* __last__   words."), "seed " + seed).toBe(true);
  }
});
