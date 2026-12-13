import {
  EditorSelection,
  EditorState,
  type ChangeSpec,
  type Extension,
  type Line,
} from "@codemirror/state";
import { EditorView, keymap, type Command } from "@codemirror/view";
import { indentUnit, syntaxTree } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";

export function markdownPairs(brackets = true, markdown = true): Extension {
  const tokens = [
    ...(brackets ? ["(", "[", "{", "'", '"'] : []),
    ...(markdown ? ["*", "_", "`", "```"] : []),
  ];
  return tokens.length
    ? [
        EditorState.languageData.of(() => [
          { closeBrackets: { brackets: tokens } },
        ]),
        closeBrackets(),
        keymap.of(closeBracketsKeymap),
      ]
    : [];
}

function prefix(text: string) {
  const m =
    /^((?:[ \t]*> ?)*)([ \t]*)(?:([-+*]|(\d{1,9})[.)])([ \t]+)(\[[^\]]\][ \t]+)?)?/.exec(
      text,
    )!;
  const [full, quote, indent, bullet = "", number, gap = "", task = ""] = m;
  const marker = bullet + gap + (task ? "[ ] " : "");
  return {
    full,
    quote,
    indent,
    bullet,
    number,
    gap,
    task,
    marker,
    columns: indent.replace(/\t/g, "    ").length,
  };
}
function protectedLine(state: EditorState, line: Line) {
  for (let node = syntaxTree(state).resolveInner(line.to, -1); node;) {
    if (node.name === "FencedCode" || node.name === "CodeBlock") return true;
    if (!node.parent) break;
    node = node.parent;
  }
  if (state.doc.line(1).text.trim() === "---") {
    for (let i = 2; i <= state.doc.lines; i++)
      if (state.doc.line(i).text.trim() === "---") return line.number <= i;
  }
  return false;
}
const shorter = (s: string) => s.replace(/(?:\t| {1,4})$/, "");
const newline =
  (soft: boolean): Command =>
  (view) => {
    const { state } = view,
      { doc, selection } = state;
    if (state.readOnly) return false;
    const edits: ChangeSpec[] = [];
    let handled = false;
    const transaction = state.changeByRange((range) => {
      const line = doc.lineAt(range.from);
      const p = prefix(line.text);
      let from = range.from,
        insert = "\n";
      if (
        range.empty &&
        p.full &&
        from >= line.from + p.full.length &&
        !protectedLine(state, line)
      ) {
        handled = true;
        const base = p.quote + p.indent;
        if (soft) {
          insert += base + " ".repeat(p.full.length - base.length);
        } else if (!line.text.slice(p.full.length).trim()) {
          from = line.from;
          if (p.indent)
            insert =
              p.quote +
              shorter(p.indent) +
              line.text.slice(base.length, range.from - line.from);
          else if (p.bullet) insert = p.quote;
          else {
            const parent = p.quote.replace(/> ?$/, "");
            if (
              line.number > 1 &&
              doc.line(line.number - 1).text === p.quote &&
              selection.ranges.length === 1
            ) {
              from = doc.line(line.number - 1).from;
            }
            insert = parent + "\n" + parent;
          }
        } else {
          const next = prefix(line.text.slice(range.from - line.from));
          let marker = p.marker;
          if (p.number)
            marker =
              String(Number(p.number) + 1) + marker.slice(p.number.length);
          if (!marker && p.indent) {
            for (let n = line.number - 1; n >= 1; n--) {
              const prev = prefix(doc.line(n).text);
              if (prev.quote !== p.quote || prev.full.length < base.length)
                break;
              if (prev.bullet && prev.full.length === base.length) {
                insert += prev.quote + prev.indent;
                marker = prev.number
                  ? String(Number(prev.number) + 1) +
                    prev.marker.slice(prev.number.length)
                  : prev.marker;
                break;
              }
            }
          }
          if (!p.bullet && marker) insert += marker;
          else insert += base + (next.bullet ? "" : marker);
          if (
            p.bullet &&
            range.from === line.to &&
            selection.ranges.length === 1
          ) {
            // Pressing Enter before existing children creates another child.
            for (let i = line.number + 1; i <= doc.lines; i++) {
              const following = doc.line(i);
              if (!following.text.trim()) continue;
              const child = prefix(following.text);
              if (
                child.bullet &&
                child.quote === p.quote &&
                child.columns > p.columns
              )
                insert = "\n" + child.quote + child.indent + child.marker;
              break;
            }
          }
          // Only renumber an already consecutive run; preserve deliberate gaps.
          if (
            p.number &&
            !next.bullet &&
            selection.ranges.length === 1 &&
            insert.startsWith("\n" + base + String(+p.number + 1))
          ) {
            let number = +p.number;
            for (let i = line.number + 1; i <= doc.lines; i++) {
              const row = doc.line(i),
                sibling = prefix(row.text);
              if (sibling.quote !== p.quote) break;
              if (sibling.columns > p.columns) continue;
              if (
                !sibling.number ||
                sibling.columns !== p.columns ||
                sibling.bullet.at(-1) !== p.bullet.at(-1) ||
                +sibling.number !== ++number
              )
                break;
              const at =
                row.from + sibling.quote.length + sibling.indent.length;
              edits.push({
                from: at,
                to: at + sibling.number.length,
                insert: String(number + 1),
              });
            }
          }
        }
      }
      return {
        changes: [{ from, to: range.to, insert }, ...edits],
        range: EditorSelection.cursor(from + insert.length),
      };
    });
    if (!handled) return false;
    view.dispatch({
      ...transaction,
      userEvent: "input.type",
      scrollIntoView: true,
    });
    return true;
  };

const backward: Command = (view) => {
  const { state } = view,
    range = state.selection.main;
  if (state.readOnly || !range.empty || state.selection.ranges.length !== 1)
    return false;
  const line = state.doc.lineAt(range.head),
    p = prefix(line.text);
  if (
    !p.full ||
    range.head !== line.from + p.full.length ||
    protectedLine(state, line)
  )
    return false;
  const end = p.quote + p.indent;
  const keep = p.bullet
    ? end
    : p.indent
      ? p.quote + shorter(p.indent)
      : p.quote.replace(/> ?$/, "");
  view.dispatch({
    changes: { from: line.from + keep.length, to: range.head },
    userEvent: "delete.backward",
    scrollIntoView: true,
  });
  return true;
};

const shift =
  (out: boolean): Command =>
  (view) => {
    const { state } = view,
      { doc } = state;
    if (state.readOnly) return false;
    const rows = new Set<number>();
    for (const r of state.selection.ranges) {
      const first = doc.lineAt(r.from).number,
        last = doc.lineAt(Math.max(r.from, r.to - 1)).number;
      const item = doc.line(first),
        p = prefix(item.text);
      if ((!p.bullet && !p.quote) || protectedLine(state, item)) return false;
      // A child needs a preceding sibling to become its new parent.
      if (!out && p.bullet) {
        let sibling = false;
        for (let n = first - 1; n > 0; n--) {
          const previous = doc.line(n);
          if (!previous.text.trim()) continue;
          const left = prefix(previous.text);
          if (left.quote !== p.quote || left.columns < p.columns) break;
          if (left.columns > p.columns) continue;
          sibling = !!left.bullet;
          break;
        }
        if (!sibling) continue;
      }
      for (let n = first; n <= last; n++) rows.add(n);
      const tail = prefix(doc.line(last).text);
      if (!tail.bullet) continue;
      for (let n = last + 1; n <= doc.lines; n++) {
        const line = doc.line(n),
          child = prefix(line.text);
        if (!line.text.trim()) continue;
        if (child.quote !== tail.quote || child.columns <= tail.columns) break;
        rows.add(n);
      }
    }
    const changes: ChangeSpec[] = [];
    for (const n of rows) {
      const row = doc.line(n),
        p = prefix(row.text);
      if (!row.text.trim()) continue;
      const from = row.from + p.quote.length;
      if (out) {
        const amount = /^(?:\t| {1,4})/.exec(p.indent)?.[0].length || 0;
        if (amount) changes.push({ from, to: from + amount });
        else if (p.bullet) break;
      } else changes.push({ from, insert: state.facet(indentUnit) });
    }
    if (changes.length) {
      const mapped = state.changes(changes);
      view.dispatch({
        changes: mapped,
        selection: EditorSelection.create(
          state.selection.ranges.map((r) =>
            EditorSelection.range(
              mapped.mapPos(r.anchor, 1),
              mapped.mapPos(r.head, 1),
            ),
          ),
          state.selection.mainIndex,
        ),
        userEvent: out ? "delete.dedent" : "input.indent",
        scrollIntoView: true,
      });
    }
    return true;
  };

const paste = EditorView.domEventHandlers({
  paste(event, view) {
    const { state } = view,
      r = state.selection.main;
    if (state.readOnly || !r.empty || state.selection.ranges.length !== 1)
      return false;
    const row = state.doc.lineAt(r.head),
      p = prefix(row.text);
    if (
      !p.bullet ||
      r.head !== row.from + p.full.length ||
      protectedLine(state, row)
    )
      return false;
    const raw = event.clipboardData?.getData("text/plain") || "",
      pasted = prefix(raw);
    if (!pasted.bullet) return false;
    const from = row.from + p.quote.length + p.indent.length;
    const insert =
      p.bullet +
      p.gap +
      (pasted.task || p.task) +
      raw.slice(pasted.full.length);
    view.dispatch({
      changes: { from, to: r.head, insert },
      selection: { anchor: from + insert.replace(/\r\n/g, "\n").length },
      userEvent: "input.paste",
      scrollIntoView: true,
    });
    return true;
  },
});

export const listEditing: Extension = [
  indentUnit.of("\t"),
  paste,
  keymap.of([
    { key: "Enter", run: newline(false), shift: newline(true) },
    { key: "Backspace", run: backward },
    { key: "Tab", run: shift(false), shift: shift(true) },
  ]),
];
