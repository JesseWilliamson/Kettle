// Copying gives Markdown and rich text, pasting gives blocks. What comes from
// elsewhere is read in a document that runs and loads nothing, and only what
// the schema knows gets through (cloud/NOTES.md).
import { DOMParser as Reader, DOMSerializer, Fragment, Slice, type Node, type ParseRule } from "prosemirror-model";
import { TextSelection, type EditorState, type Transaction } from "prosemirror-state";
import { isInTable } from "prosemirror-tables";
import { insertBlocks, plainWords } from "./commands";
import { languageOf } from "./rules";
import { safeHref, schema } from "./schema";
import { blocksOf } from "./selection";
import { childrenOf, loose, parse, writeBlocks, type Source } from "./text";

const { nodes, marks } = schema;
const OWN = "data-learnbetter-note";

// Copying --------------------------------------------------------------------------
const list = (fragment: Fragment) => {
  const all: Node[] = [];
  fragment.forEach((n) => void all.push(n));
  return all;
};
/** The blocks of a slice, of which the first and last may be cut. */
function blocksIn(slice: Slice): Node[] {
  let { content } = slice;
  let depth = slice.openStart;
  while (depth > 1 && content.childCount === 1 && !content.firstChild!.isTextblock && content.firstChild!.type !== nodes.table) {
    content = content.firstChild!.content;
    depth--;
  }
  const all = list(content);
  if (!all.length) return [];
  if (all[0].isInline) return [nodes.paragraph.create(null, content)];
  if (all[0].type === nodes.row) return [nodes.table.create(null, content)];
  if (all[0].type === nodes.cell || all[0].type === nodes.head) return [nodes.table.create(null, nodes.row.create(null, content))];
  if (all[0].type === nodes.column) return all.flatMap(childrenOf);
  return all;
}
/** As Markdown. */
export function textOf(slice: Slice, source?: Source): string {
  const all = blocksIn(slice);
  // Words from inside a heading or code are just words.
  if (all.length === 1 && slice.openStart && all[0].isTextblock) {
    const [only] = all;
    return only.type.spec.code ? only.textContent : writeBlocks([nodes.paragraph.create(null, only.content)], source);
  }
  return writeBlocks(all, source);
}
class Rich extends DOMSerializer {
  serializeFragment(fragment: Fragment, options: { document?: Document } = {}, target?: HTMLElement | DocumentFragment) {
    const out = super.serializeFragment(fragment, options, target) as HTMLElement | DocumentFragment;
    if (target) return out;
    tidyLists(out, options.document ?? document);
    out.querySelector("*")?.setAttribute(OWN, "");
    return out;
  }
}
/** Items beside each other become a list as other programs know it. */
function tidyLists(root: ParentNode & globalThis.Node, doc: Document) {
  for (const item of [...root.querySelectorAll<HTMLElement>("div[data-item]")].reverse()) {
    const kind = item.dataset.item!;
    const li = doc.createElement("li");
    if (kind === "todo") {
      const box = doc.createElement("input");
      box.type = "checkbox";
      if (item.dataset.done === "") box.setAttribute("checked", "");
      li.append(box, " ");
    }
    li.append(...item.childNodes);
    const tag = kind === "number" ? "ol" : "ul";
    const next = item.nextElementSibling;
    if (next?.localName === tag) {
      next.prepend(li);
      item.remove();
    } else {
      const holder = doc.createElement(tag);
      holder.append(li);
      item.replaceWith(holder);
    }
  }
}
export const rich = new Rich(DOMSerializer.nodesFromSchema(schema), DOMSerializer.marksFromSchema(schema));

// Pasting --------------------------------------------------------------------------
const DROP = "script,style,noscript,template,iframe,object,embed,form,svg,canvas,video,audio,link,meta,title,head,button,select,textarea,.katex-html,[aria-hidden=true]:not(.katex *)";
const bold = (value: string) => /^(bold|bolder|[6-9]\d\d)$/.test(value) && null;
const on = (test: RegExp) => (value: string) => (test.test(value) ? null : false);
const listOf = (dom: HTMLElement) => {
  const box = dom.querySelector<HTMLInputElement>(":scope > input[type=checkbox], :scope > label > input[type=checkbox], :scope > p > input[type=checkbox]");
  const checked = dom.getAttribute("aria-checked") ?? dom.dataset.checked;
  if (box || checked != null) return { list: "todo", done: box ? box.hasAttribute("checked") : checked === "true" };
  const holder = dom.parentElement;
  if (holder?.localName !== "ol") return { list: "bullet" };
  return { list: "number", ...(holder.firstElementChild === dom ? { n: Number(holder.getAttribute("start")) || 1 } : {}) };
};
const more: ParseRule[] = [
  { tag: "li", node: "item", getAttrs: listOf },
  { tag: "ul", ignore: false, skip: true },
  { tag: "ol", ignore: false, skip: true },
  { tag: "div[data-math]", node: "math", getAttrs: (dom) => ({ tex: dom.textContent }) },
  { tag: "span[data-formula]", node: "formula", getAttrs: (dom) => ({ tex: dom.textContent!.replace(/^\$+|\$+$/g, "") }) },
  { tag: "pre", node: "code", preserveWhitespace: "full", getAttrs: (dom) => ({ lang: languageOf(/(?:language-|lang-)([\w+#-]+)/.exec(dom.innerHTML.slice(0, 300) + " " + dom.className)?.[1] ?? dom.dataset.language ?? "") }) },
  { tag: "div[data-toggle]", node: "toggle" },
  { tag: "div[data-callout]", node: "callout", getAttrs: (dom) => ({ type: dom.dataset.callout || "note" }) },
  { tag: "div[data-frame]", node: "frame", getAttrs: (dom) => ({ url: dom.dataset.frame, title: dom.textContent }) },
  { tag: "a[href]", mark: "link", getAttrs: (dom) => (safeHref(dom.getAttribute("href")!) ? { href: safeHref(dom.getAttribute("href")!) } : false) },
  { tag: "b", mark: "strong", getAttrs: (dom) => (/font-weight:\s*(normal|400)/.test(dom.getAttribute("style") ?? "") ? false : null) },
  { style: "font-weight", mark: "strong", getAttrs: bold as any },
  { tag: "i", mark: "em" },
  { style: "font-style", mark: "em", getAttrs: on(/^italic$/) },
  { tag: "del", mark: "strike" },
  { tag: "strike", mark: "strike" },
  { style: "text-decoration", mark: "strike", getAttrs: on(/line-through/) },
  { tag: "ins", mark: "underline" },
];
export const reader = new Reader(schema, [...more, ...Reader.fromSchema(schema).rules.filter((r) => r.tag !== "pre" && r.tag !== "table")]);

/** Brings what other pages write into a form the reader knows. */
function prepare(html: string): HTMLElement {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const { body } = doc;
  const element = (tag: string, data: Record<string, string>, text = "") => {
    const made = doc.createElement(tag);
    for (const [name, value] of Object.entries(data)) made.setAttribute("data-" + name, value);
    made.textContent = text;
    return made;
  };
  // Formulas say in a note of their own what they were written as.
  for (const shown of body.querySelectorAll(".katex-display, .katex, mjx-container, math")) {
    if (!body.contains(shown)) continue;
    const tex = shown.querySelector('annotation[encoding="application/x-tex"]')?.textContent ?? shown.getAttribute("data-tex") ?? shown.getAttribute("alttext");
    if (tex) shown.replaceWith(shown.matches('.katex-display, [display="true"], [display="block"]') ? element("div", { math: "" }, tex.trim()) : element("span", { formula: "" }, tex.trim()));
  }
  for (const gone of body.querySelectorAll(DROP)) gone.remove();
  for (const picture of body.querySelectorAll("img")) {
    const url = safeHref(picture.getAttribute("src") ?? "");
    if (/^https:/i.test(url)) picture.replaceWith(element("div", { frame: url }, picture.getAttribute("alt") ?? ""));
    else picture.remove();
  }
  for (const details of body.querySelectorAll("details")) {
    const title = doc.createElement("p");
    const summary = details.querySelector(":scope > summary");
    title.append(...(summary?.childNodes ?? []));
    summary?.remove();
    const toggle = element("div", { toggle: "" });
    toggle.append(title, ...details.childNodes);
    details.replaceWith(toggle);
  }
  for (const table of [...body.querySelectorAll("table")].reverse()) square(table, doc);
  return body;
}
/** A table with equally long rows. One that only arranges a page is taken apart. */
function square(table: HTMLTableElement, doc: Document) {
  const rows = [...table.querySelectorAll("tr")].filter((r) => r.closest("table") === table);
  const grid = rows.map((r) => [...r.cells].flatMap((c) => [c, ...Array.from({ length: Math.min(50, c.colSpan) - 1 }, () => null)]));
  const width = Math.max(0, ...grid.map((r) => r.length));
  if (width < 1 || (rows.length === 1 && width === 1) || table.querySelector("table")) {
    const all = doc.createElement("div");
    for (const cell of table.querySelectorAll("td, th")) {
      const part = doc.createElement("div");
      part.append(...cell.childNodes);
      all.append(part);
    }
    return table.replaceWith(all);
  }
  const titled = !!table.tHead || grid[0].every((c) => !c || c.localName === "th") || table.querySelector("th") === null;
  const next = doc.createElement("table");
  grid.forEach((row, i) => {
    const tr = doc.createElement("tr");
    for (let k = 0; k < width; k++) {
      const cell = doc.createElement(titled && !i ? "th" : "td");
      const from = row[k];
      const align = from && (from.style.textAlign || from.getAttribute("align"));
      if (align && /^(left|center|right)$/.test(align)) cell.dataset.align = align;
      if (from) {
        from.querySelectorAll("p + p, div + div").forEach((p) => p.before(doc.createElement("br")));
        cell.append(...from.childNodes);
      }
      tr.append(cell);
    }
    next.append(tr);
  });
  table.replaceWith(next);
}
export function blocksFromHtml(html: string): Node[] {
  const all = childrenOf(reader.parse(prepare(html)));
  // Empty lines come from how a page is laid out.
  return all.filter((n, i) => !(n.type === nodes.paragraph && !plainWords(n).trim() && !n.childCount) && !(n.isTextblock && !n.type.spec.code && !n.textContent.trim() && n.childCount < 2 && !n.firstChild?.isAtom && i >= 0));
}
/** Whether it says more than its plain text. */
const RICH = /<(?:h[1-6]|ul|ol|li|table|blockquote|pre|a\s|b[\s>]|strong|em|i[\s>]|code|img|details|hr|math|del|s>|mark)|class="katex|font-weight:\s*(?:bold|[67]00)|font-style:\s*italic/i;

/** Cells copied from a spreadsheet, as text. */
function cellsFrom(text: string): Node | null {
  const rows = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n").map((r) => r.split("\t"));
  const width = rows[0].length;
  if (width < 2 || (rows.length < 2 && width < 3) || rows.some((r) => r.length !== width)) return null;
  return nodes.table.create(null, rows.map((row, i) => nodes.row.create(null, row.map((t) => (i ? nodes.cell : nodes.head).create(null, t.trim() ? schema.text(t.trim()) : null)))));
}
export type Pasted = { html: string; text: string; /** With Shift: only the words. */ plain?: boolean };
export function blocksFrom({ html, text, plain }: Pasted): Node[] {
  text = text.replace(/\r\n?/g, "\n");
  if (plain) return text.split(/\n{2,}/).map((part) => nodes.paragraph.create(null, part.split("\n").flatMap((line, i) => [...(i ? [nodes.break.create()] : []), ...(line ? [schema.text(line)] : [])])));
  if (html.includes(OWN) && text) return parse(text);
  const language = /"mode"\s*:\s*"([\w+-]+)"/.exec(html)?.[1];
  if (/vscode-/.test(html) && text.includes("\n")) return [nodes.code.create({ lang: languageOf(language ?? "") }, schema.text(text.replace(/\n$/, "")))];
  if (html && RICH.test(html)) {
    const all = blocksFromHtml(html);
    // Markdown that some page shows as it is written is still Markdown.
    const written = /^(?:#{1,6} |[-*] |\d+\. |> |```|\$\$|\|)/m.test(text) && all.every((n) => n.type === nodes.paragraph || n.type === nodes.code);
    if (all.length && !written) return all;
  }
  const table = text.includes("\t") ? cellsFrom(text) : null;
  return table ? [table] : text ? parse(text) : [];
}
/** Puts blocks where the cursor is. */
export function pasteBlocks(state: EditorState, all: Node[], tr: Transaction = state.tr): Transaction {
  all = all.map(loose);
  if (!all.length) return tr;
  tr.setMeta("paste", true);
  const { $from } = tr.selection;
  const inlineOnly = isInTable(state) || $from.parent.type === nodes.heading;
  if (inlineOnly) {
    const parts = all.flatMap((n, i) => {
      const own = n.isTextblock && !n.type.spec.code ? childrenOf(n) : n.textContent ? [schema.text(n.textContent.replace(/\n/g, " "))] : [];
      return own.length ? [...(i ? [nodes.break.create({ form: "<br>" })] : []), ...own] : [];
    });
    return tr.replaceSelection(new Slice(Fragment.from(parts), 0, 0)).scrollIntoView();
  }
  if (all.length === 1 && all[0].type === nodes.paragraph) return tr.replaceSelection(new Slice(Fragment.from(all), 1, 1)).setStoredMarks([]).scrollIntoView();
  if (!(tr.selection instanceof TextSelection)) return tr.replaceSelection(new Slice(Fragment.from(all), 0, 0)).scrollIntoView();
  if (!tr.selection.empty) tr.deleteSelection();
  const $at = tr.selection.$from;
  const holder = $at.depth > 1 ? $at.node(-1) : null;
  const ends = (pos: number) => {
    const $end = tr.doc.resolve(pos);
    const near = TextSelection.findFrom($end, -1, true);
    if (near) tr.setSelection(near);
    return tr.scrollIntoView();
  };
  // Items join the list they are pasted into.
  if (holder?.type === nodes.item && $at.index(-1) === 0 && all.every((n) => n.type === nodes.item)) {
    const vacant = !$at.parent.content.size && holder.childCount === 1;
    const at = vacant ? $at.before(-1) : $at.after(-1);
    tr.replaceWith(at, vacant ? $at.after(-1) : at, all);
    return ends(at + all.reduce((n, b) => n + b.nodeSize, 0));
  }
  const vacant = !$at.parent.content.size && $at.parent.type === nodes.paragraph;
  if (!vacant && all[0].type === nodes.paragraph) {
    // The first words go on where the cursor is, what was behind it follows.
    const behind = $at.parent.content.cut($at.parentOffset);
    const at = $at.pos;
    tr.delete(at, $at.end());
    tr.insert(at, all[0].content);
    const after = tr.doc.resolve(at).after();
    const rest = [...all.slice(1), ...(behind.size ? [nodes.paragraph.create(null, behind)] : [])];
    tr.insert(after, rest);
    return ends(after + rest.reduce((n, b) => n + b.nodeSize, 0) - (behind.size ? behind.size + 2 : 0));
  }
  const range = blocksOf(tr.selection)!;
  const start = vacant ? range.from : range.to;
  insertBlocks(state, all, tr);
  return ends(Math.min(tr.doc.content.size, start + all.reduce((n, b) => n + b.nodeSize, 0)));
}
