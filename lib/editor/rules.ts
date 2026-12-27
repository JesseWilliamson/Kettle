// Markdown that turns into the real thing as it is typed. Undo, or Backspace
// right after, gives back what was typed. Nothing happens while an input method
// is composing (prosemirror-inputrules waits for its end).
import { InputRule, inputRules } from "prosemirror-inputrules";
import type { MarkType, Node } from "prosemirror-model";
import { NodeSelection, TextSelection, type EditorState, type Transaction } from "prosemirror-state";
import { safeHref, schema } from "./schema";

const { nodes, marks } = schema;

/** A paragraph that begins with `match` becomes something. */
function block(match: RegExp, make: (tr: Transaction, m: RegExpMatchArray, at: { pos: number; node: Node; item: Node | null }) => Transaction | null) {
  return new InputRule(match, (state, m, start, end) => {
    const $start = state.doc.resolve(start);
    if ($start.parent.type !== nodes.paragraph || $start.parentOffset || $start.depth < 1) return null;
    const holder = $start.node(-1);
    const head = $start.index(-1) === 0;
    // The title of a toggle or a callout stays one.
    if (head && holder.type === nodes.toggle) return null;
    const tr = state.tr.delete(start, end);
    const pos = $start.before();
    return make(tr, m, { pos, node: tr.doc.nodeAt(pos)!, item: head && holder.type === nodes.item ? holder : null });
  });
}
const item = (match: RegExp, list: string, attrs: (m: RegExpMatchArray) => object = () => ({})) =>
  block(match, (tr, m, { pos, node, item }) => {
    // Another kind of list, for the item it stands in.
    if (item) return item.attrs.list === list ? null : tr.setNodeMarkup(pos - 1, null, { ...item.attrs, list, done: false, n: null, ...attrs(m) });
    return within(tr, pos, node, nodes.item.create({ list, ...attrs(m) }, node));
  });
/** Puts something around the paragraph, with the cursor at its start. */
function within(tr: Transaction, pos: number, node: Node, holder: Node) {
  tr.replaceWith(pos, pos + node.nodeSize, holder);
  return tr.setSelection(TextSelection.create(tr.doc, pos + 2));
}
/** Something without words of its own, and a line below it. */
function atom(tr: Transaction, pos: number, node: Node, made: Node, select = false) {
  const last = !tr.doc.resolve(pos + node.nodeSize).nodeAfter;
  const rest = node.content.size || last || !select ? [nodes.paragraph.create(null, node.content)] : [];
  tr.replaceWith(pos, pos + node.nodeSize, [made, ...rest]);
  return tr.setSelection(select ? NodeSelection.create(tr.doc, pos) : TextSelection.create(tr.doc, pos + made.nodeSize + 1));
}
/** Words between two signs. `m[1]` is what is between them with the signs. */
const style = (match: RegExp, sign: number, type: MarkType) =>
  new InputRule(
    match,
    (state, m, start, end) => {
      const from = start + m[0].length - m[1].length;
      const inner = from + sign;
      const to = end - (sign - 1);
      if (to <= inner || !state.doc.resolve(from).parent.type.allowsMarkType(type)) return null;
      const tr = state.tr.delete(to, end).addMark(inner, to, type.create()).delete(from, inner);
      return tr.removeStoredMark(type);
    },
    { inCodeMark: false },
  );
/** "$5 and $" is about money. */
const formula = (tex: string) => !/^\d[\d.,\s]*[-–+/]?$/.test(tex);

export const LANGUAGES: Record<string, string> = {
  bash: "Bash", c: "C", cpp: "C++", csharp: "C#", css: "CSS", diff: "Diff", glsl: "GLSL", go: "Go", graphql: "GraphQL", haskell: "Haskell", html: "HTML", java: "Java", javascript: "JavaScript", json: "JSON", julia: "Julia", kotlin: "Kotlin", latex: "LaTeX", lua: "Lua", markdown: "Markdown", matlab: "MATLAB", php: "PHP", python: "Python", r: "R", ruby: "Ruby", rust: "Rust", scala: "Scala", sql: "SQL", swift: "Swift", typescript: "TypeScript", wgsl: "WGSL", yaml: "YAML",
};
const SHORT: Record<string, string> = { js: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", py: "python", sh: "bash", shell: "bash", zsh: "bash", "c++": "cpp", cc: "cpp", h: "cpp", hpp: "cpp", "c#": "csharp", cs: "csharp", rb: "ruby", rs: "rust", golang: "go", hs: "haskell", kt: "kotlin", md: "markdown", tex: "latex", yml: "yaml", xml: "html", svg: "html", frag: "glsl", vert: "glsl", shader: "glsl", hlsl: "glsl", jl: "julia", m: "matlab", scss: "css" };
/** The language a name stands for, or "". */
export const languageOf = (name: string) => {
  const key = name.trim().toLowerCase();
  return SHORT[key] ?? (key in LANGUAGES ? key : "");
};

export const rules = () =>
  inputRules({
    rules: [
      block(/^(#{1,6})\s$/, (tr, m, { pos, item }) => (item ? null : tr.setNodeMarkup(pos, nodes.heading, { level: m[1].length }))),
      item(/^[-*+]\s$/, "bullet"),
      item(/^(\d{1,9})[.)]\s$/, "number", (m) => ({ n: Number(m[1]) })),
      item(/^(?:[-*+]\s)?\[([ xX]?)\]\s$/, "todo", (m) => ({ done: /x/i.test(m[1]) })),
      block(/^>\s$/, (tr, _, { pos, node, item }) => (item ? null : within(tr, pos, node, nodes.quote.create(null, node)))),
      block(/^```$/, (tr, _, { pos, node, item }) => {
        if (item || node.childCount > 1 || (node.childCount && !node.firstChild!.isText)) return null;
        tr.replaceWith(pos, pos + node.nodeSize, nodes.code.create(null, node.textContent ? schema.text(node.textContent) : null));
        return tr.setSelection(TextSelection.create(tr.doc, pos + 1)).setMeta("fence", pos);
      }),
      block(/^(?:---|—-)$/, (tr, _, { pos, node, item }) => (item ? null : atom(tr, pos, node, nodes.rule.create()))),
      block(/^\$\$$/, (tr, _, { pos, node, item }) => (item ? null : atom(tr, pos, node, nodes.math.create(), true).setMeta("edit", pos))),
      style(/(?:^|[^*\\])(\*\*(?![\s*])(?:[^*]|\*(?!\*))*?(?<![\s*\\])\*\*)$/, 2, marks.strong),
      style(/(?:^|[^\w\\])(__(?![\s_])(?:[^_]|_(?!_))*?(?<![\s_\\])__)$/, 2, marks.strong),
      style(/(?:^|[^*\w\\])(\*(?![\s*])[^*]*?(?<![\s*\\])\*)$/, 1, marks.em),
      style(/(?:^|[^\w\\])(_(?![\s_])[^_]*?(?<![\s_\\])_)$/, 1, marks.em),
      style(/(?:^|[^~\\])(~~(?![\s~])[^~]*?(?<![\s~\\])~~)$/, 2, marks.strike),
      style(/(?:^|[^=\\])(==(?![\s=])[^=]*?(?<![\s=\\])==)$/, 2, marks.highlight),
      style(/(?:^|[^`\\])(`[^`\ufffc]+`)$/, 1, marks.mono),
      new InputRule(
        /(?<![\\$])\$(?!\s)((?:\\[^\n]|[^$\\\n\ufffc])+?)(?<!\s)\$$/,
        (state, m, start, end) => (formula(m[1]) ? state.tr.replaceWith(start, end, nodes.formula.create({ tex: m[1] }, null, state.doc.resolve(start).marks())) : null),
        { inCodeMark: false },
      ),
      new InputRule(
        /(?<!!)\[([^[\]\n]+)\]\(([^\s()]+(?:\([^\s()]*\)[^\s()]*)*)\)$/,
        (state, m, start, end) => {
          const href = safeHref(m[2]);
          if (!href) return null;
          const at = start + 1;
          return state.tr
            .delete(at + m[1].length, end)
            .addMark(at, at + m[1].length, marks.link.create({ href }))
            .delete(start, at)
            .removeStoredMark(marks.link);
        },
        { inCodeMark: false },
      ),
      new InputRule(
        /(?<!!)\[\[([^[\]\n|]+)(?:\|([^[\]\n]+))?\]\]$/,
        (state, m, start, end) => state.tr.replaceWith(start, end, nodes.ref.create({ target: m[1].trim(), words: m[2]?.trim() ?? "" })),
        { inCodeMark: false },
      ),
    ],
  });
