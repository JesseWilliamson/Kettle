// @vitest-environment node
import { expect, test } from "vitest";
import { Fragment, type Node } from "prosemirror-model";
import type { Line } from "./blocks";
import { change, dice, noise, someNote } from "./generate";
import { safeHref, schema } from "./schema";
import { alike, isEmpty, open, parse, write, writeBlocks, type Source } from "./text";

const { nodes, marks } = schema;
/** A document in short: names with what isn't usual about them, and what is inside. */
function short(node: Node): string {
  const said = Object.entries(node.attrs).filter(([key, v]) => v !== node.type.spec.attrs![key].default && !["src", "form", "by"].includes(key));
  const more = said.map(([k, v]) => (v === true ? " " + k : ` ${k}=${v}`)).join("");
  if (node.isText) return node.marks.reduce((t, m) => `${m.type.name}${Object.values(m.attrs).filter((v) => v && !["_", "b", "i"].includes(v)).map((v) => " " + v).join("")}<${t}>`, node.text!);
  const inside: string[] = [];
  node.forEach((n) => void inside.push(short(n)));
  const name = { paragraph: "p", heading: "h" }[node.type.name] ?? node.type.name;
  if (node.type === nodes.break) return "/";
  return `${name}${more}${node.isLeaf ? "" : `(${inside.join(node.inlineContent ? "" : " ")})`}`;
}
const read = (text: string) => {
  const all: string[] = [];
  open(text).doc.forEach((n) => void all.push(short(n)));
  return all.join(" ");
};

test("every form is read as it is meant", () => {
  const forms: Record<string, string> = {
    "": "p()",
    "one\ntwo  \nthree\n\nfour\n\n\n\nfive": "p(one/two/three) p(four) p() p() p(five)",
    "# One #\n### Three\nTwo\n---\nOne\n===\n#none\n####### none": "h(One) h level=3(Three) h level=2 underlined(Two) h underlined(One) p(#none/####### none)",
    "- a\n  - b\n\n    more\n- c\n\n3. d\n4) e\n- [ ] f\n- [x] g\n- [-] h": "item(p(a) item(p(b) p(more))) item(p(c)) item list=number n=3(p(d)) item list=number n=4(p(e)) item list=todo(p(f)) item list=todo done(p(g)) item list=todo done(p(h))",
    "- a\n\t- b\n\t\t1. c": "item(p(a) item(p(b) item list=number n=1(p(c))))",
    "> a\nb\n>\n> - c\n\n> d": "quote(p(a/b) item(p(c))) quote(p(d))",
    "> [!tip] A *title*\n> text\n\n> [!NOTE]+\n> text": "callout type=tip titled(p(A em<title>) p(text)) callout fold=+(p(text))",
    "> [!toggle]- More\n> text\n\n> [!toggle]+": "toggle(p(More) p(text)) toggle open(p())",
    "<details open>\n<summary>More</summary>\n\ntext\n\n</details>": "toggle open html(p(More) p(text))",
    "> [!columns]\n> > [!column|30]\n> > a\n>\n> > [!column]\n> > b": "columns(column width=30(p(a)) column(p(b)))",
    "```js title\nlet a;\n\n  b\n```\n\n    old": "code lang=js meta=title(let a;\n\n  b) code(old)",
    "$$\n\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned}\n$$\n$$x$$": "math tex=\\begin{aligned}\na &= b \\\\\nc &= d\n\\end{aligned} math tex=x",
    "| a | b |\n|:--|--:|\n| $\\|x\\|$ | 1<br>2 |\nc | d \\| e": "table(row(head align=left(a) head align=right(b)) row(cell align=left(formula tex=|x|) cell align=right(1/2)) row(cell align=left(c) cell align=right(d | e)))",
    "|  |  |\n|---|---|\n| a | b |": "table(row(cell(a) cell(b)))",
    "a\n\n---\n[TOC]\n<!-- page 12 -->\ntext\n\n<!-- page 13, from the picture -->": "p(a) rule contents page n=12 p(text) page n=13 picture",
    "Said[^1].\n\n[^1]: Here.\n\n    More.": "p(Saidfootref label=1.) footnote label=1(p(Here.) p(More.))",
    "**b** __b__ *i* _i_ ~~s~~ ~5 `c` ==h== <u>u</u> <sub>1</sub> <kbd>K</kbd> <mark class=\"red\">m</mark> <span class='blue'>s</span>":
      "p(strong<b> strong<b> em<i> em<i> strike<s> ~5 mono<c> highlight<h> underline<u> sub<1> kbd<K> tint red true<m> tint blue<s>)",
    "$x_1$, $5 and $6, \\$7, $$\\sum$$ in": "p(formula tex=x_1, $5 and $6, $7, formula tex=\\sum big in)",
    "[a](https://a.b/c_(d) \"t\") https://c.d <me@e.f> [[N]] [[N#H|w]] [[2026-12-27]]":
      "p(link https://a.b/c_(d) t<a> link https://c.d<https://c.d> link mailto:me@e.f<me@e.f> ref target=N ref target=N#H words=w ref target=2026-12-27)",
    "[a][r]\n\n[r]: https://a.b": "p(link https://a.b<a>) raw([r]: https://a.b)",
    "![[pic_Abc123def456.png|A caption|320]]\n![[Note#Part]]\n![[c_1/d_2]]\n![alt|40](old/a.png)":
      "embed target=pic_Abc123def456.png caption=A caption width=320 embed target=Note#Part embed target=c_1/d_2 embed target=old/a.png caption=alt width=40 link",
    "a ![[N]] b\n\n![Film](https://a.b/v?x=1)\n\n[Page](https://a.b \"card\")\n<iframe src=\"https://a.b/c?d=1&amp;e\"></iframe>":
      "p(a bit raw=![[N]] words=N b) frame url=https://a.b/v?x=1 title=Film frame url=https://a.b title=Page look=card frame url=https://a.b/c?d=1&e",
    "<div onclick=\"x()\">\n*a*\n</div>\n\n%%\nhid\n\nden\n%%\n\n&lt;b&gt; <blink>": 'raw(<div onclick="x()">\n*a*\n</div>) raw(%%\nhid\n\nden\n%%) p(<b> <blink>)',
    "---\ntags: [a]\n---\n\ntext": "p(text)",
  };
  for (const [text, want] of Object.entries(forms)) expect(read(text), text).toBe(want);
});

const plain = (...words: (string | Node)[]) => nodes.paragraph.create(null, words.map((w) => (typeof w === "string" ? schema.text(w) : w)));
const say = (text: string, ...on: (keyof typeof marks)[]) => schema.text(text, on.map((m) => marks[m].create(m === "tint" ? { color: "red" } : m === "link" ? { href: "https://a.b/c d" } : null)));
test("new blocks are written the way people write them", () => {
  const item = (list: string, ...content: Node[]) => nodes.item.create({ list }, content);
  const cell = (...words: (string | Node)[]) => nodes.cell.create(null, plain(...words).content);
  const forms: [Node[], string][] = [
    [[nodes.heading.create({ level: 2 }, schema.text("A #tag")), plain("one", nodes.break.create(), "two"), plain(), plain("three")], "## A #tag\n\none\ntwo\n\n\nthree"],
    [[item("bullet", plain("a"), item("number", plain("b")), item("number", plain("c"))), item("todo", plain("d"))], "- a\n  1. b\n  2. c\n- [ ] d"],
    [[nodes.toggle.create({ open: true }, [plain("T"), plain("in"), nodes.code.create({ lang: "js" }, schema.text("a\n\nb"))])], "> [!toggle]+ T\n> in\n>\n> ```js\n> a\n>\n> b\n> ```"],
    [[nodes.callout.create({ type: "tip" }, plain("in"))], "> [!tip]\n> in"],
    [[nodes.columns.create(null, [nodes.column.create({ width: 40 }, plain("a")), nodes.column.create(null, [plain("b"), item("bullet", plain("c"))])])], "> [!columns]\n> > [!column|40]\n> > a\n>\n> > [!column]\n> > b\n> >\n> > - c"],
    [[nodes.table.create(null, [nodes.row.create(null, [nodes.head.create({ align: "center" }, schema.text("a|b"))]), nodes.row.create(null, cell(nodes.formula.create({ tex: "|x| \\| y" }), nodes.break.create(), "z"))])], "| a\\|b |\n| :-: |\n| $\\|x\\| \\Vert y$<br>z |"],
    [[nodes.table.create(null, nodes.row.create(null, [cell("a"), cell("b")]))], "|  |  |\n| --- | --- |\n| a | b |"],
    [[nodes.math.create({ tex: "a\nb" }), nodes.rule.create(), nodes.contents.create(), nodes.page.create({ n: "3", picture: true })], "$$\na\nb\n$$\n\n---\n\n[TOC]\n\n<!-- page 3, from the picture -->"],
    [[plain("a", nodes.footref.create({ label: "1" })), nodes.footnote.create({ label: "1" }, [plain("b"), plain("c")]), nodes.footnote.create({ label: "2" }, plain("d"))], "a[^1]\n\n[^1]: b\n\n    c\n[^2]: d"],
    [[nodes.embed.create({ target: "draw_1", caption: "A | b", width: 90 }), nodes.frame.create({ url: "https://a.b/(c", title: "T" }), nodes.frame.create({ url: "https://a.b", look: "card" })], '![[draw_1|A | b|90]]\n\n![T](<https://a.b/(c>)\n\n[a.b](https://a.b "card")'],
    [[plain(say("a", "strong"), say(" b", "strong", "em"), " ", say("c`d", "mono"), " ", say("e", "tint"), say(" f ", "highlight"), say("g", "link"))], '**a *b*** ``c`d`` <span class="red">e</span> ==f== [g](<https://a.b/c d>)'],
  ];
  for (const [blocks, want] of forms) {
    const text = writeBlocks(blocks);
    expect(text).toBe(want);
    expect(alike(open(text).doc, nodes.doc.create(null, blocks)), want).toBe(true);
  }
});

test("only what would mean something else is escaped", () => {
  const forms: [string, string][] = [
    ["2 * 3 * 4 and a_b_c", "2 * 3 * 4 and a_b_c"],
    ["*this* isn't", "\\*this\\* isn't"],
    ["costs $5 to $6", "costs $5 to $6"],
    ["from $a$", "from \\$a\\$"],
    ["1. not a list", "1\\. not a list"],
    ["- nor this", "\\- nor this"],
    ["# nor that", "\\# nor that"],
    ["#tag stays", "#tag stays"],
    ["> no", "\\> no"],
    ["| a |", "| a |"],
    ["<b>no</b>", "\\<b>no\\</b>"],
    ["a < b", "a < b"],
    ["&amp; is &", "\\&amp; is &"],
    ["[[no]] ![[no]]", "\\[\\[no\\]\\] !\\[\\[no\\]\\]"],
    ["==no== ~~no~~ `no`", "\\==no\\== \\~\\~no\\~\\~ \\`no\\`"],
    ["--- x", "--- x"],
    ["---", "\\---"],
  ];
  for (const [words, want] of forms) {
    const text = writeBlocks([plain(words)]);
    expect(text).toBe(want);
    expect(open(text).doc.textContent).toBe(words);
  }
});

test("a change stays where it was made", () => {
  const text = "---\ntags: [a]\n---\n\n*  one\n\t* __two__  \n\n   lazy\n\n| a|b |\n|-|:-|\n|1 |2|\n\nOld\r\n~~~\ncode\n~~~\n\n\n\n+ [X] last";
  const source = open(text);
  const at = (find: string) => {
    let pos = -1;
    source.doc.descendants((n, p) => {
      if (pos < 0 && n.isTextblock && n.textContent === find) pos = p;
    });
    return pos;
  };
  const typed = (find: string) => {
    const pos = at(find);
    return write(source.doc.replace(pos + 1, pos + 1 + find.length, nodes.doc.create(null, plain(find + "!")).slice(1, 2 + find.length)), source);
  };
  expect(write(source.doc, source)).toBe(text);
  for (const [find, was, now] of [["one", "one", "one!"], ["lazy", "lazy", "lazy!"], ["1", "|1 |2|", "| 1! | 2 |"], ["code", "code", "code!"], ["last", "last", "last!"], ["two", "__two__  ", "two!"]]) expect(typed(find)).toBe(text.replace(was, now));
});

test("items keep their numbers, new ones count on, and a list starts at one", () => {
  const source = open("3. a\n4. b\n5. c");
  const [a, b, c] = source.doc.content.content;
  const next = nodes.item.create({ list: "number" }, plain("new"));
  const text = (...items: Node[]) => write(nodes.doc.create(null, items), source).replaceAll("\n", " ");
  expect(text(a, b, c)).toBe("3. a 4. b 5. c");
  expect(text(a, next, b, c)).toBe("3. a 4. new 4. b 5. c");
  expect(text(b, c)).toBe("1. b 5. c");
  expect(text(next, a)).toBe("1. new 3. a");
});

test("white space at the ends and the way lines end stay", () => {
  for (const text of ["\n\na\n\n\n", "a\r\n\r\nb\r\n", "\ta\n\t- b", "```\nopen", "> a\nb\n\n>c", "- a\n\n\n  b\n- c", "| a |\n|---|"]) {
    const source = open(text);
    expect(write(source.doc, source), JSON.stringify(text)).toBe(text);
  }
  const windows = open("a\r\n\r\nb\r\n");
  expect(write(nodes.doc.create(null, [windows.doc.child(0), plain("new", nodes.break.create(), "line"), windows.doc.child(1)]), windows)).toBe("a\r\n\r\nnew\r\nline\r\n\r\nb\r\n");
  // Nothing is left but the properties.
  expect(write(nodes.doc.create(null, plain()), open("---\nicon: x\n---\ntext"))).toBe("---\nicon: x\n---\n");
});

test("raw HTML, scripts and strange addresses are only ever text", () => {
  expect(read('<script>alert(1)</script>\n\n<img src=x onerror="y()">\n\na <img src=x onerror=y()> b')).toBe('raw(<script>alert(1)</script>) p(<img src=x onerror="y()">) p(a <img src=x onerror=y()> b)');
  for (const bad of ["javascript:alert(1)", " JAVASCRIPT:x", "java\nscript:x", "data:text/html,x", "file:///etc", "//a.b", "vbscript:x", "https:\u0000//a", "blob:https://a", "/x"]) expect(safeHref(bad), bad).toBe("");
  for (const good of ["https://a.b", "http://a.b/ü?x=1", "mailto:a@b.c"]) expect(safeHref(good)).toBe(good);
  // The words stay, without an address to go to.
  const link = open("[a](javascript:alert(1))").doc.firstChild!.firstChild!.marks[0];
  expect(link.type.spec.toDOM!(link, true)).toEqual(["a", { rel: "noopener noreferrer nofollow" }, 0]);
  expect(open("![x](javascript:alert(1))\n\n<iframe src=\"javascript:x\"></iframe>").doc.content.content.map((n) => n.type.name)).toEqual(["embed", "raw"]);
});

// Generated notes ---------------------------------------------------------------------
const swap = (doc: Node, pos: number, by: Node): Node => {
  const from = doc.resolve(pos);
  const step = (node: Node, depth: number): Node => (depth > from.depth ? by : node.copy(node.content.replaceChild(from.index(depth), step(node.child(from.index(depth)), depth + 1))));
  return step(doc, 0);
};
const root = (line: Line): Line => (line.up ? root(line.up) : line);
const topLines = (source: Source) => {
  const all: Line[] = [...source.lead];
  source.doc.forEach((node) => {
    const { block } = source.infos.get(node.attrs.src)!;
    all.push(...block.gap, ...block.lines);
  });
  return [...all, ...source.tail];
};
const unstyled = (node: Node): Node => {
  const inside: Node[] = [];
  node.forEach((n) => void inside.push(n.isInline ? n.mark([]) : unstyled(n)));
  return node.copy(Fragment.from(inside));
};
/** More of them with NOTE_ROUNDS=20. */
const ROUNDS = Number(process.env.NOTE_ROUNDS) || 1;
for (const [name, make, runs, allowed] of [
  ["notes", someNote, 50, 0],
  // Lines thrown together can come to mean something else beside a changed one.
  ["noise", noise, 1500, 1],
] as const)
  test(`typing in a block leaves every other line of a note as it was: ${name}`, () => {
    let edits = 0;
    let moved = 0;
    for (let seed = 1; seed <= runs * ROUNDS; seed++) {
      const text = make(dice(seed));
      const source = open(text);
      expect(write(source.doc, source)).toBe(text);
      if (!source.infos.size) continue;
      const lines = text.split("\n");
      const physical = topLines(source).map(root);
      const front = source.front.split("\n").length - 1;
      expect(physical.length + front, "every line is somewhere: " + seed).toBe(lines.length);
      source.doc.descendants((node, pos) => {
        if (!(node.isTextblock || node.type === nodes.math) || node.type === nodes.raw || isEmpty(node)) return !node.isTextblock;
        const next = node.type === nodes.math ? node.type.create({ ...node.attrs, tex: node.attrs.tex + "+z" }) : node.copy(node.content.addToEnd(schema.text("zz")));
        const doc = swap(source.doc, pos, next);
        const after = write(doc, source).split("\n");
        const said = `${name} ${seed}, ${node.type.name} ${JSON.stringify(node.textContent)}`;
        expect(alike(open(after.join("\n")).doc, doc), said).toBe(true);
        // A table is one block.
        const parent = source.doc.resolve(pos);
        const owner = parent.parent.type === nodes.row ? parent.node(parent.depth - 1) : node;
        const own = source.infos.get(owner.attrs.src)!.block.lines.map((l) => physical.indexOf(root(l)) + front);
        const [from, to] = [Math.min(...own), Math.max(...own) + 1];
        if (lines.slice(0, from).join("\n") !== after.slice(0, from).join("\n") || lines.slice(to).join("\n") !== after.slice(after.length - (lines.length - to)).join("\n")) moved++;
        edits++;
        return false;
      });
    }
    expect(edits).toBeGreaterThan(runs);
    expect(moved).toBeLessThanOrEqual(allowed * ROUNDS);
  });

test("moving, splitting, wrapping, pasting and the like come out as they were made", () => {
  let lost = 0;
  let blocks = 0;
  let plainer = 0;
  for (let seed = 1; seed <= 500 * ROUNDS; seed++) {
    const text = someNote(dice(seed));
    const source = open(text);
    const d = dice(seed * 31);
    let doc = source.doc;
    const did: string[] = [];
    for (let i = 0; i < 1 + (seed % 3); i++) {
      const [name, next] = change(d, doc);
      did.push(name);
      doc = next;
    }
    doc.check();
    const out = write(doc, source);
    const back = open(out).doc;
    // Markdown has no form for some styles inside others. Then only the words come out the same.
    if (!alike(back, doc) && alike(unstyled(back), unstyled(doc))) plainer++;
    else expect(alike(back, doc), `${seed}: ${did}\n${JSON.stringify(text)}\n${JSON.stringify(out)}`).toBe(true);
    // Blocks at the top that weren't touched are there, line for line.
    doc.forEach((node) => {
      const info = source.infos.get(node.attrs.src);
      if (!info || info.home || !info.node.eq(node) || node.attrs.list === "number") return;
      blocks++;
      const own = info.block.lines.map((l) => root(l).t).join("\n");
      if (!("\n" + out + "\n").includes("\n" + own.replace(/\r$/, ""))) lost++;
    });
  }
  // Where it stands now, the same text would sometimes mean something else.
  expect(blocks).toBeGreaterThan(2000);
  expect(lost / blocks).toBeLessThan(0.004);
  expect(plainer).toBeLessThanOrEqual(ROUNDS > 1 ? ROUNDS / 5 : 0);
});

test("what is pasted belongs to no text", () => {
  for (const node of parse("> - a\n>\n> | b |\n> |---|")) node.descendants((n) => void expect(n.attrs.src ?? null).toBe(null));
});
