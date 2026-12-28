// What "/" and "+" offer. A new kind of block is one more line here, and its
// look in views.ts or embeds.tsx.
import {
  AppWindow, AtSign, ChevronRight, Code, Columns2, Columns3, GitFork, Heading1, Heading2, Heading3, Image, Lightbulb, Link2, List, ListOrdered, ListTodo, ListTree, MessageSquare, Minus, SquareKanban, NotebookPen, PenTool, Quote, Radical, Sigma, Smile, Superscript, Table, Type,
} from "lucide-react";
import { lineBeside, toColumns, toggleLook, turnInto, type Look } from "@/lib/editor/commands";
import { schema } from "@/lib/editor/schema";
import { TextSelection } from "prosemirror-state";
import { putDatabase } from "@/components/database/make";
import type { NoteEditor } from "./engine";
import type { Choice } from "./ui";

const { nodes } = schema;
export type More = { picture: () => void; draw: () => void };
export const looks: { id: string; label: string; look: Look; icon: React.ReactNode; hint?: string; words?: string }[] = [
  { id: "text", label: "Text", look: { to: "text" }, icon: <Type />, words: "paragraph plain" },
  { id: "h1", label: "Heading 1", look: { to: "heading", level: 1 }, icon: <Heading1 />, hint: "#", words: "title h1 header" },
  { id: "h2", label: "Heading 2", look: { to: "heading", level: 2 }, icon: <Heading2 />, hint: "##", words: "h2 header" },
  { id: "h3", label: "Heading 3", look: { to: "heading", level: 3 }, icon: <Heading3 />, hint: "###", words: "h3 header" },
  { id: "bullet", label: "Bulleted list", look: { to: "bullet" }, icon: <List />, hint: "-", words: "ul unordered points" },
  { id: "number", label: "Numbered list", look: { to: "number" }, icon: <ListOrdered />, hint: "1.", words: "ol ordered" },
  { id: "todo", label: "To-do list", look: { to: "todo" }, icon: <ListTodo />, hint: "[]", words: "todo task checkbox check" },
  { id: "toggle", label: "Toggle", look: { to: "toggle" }, icon: <ChevronRight />, words: "fold collapse details" },
  { id: "quote", label: "Quote", look: { to: "quote" }, icon: <Quote />, hint: ">", words: "blockquote citation" },
  { id: "callout", label: "Callout", look: { to: "callout" }, icon: <Lightbulb />, words: "tip note warning info box" },
  { id: "code", label: "Code", look: { to: "code" }, icon: <Code />, hint: "```", words: "snippet program" },
];
export function table(rows: number, columns: number) {
  const row = (type: typeof nodes.cell | typeof nodes.head) => nodes.row.create(null, Array.from({ length: columns }, () => type.create()));
  return nodes.table.create(null, Array.from({ length: rows }, (_, i) => row(i ? nodes.cell : nodes.head)));
}
export function blockItems(editor: NoteEditor, more: More): Choice[] {
  const basic = looks.map(({ id, label, look, icon, hint, words }): Choice => ({
    id, label, icon, hint, words, group: "Basic",
    run: () => {
      editor.clear();
      // Words that are there stay as they are, and the new block comes below.
      const { $from, empty } = editor.view.state.selection;
      if (empty && $from.parent.content.size) editor.run(lineBeside(true));
      editor.run(look.to === "text" ? turnInto(look) : toggleLook(look));
    },
  }));
  const ask = (insert: "chat" | "graph" | "note" | "database" | "link") => () => {
    editor.clear();
    editor.ui.setState({ insert });
  };
  const inline = (sign: string) => () => {
    editor.clear();
    editor.change((tr) => tr.insertText(sign));
    editor.view.focus();
  };
  return [
    ...basic,
    { id: "divider", label: "Divider", icon: <Minus />, hint: "---", words: "rule line hr separator", group: "Basic", run: () => editor.putIn([nodes.rule.create()], (tr) => {
      const at = tr.selection.to;
      return at < tr.doc.content.size ? tr.setSelection(TextSelection.near(tr.doc.resolve(at))) : tr;
    }) },
    { id: "table", label: "Table", icon: <Table />, words: "grid cells rows columns", group: "Basic", run: () => editor.putIn([table(3, 3)]) },
    { id: "database", label: "Database", icon: <SquareKanban />, words: "table board calendar gallery list kanban tracker properties", group: "Basic", run: () => putDatabase(editor) },
    { id: "columns2", label: "2 columns", icon: <Columns2 />, words: "layout side by side", group: "Basic", run: () => (editor.clear(), editor.run(toColumns(2))) },
    { id: "columns3", label: "3 columns", icon: <Columns3 />, words: "layout side by side", group: "Basic", run: () => (editor.clear(), editor.run(toColumns(3))) },
    { id: "math", label: "Formula", icon: <Radical />, hint: "$$", words: "equation latex math maths tex block", group: "Maths", run: () => editor.putIn([nodes.math.create()], (tr) => tr.setMeta("edit", tr.selection.from)) },
    { id: "formula", label: "Formula in the line", icon: <Sigma />, hint: "$", words: "inline equation latex math maths tex", group: "Maths", run: () => editor.formula() },
    { id: "picture", label: "Picture", icon: <Image />, words: "image photo upload file", group: "Media", run: () => (editor.clear(), more.picture()) },
    { id: "draw", label: "Drawing", icon: <PenTool />, words: "sketch whiteboard excalidraw draw", group: "Media", run: () => (editor.clear(), more.draw()) },
    { id: "frame", label: "Video or page", icon: <AppWindow />, words: "embed youtube vimeo web link bookmark card iframe", group: "Media", run: ask("link") },
    { id: "note", label: "Another note", icon: <NotebookPen />, words: "embed transclude page", group: "Learnbetter", run: ask("note") },
    { id: "shown", label: "Existing database", icon: <SquareKanban />, words: "linked view table board", group: "Learnbetter", run: ask("database") },
    { id: "graph", label: "Piece of your graph", icon: <GitFork />, words: "proposition knowledge embed", group: "Learnbetter", run: ask("graph") },
    { id: "chat", label: "From a chat", icon: <MessageSquare />, words: "diagram interactive sketch embed conversation", group: "Learnbetter", run: ask("chat") },
    { id: "mention", label: "Link to a note", icon: <Link2 />, hint: "[[", words: "mention page reference", group: "In the line", run: inline("[[") },
    { id: "date", label: "Date", icon: <AtSign />, hint: "@", words: "today tomorrow day time mention", group: "In the line", run: inline("@") },
    { id: "emoji", label: "Emoji", icon: <Smile />, hint: ":", words: "smile icon", group: "In the line", run: () => (editor.clear(), pickEmoji(editor)) },
    { id: "footnote", label: "Footnote", icon: <Superscript />, words: "reference source note", group: "In the line", run: () => footnote(editor) },
    { id: "contents", label: "Table of contents", icon: <ListTree />, words: "toc outline headings", group: "Page", run: () => editor.putIn([nodes.contents.create()]) },
  ];
}

function footnote(editor: NoteEditor) {
  editor.clear();
  const used = new Set<string>();
  editor.view.state.doc.descendants((n) => void ((n.type === nodes.footnote || n.type === nodes.footref) && used.add(n.attrs.label)));
  let n = 1;
  while (used.has(String(n))) n++;
  editor.change((tr) => {
    tr.replaceSelectionWith(nodes.footref.create({ label: String(n) }), false);
    const end = tr.doc.content.size;
    tr.insert(end, nodes.footnote.create({ label: String(n) }, nodes.paragraph.create()));
    return tr.setSelection(TextSelection.create(tr.doc, end + 2)).scrollIntoView();
  });
  editor.view.focus();
}
export async function pickEmoji(editor: NoteEditor) {
  const { emojis } = await import("./emoji");
  const { from } = editor.view.state.selection;
  editor.ui.setState({
    picker: {
      at: () => editor.rect(from),
      label: "Emoji",
      choices: emojis().map(({ emoji, name, words }) => ({ id: emoji, label: name, icon: emoji, words, run: () => editor.change((tr) => tr.insertText(emoji)) })),
    },
  });
}
