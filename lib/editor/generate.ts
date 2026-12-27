// Notes made up by chance for the tests: well-formed ones, and lines thrown
// together so that every rule of blocks.ts meets every other. And changes to
// them such as the editor makes.
import { Fragment, type Node } from "prosemirror-model";
import { schema } from "./schema";
import { parse } from "./text";

/** The same numbers for the same seed. */
export function dice(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(next() * n);
  return { next, int, pick: <T>(list: readonly T[]) => list[int(list.length)], some: (chance: number) => next() < chance };
}
export type Dice = ReturnType<typeof dice>;

const WORDS = "light field normal vector the a of is grows prime cell sóng ánh sáng 数学 μ 3.5 x² e.g. don't (see) “quote” 100% C# a_b 2*3 $5 ~5 &amp; #tag https://example.com/a_b?c=d&e naïve 👩‍🔬".split(" ");
const STYLED = [
  "**bold**", "__bold__", "*soft*", "_soft_", "***both***", "~~gone~~", "`code`", "``a ` b``", "==lit==", "<u>under</u>", "H<sub>2</sub>O", "<kbd>Ctrl</kbd>", '<mark class="red">hot</mark>', '<span class="blue">cold</span>',
  "$x^2$", "$\\frac{a}{b}$", "$$\\sum_i i$$", "[[Note]]", "[[Note#Part|words]]", "[[n_Abc123def456]]", "[link](https://example.com)", '[link](https://example.com "title")', "[**bold** link](https://a.b/c_(d))", "<https://a.b>", "[^1]", "![[pic_Abc123def456.png|small|40]]", "![alt](https://a.b/c.png)",
  "\\*not\\*", "\\$5", "a\\_b", "<b>html</b>", "<i class='x'>odd</i>", "<blink>", "*open", "**open", "`open", "[open", "==open", "$open", "\\", "*a **b** c*", "**a *b* c**", "[x][ref]", "&lt;b&gt;", "%%hidden%%", "2 < 3", "a|b",
];
const line = (d: Dice, n = 8) => Array.from({ length: 1 + d.int(n) }, () => (d.some(0.25) ? d.pick(STYLED) : d.pick(WORDS))).join(d.some(0.03) ? "  " : " ");
const words = (d: Dice, n = 4) => Array.from({ length: 1 + d.int(n) }, () => d.pick(WORDS.slice(0, 12))).join(" ");
const inFront = (text: string, first: string, rest: string, empty = rest.trimEnd()) =>
  text
    .split("\n")
    .map((l, i) => (i ? (l ? rest + l : empty) : first + l))
    .join("\n");

function block(d: Dice, depth: number): string {
  const kind = d.int(depth > 2 ? 11 : 20);
  const paragraph = () => Array.from({ length: d.some(0.3) ? 2 + d.int(2) : 1 }, () => line(d)).join(d.pick(["\n", "\n", "  \n", "\\\n", "<br>"]));
  switch (kind) {
    case 0:
      return "#".repeat(1 + d.int(6)) + d.pick([" ", " ", "  "]) + line(d, 4) + d.pick(["", "", " #", " ##"]);
    case 1:
      return words(d) + "\n" + d.pick(["===", "---", "="]);
    case 2:
      return d.pick(["---", "***", "- - -", "___", "-----"]);
    case 3:
      return d.pick(["```js", "```", "~~~python title", "````glsl"]).replace(/^([`~]+)(.*)$/s, (_, f, i) => `${f}${i}\nlet a = \`${words(d)}\`;\n\n\tif (a) {\n  # x\n${f}`);
    case 4:
      return d.pick(["$$\nx = \\begin{aligned} a &= b \\\\ c &= d \\end{aligned}\n$$", "$$x^2$$", "$$\na\n\nb\n$$", "$$ a\n+ b $$"]);
    case 5: {
      const n = 1 + d.int(4);
      const cell = () => (d.some(0.15) ? "" : line(d, 3).replaceAll("|", "\\|").replaceAll("`open", "open"));
      const row = () => d.pick(["| ", "|  ", ""]) + Array.from({ length: n }, cell).join(d.pick([" | ", "|", "  |  "])) + d.pick([" |", "|", " |  "]);
      const marks = "|" + Array.from({ length: n }, () => d.pick(["---", ":--", "--:", ":-:", " - ", "-------"])).join("|") + "|";
      return [row(), marks, ...Array.from({ length: d.int(4) }, row)].join("\n");
    }
    case 6:
      return d.pick(["![[pic_Abc123def456.png|A caption|320]]", "![[Note]]", "![[Note#Part]]", "![[c_abc/d_def]]", "![[old picture.png]]", "![title](https://example.com/v?x=1)", '[A card](https://example.com/a "card")', "![alt|30](images/a.png)"]);
    case 7:
      return d.pick(["<div>\nraw *html*\n</div>", "<!-- page 12 -->", "<!-- a\n\ncomment -->", "%%\nhidden\n\nmore\n%%", "%%one%%", "[ref]: https://example.com 'x'", "[TOC]", "<iframe src=\"https://example.com/x\"></iframe>", "<details>\n<summary>More</summary>\n\n" + paragraph() + "\n\n</details>"]);
    case 8:
      return inFront(paragraph(), "[^" + (1 + d.int(3)) + "]: ", "    ", "");
    case 9:
    case 10:
      return paragraph();
    case 11:
    case 12:
      return inFront(blocks(d, depth + 1), d.pick(["> ", "> ", ">"]), d.pick(["> ", ">"]), ">");
    case 13: {
      const head = `[!${d.pick(["note", "tip", "Warning", "toggle", "quote|x"])}]${d.pick(["", "", "-", "+"])}${d.pick(["", " " + line(d, 4)])}`;
      return inFront(head + (d.some(0.85) ? "\n" + d.pick(["", "", "\n"]) + blocks(d, depth + 1) : ""), "> ", "> ", ">");
    }
    case 14: {
      const column = () => inFront(`[!column${d.pick(["", "|40"])}]\n` + blocks(d, depth + 1), "> ", "> ", ">");
      return inFront("[!columns]\n" + column() + "\n\n" + column(), "> ", "> ", ">");
    }
    default:
      return list(d, depth);
  }
}
function list(d: Dice, depth: number): string {
  const kind = d.int(4);
  const bullet = d.pick(["-", "*", "+"]);
  const tab = d.some(0.3);
  return Array.from({ length: 1 + d.int(4) }, (_, i) => {
    const mark = kind === 1 ? i + 1 + d.pick([".", ".", ")"]) : bullet;
    const gap = d.some(0.1) ? "   " : " ";
    const opening = mark + gap + (kind === 2 ? d.pick(["[ ] ", "[x] ", "[-] "]) : "");
    const pad = tab ? "\t" : " ".repeat((mark + gap).length);
    const more = d.some(depth > 2 ? 0 : 0.35) ? d.pick(["\n", "\n", "\n\n"]) + (d.some(0.7) ? list(d, depth + 1) : blocks(d, depth + 1)) : "";
    return inFront((d.some(0.05) ? "" : line(d)) + more, opening, pad, d.some(0.2) ? pad : "");
  }).join(d.some(0.15) ? "\n\n" : "\n");
}
function blocks(d: Dice, depth: number): string {
  let out = "";
  const n = 1 + d.int(depth ? 3 : 9);
  for (let i = 0; i < n; i++) out += (i ? d.pick(["\n\n", "\n\n", "\n\n", "\n\n", "\n\n\n", "\n  \n", "\n\n\n\n", "\n"]) : "") + block(d, depth);
  return out;
}
/** A note such as people write, with the ways of writing that differ between them. */
export function someNote(d: Dice) {
  const front = d.some(0.2) ? "---\ntags: [a, b]\nother: x # y\n---\n" + d.pick(["", "\n"]) : "";
  const text = front + d.pick(["", "", "\n"]) + blocks(d, 0) + d.pick(["", "\n", "\n\n"]);
  return d.some(0.08) ? text.replaceAll("\n", "\r\n") : text;
}

const STARTS = ["", "", "", "  ", "    ", "\t", "\t\t", "> ", ">", "> > ", "- ", "* ", "1. ", "7) ", "- [ ] ", "- [x] ", "      ", ">\t", "-\t", " - ", "[^a]: ", "# ", "|"];
const LINES = [
  "", "", "", " ", "text", "text", "more text  ", "---", "===", "```", "~~~", "$$", "$$x$$", "$$ x", "| a | b |", "|---|---|", "a | b", "- | -", "<div>", "</div>", "<!--", "-->", "%%", "[!note]", "[!note] Title", "[!toggle]- T", "[!columns]", "[!column]", "[!column|30]",
  "<details>", "<summary>S</summary>", "</details>", "![[Note]]", "[r]: /x", "[TOC]", "<!-- page 3 -->", "#", "# Head", "-", "1.", "- - x", "- ---", "***", "\\", "<br>", "\u00a0", "*a*", "**b", "`c`", "<b>d</b>", "[x](y)", "end\\",
];
/** Lines thrown together. */
export const noise = (d: Dice) => Array.from({ length: 1 + d.int(14) }, () => d.pick(STARTS) + (d.some(0.3) ? d.pick(STARTS) : "") + d.pick(LINES)).join(d.some(0.05) ? "\r\n" : "\n");

// Changes --------------------------------------------------------------------------
const { nodes, marks } = schema;
type Path = number[];
const at = (node: Node, path: Path): Node => path.reduce((n, i) => n.child(i), node);
const put = (node: Node, path: Path, by: Node[]): Node => {
  const [i, ...rest] = path;
  const children = kids(node);
  children.splice(i, 1, ...(rest.length ? [put(node.child(i), rest, by)] : by));
  return node.copy(Fragment.from(children));
};
const kids = (node: Node) => {
  const all: Node[] = [];
  node.forEach((n) => void all.push(n));
  return all;
};
/** Where the document's blocks are; tables and what is in them count as one. */
function places(node: Node, path: Path = []): Path[] {
  if (node.isTextblock || node.isLeaf || node.type === nodes.table) return [];
  return kids(node).flatMap((child, i) => [...(child.type === nodes.column ? [] : [[...path, i]]), ...places(child, [...path, i])]);
}
const isTitle = (doc: Node, path: Path) => path.at(-1) === 0 && at(doc, path.slice(0, -1)).type === nodes.toggle;
const some = (d: Dice) => {
  const made = parse(someNote(dice(d.int(1e9))).replace(/^---[\s\S]*?\n---\n/, ""));
  const from = d.int(made.length);
  return made.slice(from, from + 1 + d.int(2));
};
/** What a change left, made whole again as ProseMirror would. */
function whole(node: Node): Node | null {
  if (node.isTextblock || node.isLeaf || node.type === nodes.table) return node;
  const children = kids(node).flatMap((n) => whole(n) ?? []);
  if (node.type === nodes.toggle && children[0]?.type !== nodes.paragraph) children.unshift(nodes.paragraph.create());
  if (!children.length) return node.type === nodes.doc ? node.copy(Fragment.from(nodes.paragraph.create())) : null;
  return node.copy(Fragment.from(children));
}
const say = (d: Dice) => schema.text(words(d) + (d.some(0.3) ? d.pick([" *", " _x", "#", " [a]", "$", " <b>", ">", "- ", "1. ", "`", "==", "|", "  ", "\\", "!", "&amp;", ":"]) : ""));
const style = (d: Dice) =>
  d.pick([
    () => marks.strong.create(), () => marks.em.create(), () => marks.strike.create(), () => marks.underline.create(), () => marks.highlight.create(), () => marks.mono.create(), () => marks.sub.create(),
    () => marks.tint.create({ color: "red", behind: d.some(0.5) }), () => marks.link.create({ href: "https://example.com/a_(b)?c=d&e", title: "" }),
  ])();
const piece = (d: Dice) =>
  d.pick([() => nodes.formula.create({ tex: "x_1^2" }), () => nodes.break.create(), () => nodes.ref.create({ target: "Note", words: "" }), () => nodes.bit.create({ raw: "![[Note]]", words: "Note" }), () => nodes.formula.create({ tex: "\\sum", big: true }), () => nodes.footref.create({ label: "1" })])();

/** One change, by name. */
export function change(d: Dice, doc: Node): [name: string, doc: Node] {
  const all = places(doc);
  const path = d.pick(all);
  const node = at(doc, path);
  const free = !isTitle(doc, path);
  const text = node.type === nodes.paragraph || node.type === nodes.heading;
  const done = (name: string, by: Node[]): [string, Node] => [name, whole(put(doc, path, by))!];
  switch (d.int(12)) {
    case 0:
      if (free) return done("delete", []);
    case 1:
      if (free) return done("duplicate", [node, node]);
    case 2:
      if (free && d.some(0.5)) return done("paste", [node, ...some(d)]);
    case 3: {
      // Moved to where another block is, unless that is inside it.
      const to = d.pick(all);
      if (free && !isTitle(doc, to) && !path.every((n, i) => to[i] === n) && !to.every((n, i) => path[i] === n)) {
        const marked = put(doc, to, [nodes.raw.create({ form: "here" }), at(doc, to)]);
        const from = path.slice();
        const level = to.length - 1;
        if (from.length > level && to.slice(0, level).every((n, i) => from[i] === n) && from[level] >= to[level]) from[level]++;
        const without = put(marked, from, []);
        const here = places(without).find((p) => at(without, p).attrs.form === "here")!;
        return ["move", whole(put(without, here, [node]))!];
      }
    }
    case 4:
      if (text) {
        const cutAt = d.int(node.content.size + 1);
        return done("split", [node.cut(0, cutAt), node.cut(cutAt)]);
      }
    case 5:
      if (text && free) return done("turn into", [d.pick([() => nodes.heading.create({ ...node.attrs, level: 1 + d.int(6) }, node.content), () => nodes.paragraph.create({ src: node.attrs.src }, node.content), () => nodes.item.create({ list: d.pick(["bullet", "number", "todo"]) }, node), () => nodes.quote.create(null, node), () => nodes.toggle.create(null, nodes.paragraph.create(null, node.content))])()]);
    case 6:
      if (free) return done("wrap", [d.pick([() => nodes.quote.create(null, node), () => nodes.columns.create(null, [nodes.column.create(null, node), nodes.column.create(null, nodes.paragraph.create())]), () => nodes.callout.create({ type: "tip" }, node), () => nodes.item.create(null, [nodes.paragraph.create(null, say(d)), node])])()]);
    case 7:
      if (node.type === nodes.item) return done("item", [node.type.create({ ...node.attrs, list: d.pick(["bullet", "number", "todo"]), done: d.some(0.5) }, node.content)]);
    case 8:
      if (free && !node.isLeaf && !node.isTextblock && node.type !== nodes.table && node.type !== nodes.columns) return done("unwrap", kids(node));
    case 9:
      if (free) return done("empty", [node, nodes.paragraph.create()]);
    case 10:
      if (text && node.content.size) {
        const from = d.int(node.content.size);
        const to = from + 1 + d.int(node.content.size - from);
        const mark = style(d);
        const middle = kids(node.cut(from, to)).map((n) => (n.type === nodes.break ? n : n.mark(mark.addToSet(n.marks))));
        return done("style", [node.copy(Fragment.from([...kids(node.cut(0, from)), ...middle, ...kids(node.cut(to))]))]);
      }
    default: {
      if (!text) return done("type below", [node, nodes.paragraph.create(null, say(d))].slice(free ? 0 : 1));
      const from = d.int(node.content.size + 1);
      return done("type", [node.copy(node.cut(0, from).content.append(Fragment.from(d.some(0.7) ? say(d) : piece(d))).append(node.cut(from).content))]);
    }
  }
}
