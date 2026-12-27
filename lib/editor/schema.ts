// What a note can hold in the editor (cloud/NOTES.md). `src` leads from a block
// to the characters it was read from (text.ts). How blocks look is in
// components/notes/editor; toDOM here is their plain form.
import { Schema, type DOMOutputSpec, type MarkSpec, type Node, type NodeSpec } from "prosemirror-model";

const src = { src: { default: null } };
const block = (spec: NodeSpec): NodeSpec => ({ group: "block", ...spec, attrs: { ...src, ...spec.attrs } });
const cell = (tag: "td" | "th", role: "cell" | "header_cell"): NodeSpec => ({
  content: "inline*",
  attrs: { colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null }, align: { default: null } },
  tableRole: role,
  isolating: true,
  toDOM: ({ attrs: { align } }): DOMOutputSpec => [tag, align ? { "data-align": align, style: "text-align:" + align } : {}, 0],
  parseDOM: [{ tag, getAttrs: (dom) => ({ align: (dom as HTMLElement).dataset.align || null }) }],
});

const nodes = {
  doc: { content: "block+" },
  text: { group: "inline" },
  paragraph: block({ content: "inline*", toDOM: () => ["p", 0], parseDOM: [{ tag: "p" }] }),
  heading: block({
    content: "inline*",
    attrs: { level: { default: 1, validate: "number" }, underlined: { default: false } },
    defining: true,
    toDOM: ({ attrs }) => ["h" + attrs.level, 0],
    parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ tag: "h" + level, attrs: { level } })),
  }),
  /** One item of a list. Items in a row are a list. */
  item: block({
    content: "block+",
    attrs: {
      list: { default: "bullet" },
      done: { default: false },
      /** The number it is written with. What is shown counts from the first of its row. */
      n: { default: null },
    },
    defining: true,
    toDOM: ({ attrs }) => ["div", { "data-item": attrs.list, ...(attrs.done ? { "data-done": "" } : {}) }, 0],
    parseDOM: [{ tag: "div[data-item]", getAttrs: (dom) => ({ list: (dom as HTMLElement).dataset.item, done: (dom as HTMLElement).dataset.done === "" }) }],
  }),
  quote: block({ content: "block+", defining: true, toDOM: () => ["blockquote", 0], parseDOM: [{ tag: "blockquote" }] }),
  /** `titled`: its first paragraph is the title. */
  callout: block({
    content: "block+",
    attrs: { type: { default: "note" }, meta: { default: "" }, fold: { default: "" }, titled: { default: false } },
    defining: true,
    toDOM: ({ attrs }) => ["div", { "data-callout": attrs.type }, 0],
  }),
  /** Its first paragraph is always seen. `open` is how it starts; what is open now is up to the device. */
  toggle: block({
    content: "paragraph block*",
    attrs: { open: { default: false }, html: { default: false } },
    defining: true,
    toDOM: () => ["div", { "data-toggle": "" }, 0],
  }),
  columns: block({ content: "column+", isolating: true, toDOM: () => ["div", { "data-columns": "" }, 0] }),
  column: { content: "block+", attrs: { ...src, width: { default: null } }, isolating: true, toDOM: () => ["div", { "data-column": "" }, 0] },
  code: block({
    content: "text*",
    marks: "",
    attrs: { lang: { default: "" }, meta: { default: "" } },
    code: true,
    defining: true,
    toDOM: () => ["pre", ["code", 0]],
    parseDOM: [{ tag: "pre", preserveWhitespace: "full" }],
  }),
  math: block({ atom: true, attrs: { tex: { default: "" } }, toDOM: ({ attrs }) => ["div", { "data-math": "" }, attrs.tex] }),
  table: block({ content: "row+", tableRole: "table", isolating: true, toDOM: () => ["table", ["tbody", 0]], parseDOM: [{ tag: "table" }] }),
  row: { content: "(cell | head)*", attrs: src, tableRole: "row", toDOM: () => ["tr", 0], parseDOM: [{ tag: "tr" }] },
  cell: cell("td", "cell"),
  head: cell("th", "header_cell"),
  rule: block({ toDOM: () => ["hr"], parseDOM: [{ tag: "hr" }] }),
  contents: block({ atom: true, toDOM: () => ["div", { "data-contents": "" }] }),
  /** `![[target|caption|width]]`: a picture, a drawing, a note, or something from a chat or the graph. */
  embed: block({
    atom: true,
    draggable: false,
    attrs: { target: {}, caption: { default: "" }, width: { default: null }, link: { default: false } },
    toDOM: ({ attrs }) => ["div", { "data-embed": attrs.target }, attrs.caption],
  }),
  /** A page of another site, in a frame or as a card. */
  frame: block({
    atom: true,
    draggable: false,
    attrs: { url: {}, title: { default: "" }, width: { default: null }, look: { default: "frame" } },
    toDOM: ({ attrs }) => ["p", ["a", { href: safeHref(attrs.url), rel: "noopener noreferrer nofollow" }, attrs.title || attrs.url]],
  }),
  /** Where a page of an imported PDF begins. `picture`: its words were read from its picture. */
  page: block({ atom: true, attrs: { n: {}, picture: { default: false } }, toDOM: ({ attrs }) => ["div", { "data-page": attrs.n }] }),
  footnote: block({ content: "block+", attrs: { label: {} }, defining: true, toDOM: ({ attrs }) => ["div", { "data-footnote": attrs.label }, 0] }),
  /** HTML, comments and the like, shown as they are written. */
  raw: block({ content: "text*", marks: "", attrs: { form: { default: "html" } }, code: true, defining: true, toDOM: () => ["pre", ["code", 0]] }),

  break: {
    group: "inline",
    inline: true,
    selectable: false,
    attrs: { form: { default: "\n" } },
    leafText: () => "\n",
    toDOM: () => ["br"],
    parseDOM: [{ tag: "br" }],
  },
  formula: {
    group: "inline",
    inline: true,
    atom: true,
    attrs: { tex: { default: "" }, big: { default: false } },
    leafText: ({ attrs }: Node) => "$" + attrs.tex + "$",
    toDOM: ({ attrs }) => ["span", { "data-formula": "" }, "$" + attrs.tex + "$"],
  },
  /** `[[target|words]]`: another note, a date, a chat or a proposition. */
  ref: {
    group: "inline",
    inline: true,
    atom: true,
    attrs: { target: {}, words: { default: "" } },
    leafText: ({ attrs }: Node) => attrs.words || attrs.target,
    toDOM: ({ attrs }) => ["span", { "data-ref": attrs.target }, attrs.words || attrs.target],
  },
  footref: {
    group: "inline",
    inline: true,
    atom: true,
    attrs: { label: {} },
    leafText: () => "",
    toDOM: ({ attrs }) => ["sup", { "data-footref": attrs.label }, attrs.label],
  },
  /** A picture or an embed in the middle of a line, by what is written there. */
  bit: { group: "inline", inline: true, atom: true, attrs: { raw: {}, words: { default: "" } }, leafText: ({ attrs }: Node) => attrs.words, toDOM: ({ attrs }) => ["span", attrs.words] },
} satisfies Record<string, NodeSpec>;

const tag = (name: string, more: MarkSpec = {}): MarkSpec => ({ toDOM: () => [name, 0], parseDOM: [{ tag: name }], ...more });
export const COLORS = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type Color = (typeof COLORS)[number];
const marks = {
  link: {
    attrs: { href: {}, title: { default: "" } },
    inclusive: false,
    toDOM: ({ attrs }) => ["a", { ...(safeHref(attrs.href) ? { href: safeHref(attrs.href) } : {}), rel: "noopener noreferrer nofollow", ...(attrs.title ? { title: attrs.title } : {}) }, 0],
  },
  /** `by` is what it is written with, when that isn't the usual. */
  strong: tag("strong", { attrs: { by: { default: "" } } }),
  em: tag("em", { attrs: { by: { default: "" } } }),
  strike: tag("s"),
  underline: tag("u"),
  highlight: tag("mark"),
  /** Colour of the words, or behind them. */
  tint: { attrs: { color: {}, behind: { default: false } }, excludes: "", toDOM: ({ attrs }) => [attrs.behind ? "mark" : "span", { class: attrs.color }, 0] },
  sub: tag("sub"),
  sup: tag("sup"),
  kbd: tag("kbd"),
  mono: tag("code", { code: true, inclusive: false }),
} satisfies Record<string, MarkSpec>;

/** The only addresses a link may lead to. */
export function safeHref(href: string): string {
  const to = String(href).trim();
  return /^(?:https?:\/\/|mailto:)[^\s]/i.test(to) && !/[\u0000-\u001f\u007f]/.test(to) ? to : "";
}

export const schema = new Schema<keyof typeof nodes, keyof typeof marks>({ nodes, marks });
export type Schemas = typeof schema;
/** The marks a colour can be, one of the words and one behind them. */
export const isColor = (color: string): color is Color => (COLORS as readonly string[]).includes(color);
/** Blocks with words of their own. */
export const isText = (node: Node) => node.type === schema.nodes.paragraph || node.type === schema.nodes.heading;
