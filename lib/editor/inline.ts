// What is written inside a line of a note: Markdown to ProseMirror's nodes and
// back. Reading is done by marked, as in the chat, with Obsidian's forms added.
// What is written is read again at once, and only what wouldn't come out the
// same is escaped.
import { Marked, type Token, type Tokens } from "marked";
import { Fragment, type Mark, type Node } from "prosemirror-model";
import { cellsOf } from "./blocks";
import { isColor, schema } from "./schema";

export type Definitions = Record<string, { href: string; title: string }>;
const { nodes, marks } = schema;

const EMBED = /^!\[\[([^[\]\n]+)\]\]/;
const REF = /^\[\[([^[\]\n]+)\]\]/;
const FOOTREF = /^\[\^([^\]\s]+)\]/;
const BIG = /^\$\$((?:\\[^\n]|[^$\\])+?)\$\$/;
const FORMULA = /^\$(?!\s)((?:\\[^\n]|[^$\\\n])+?)(?<!\s)\$(?!\d)/;
const HIGHLIGHT = /^==(?=[^\s=])([\s\S]*?[^\s=])==(?!=)/;

const parser = new Marked({
  gfm: true,
  breaks: true,
  // One ~ is no line through words, in Obsidian: "~5 to ~6" stays as it is.
  tokenizer: { del: (src: string) => (/^~~(?!~)/.test(src) ? false : undefined) } as any,
  extensions: [
    {
      name: "note",
      level: "inline",
      start: (src: string) => {
        const i = src.search(/!?\[\[|\[\^|\$|==/);
        return i < 0 ? undefined : i;
      },
      tokenizer(src: string) {
        let m;
        if ((m = EMBED.exec(src))) return { type: "note", raw: m[0], node: "bit", words: m[1].split("|").slice(1).join("|") || m[1] };
        if ((m = REF.exec(src))) {
          const [target, ...words] = m[1].split("|");
          return { type: "note", raw: m[0], node: "ref", target: target.trim(), words: words.join("|").trim() };
        }
        if ((m = FOOTREF.exec(src))) return { type: "note", raw: m[0], node: "footref", label: m[1] };
        if ((m = BIG.exec(src))?.[1].trim()) return { type: "note", raw: m[0], node: "formula", tex: m![1].trim(), big: true };
        if ((m = FORMULA.exec(src))) return { type: "note", raw: m[0], node: "formula", tex: m[1], big: false };
        if ((m = HIGHLIGHT.exec(src))) return { type: "note", raw: m[0], node: "", tokens: this.lexer.inlineTokens(m[1]) };
      },
    },
  ],
});
const lexer = new parser.Lexer(parser.defaults);

// Characters by name ------------------------------------------------------------
const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009",
  copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  bull: "•", middot: "·", times: "×", divide: "÷", plusmn: "±", minus: "−", deg: "°", micro: "µ", para: "¶", sect: "§", euro: "€", pound: "£", yen: "¥", cent: "¢",
  larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", lArr: "⇐", rArr: "⇒", hArr: "⇔", le: "≤", ge: "≥", ne: "≠", asymp: "≈", equiv: "≡", infin: "∞",
  sum: "∑", prod: "∏", radic: "√", part: "∂", int: "∫", forall: "∀", exist: "∃", isin: "∈", notin: "∉", cap: "∩", cup: "∪", empty: "∅", nabla: "∇", frac12: "½", frac14: "¼", frac34: "¾",
  alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", theta: "θ", lambda: "λ", mu: "μ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω",
  Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω",
};
const ENTITY = /&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([A-Za-z][A-Za-z\d]{1,10}));/g;
const decode = (text: string) =>
  text.includes("&")
    ? text.replace(ENTITY, (all, dec, hex, name) => {
        if (name) return Object.hasOwn(NAMED, name) ? NAMED[name] : all;
        const code = dec ? Number(dec) : parseInt(hex, 16);
        return code > 31 && code <= 0x10ffff && !(code >= 0xd800 && code < 0xe000) ? String.fromCodePoint(code) : all;
      })
    : text;

// Reading -------------------------------------------------------------------------
/** The tags that are styles here, by name. */
function markOf(tag: string): Mark | undefined {
  const m = /^<([a-z][a-z\d]*)((?:\s[^>]*)?)>$/i.exec(tag);
  if (!m) return;
  const color = /\bclass=["']?([a-z]+)["']?/i.exec(m[2])?.[1].toLowerCase() ?? "";
  switch (m[1].toLowerCase()) {
    case "u":
    case "ins":
      return marks.underline.create();
    case "sub":
      return marks.sub.create();
    case "sup":
      return marks.sup.create();
    case "kbd":
      return marks.kbd.create();
    case "b":
    case "strong":
      return marks.strong.create({ by: "b" });
    case "i":
    case "em":
      return marks.em.create({ by: "i" });
    case "s":
    case "del":
    case "strike":
      return marks.strike.create();
    case "mark":
      return isColor(color) ? marks.tint.create({ color, behind: true }) : marks.highlight.create();
    case "span":
      return isColor(color) ? marks.tint.create({ color, behind: false }) : undefined;
  }
}
const nameOf = (tag: string) => /^<\/?([a-z][a-z\d]*)/i.exec(tag)?.[1].toLowerCase();
/** Where the tag at `i` is closed, in the same list. */
function closing(tokens: Token[], i: number) {
  const name = nameOf(tokens[i].raw);
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    const { type, raw } = tokens[j];
    if (type !== "html" || nameOf(raw) !== name) continue;
    depth += raw.startsWith("</") ? -1 : /\/>$/.test(raw) ? 0 : 1;
    if (!depth) return j;
  }
  return -1;
}
function walk(tokens: Token[], on: readonly Mark[], out: Node[]) {
  const say = (text: string) =>
    text.split("\n").forEach((line, i) => {
      if (i) out.push(nodes.break.create(null, null, on));
      if (line) out.push(schema.text(line, on));
    });
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as Tokens.Generic;
    switch (token.type) {
      case "strong":
        walk(token.tokens!, marks.strong.create({ by: token.raw[0] === "_" ? "_" : "" }).addToSet(on), out);
        break;
      case "em":
        walk(token.tokens!, marks.em.create({ by: token.raw[0] === "_" ? "_" : "" }).addToSet(on), out);
        break;
      case "del":
        walk(token.tokens!, marks.strike.create().addToSet(on), out);
        break;
      case "codespan":
        if (token.text) out.push(schema.text(token.text, marks.mono.create().addToSet(on)));
        break;
      case "link":
        walk(token.tokens!, marks.link.create({ href: token.href, title: token.title ?? "" }).addToSet(on), out);
        break;
      case "image":
        out.push(nodes.bit.create({ raw: token.raw, words: token.text || token.href }, null, on));
        break;
      case "br":
        out.push(nodes.break.create({ form: token.raw === "\\\n" ? token.raw : /^ {2,}\n$/.test(token.raw) ? "  \n" : "\n" }, null, on));
        break;
      case "html": {
        if (/^<br\s*\/?>$/i.test(token.raw)) {
          out.push(nodes.break.create({ form: "<br>" }, null, on));
          break;
        }
        const mark = markOf(token.raw);
        const end = mark ? closing(tokens, i) : -1;
        if (end > i) {
          walk(tokens.slice(i + 1, end), mark!.addToSet(on), out);
          i = end;
        } else say(token.raw);
        break;
      }
      case "note": {
        const { node, tokens: inner, raw, type: _, ...attrs } = token;
        if (!node) walk(inner!, marks.highlight.create().addToSet(on), out);
        else out.push(nodes[node as "ref"].create(node === "bit" ? { raw, words: attrs.words } : attrs, null, on));
        break;
      }
      case "escape":
        say(token.text);
        break;
      default:
        say(decode(token.text ?? token.raw));
    }
  }
}
export function readInline(text: string, defs: Definitions = {}): Node[] {
  if (!text) return [];
  lexer.state = { ...lexer.state, inLink: false, inRawBlock: false, top: true };
  lexer.tokens.links = defs as typeof lexer.tokens.links;
  const out: Node[] = [];
  walk(lexer.inlineTokens(text), [], out);
  // Words beside each other with the same style are one piece.
  return out.reduce<Node[]>((all, node) => {
    const last = all.at(-1);
    if (node.isText && last?.isText && last.sameMarkup(node)) all[all.length - 1] = schema.text(last.text! + node.text!, node.marks);
    else all.push(node);
    return all;
  }, []);
}

// Writing -------------------------------------------------------------------------
type Style = { em: "" | "_"; tags: boolean; bare: boolean; escape: ReadonlySet<string> };
/** What may mean something to marked, one kind at a time. */
const SPECIAL: Record<string, [RegExp, string]> = {
  "\\": [/\\(?=[!-/:-@[-`{-~\n]|$)/g, "\\\\"],
  "`": [/`/g, "\\`"],
  "*": [/\*/g, "\\*"],
  _: [/_/g, "\\_"],
  "[": [/[[\]]/g, "\\$&"],
  "<": [/</g, "\\<"],
  $: [/\$/g, "\\$"],
  "~": [/~/g, "\\~"],
  "=": [/=(?==)/g, "\\="],
  "&": [/&(?=#?\w+;)/g, "\\&"],
  url: [/(https?|ftp):\/\/|www\./gi, ""],
  "@": [/@/g, "\\@"],
  "!": [/!(?=\[|$)/g, "\\!"],
};
const NONE: ReadonlySet<string> = new Set();
const ALL: ReadonlySet<string> = new Set(Object.keys(SPECIAL));
function escaped(text: string, kinds: ReadonlySet<string>) {
  let out = text;
  for (const kind of kinds) {
    const [find, by] = SPECIAL[kind];
    out = kind === "url" ? out.replace(find, (m) => (m.endsWith(".") ? m.slice(0, -1) + "\\." : m.slice(0, -2) + "\\//")) : out.replace(find, by);
  }
  return out;
}
/** Outer to inner, where two styles are equally long. */
const ORDER = ["link", "tint", "underline", "highlight", "strike", "strong", "em", "sub", "sup", "kbd", "mono"];
const order = (mark: Mark) => ORDER.indexOf(mark.type.name);

function ticked(text: string) {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((t) => t.length));
  const fence = "`".repeat(longest + 1);
  const pad = /^`|`$/.test(text) || (/^ .* $/s.test(text) && text.trim()) ? " " : "";
  return fence + pad + text.replaceAll("\n", " ") + pad + fence;
}
function linked(inner: string, mark: Mark, run: Node[], style: Style) {
  const { href, title } = mark.attrs as { href: string; title: string };
  const [only] = run;
  if (style.bare && run.length === 1 && only.isText && only.marks.length === 1 && !title && [only.text, "http://" + only.text, "mailto:" + only.text].includes(href)) return only.text!;
  let depth = 0;
  const even = [...href].every((c) => (depth += c === "(" ? 1 : c === ")" ? -1 : 0) >= 0) && !depth;
  const to = /[\s<>\\]/.test(href) || !even || !href ? `<${href.replace(/[<>\n]/g, encodeURIComponent).replaceAll("\\", "\\\\")}>` : href;
  return `[${inner}](${to}${title ? ` "${title.replace(/["\\]/g, "\\$&").replaceAll("\n", " ")}"` : ""})`;
}
function around(mark: Mark, inner: string, run: Node[], style: Style): string {
  const tags = (name: string, attr = "") => `<${name}${attr}>${inner}</${name}>`;
  const signs = (sign: string, name: string, forced = false) => {
    if (forced || style.tags) return tags(name);
    // Signs have to touch the words.
    const [, before, words, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner)!;
    return words ? before + sign + words + sign + after : inner;
  };
  const { by } = mark.attrs;
  switch (mark.type.name) {
    case "link":
      return linked(inner, mark, run, style);
    case "strong":
      return signs(by === "_" ? "__" : "**", "b", by === "b");
    case "em":
      return signs(style.em || (by === "_" ? "_" : "*"), "i", by === "i");
    case "strike":
      return signs("~~", "s");
    case "highlight":
      return signs("==", "mark");
    case "underline":
      return tags("u");
    case "tint":
      return tags(mark.attrs.behind ? "mark" : "span", ` class="${mark.attrs.color}"`);
    case "mono":
      return ticked(run.map((n) => n.text ?? n.type.spec.leafText?.(n) ?? "").join(""));
    default:
      return tags(mark.type.name);
  }
}
const refText = ({ target, words }: { target: string; words: string }) => {
  const said = words.replace(/[[\]|\s]+/g, " ").trim();
  return `[[${target}${said ? "|" + said : ""}]]`;
};
/** With \\| by its name: in a table its backslash would count for the pipe. */
const named = (tex: string) => tex.replace(/\\\| ?/g, "\\Vert ");
const oneLine = (text: string) => text.replace(/\s*\n\s*/g, " ").trim();
function leaf(node: Node, style: Style, flat: boolean, before: Node | undefined): string {
  const { attrs } = node;
  switch (node.type) {
    case nodes.break: {
      // Two in a row would be a blank line.
      const lonely = !before || before.type === nodes.break;
      return flat || lonely || attrs.form === "<br>" ? "<br>" : attrs.form;
    }
    case nodes.formula: {
      const tex = oneLine(attrs.tex);
      return !tex ? "" : attrs.big ? `$$${tex}$$` : `$${tex}$`;
    }
    case nodes.ref:
      return refText(attrs as { target: string; words: string });
    case nodes.footref:
      return `[^${attrs.label}]`;
    case nodes.bit:
      return attrs.raw;
    default: {
      let text = escaped(node.text!, style.escape);
      // A digit right after a formula would undo it.
      if (before?.type === nodes.formula && !before.attrs.big) text = text.replace(/^\d/, (d) => `&#${d.charCodeAt(0)};`);
      return text;
    }
  }
}
function emit(run: Node[], done: readonly Mark[], style: Style, flat: boolean, before?: Node): string {
  let out = "";
  for (let i = 0; i < run.length; ) {
    const open = run[i].marks.filter((m) => !m.isInSet(done));
    if (!open.length) {
      out += leaf(run[i], style, flat, i ? run[i - 1] : before);
      i++;
      continue;
    }
    const length = (mark: Mark) => {
      let j = i + 1;
      // Inside code nothing else can begin.
      const alone = mark.type === marks.mono;
      while (j < run.length && mark.isInSet(run[j].marks) && !(alone && run[j].marks.some((m) => m !== mark && !m.isInSet(done)))) j++;
      return j - i;
    };
    const outer = open.filter((m) => m.type !== marks.mono || open.length === 1);
    const [mark, size] = outer.map((m) => [m, length(m)] as const).sort((a, b) => b[1] - a[1] || order(a[0]) - order(b[0]))[0];
    const part = run.slice(i, i + size);
    const inner = mark.type === marks.mono ? "" : emit(part, mark.addToSet(done), style, flat, i ? run[i - 1] : before);
    out += around(mark, inner, part, style);
    i += size;
  }
  return out;
}

/** What a reader sees, for comparing: each letter with its styles, without the
    white space and the breaks at the ends. Styles of white space don't count. */
export function seen(content: readonly Node[]): string {
  const all: string[] = [];
  const mono = (m: Mark) => m.type === marks.mono;
  const style = (list: readonly Mark[], only: (m: Mark) => boolean = (m) => !mono(m)) =>
    list
      .filter(only)
      .map((m) => (m.type === marks.link ? `link(${m.attrs.href} ${m.attrs.title})` : m.type === marks.tint ? `tint(${m.attrs.color} ${m.attrs.behind})` : m.type.name))
      .sort()
      .join();
  for (const node of content) {
    if (node.isText) {
      const [words, space] = [style(node.marks, () => true), style(node.marks, mono)];
      for (const c of node.text!) all.push(/\s/.test(c) ? c.replace("\n", " ") + space : c + words);
    } else if (node.type === nodes.break) all.push("\n");
    else if (node.type === nodes.ref) all.push(refText(node.attrs as { target: string; words: string }) + style(node.marks));
    else if (node.type !== nodes.formula) all.push(node.type.name + JSON.stringify(node.attrs) + style(node.marks));
    else if (oneLine(node.attrs.tex)) all.push((node.attrs.big ? "$$" : "$") + named(oneLine(node.attrs.tex)) + style(node.marks));
  }
  const empty = (s?: string) => s !== undefined && (s === "\n" || /^\s$/.test(s[0]) && s !== "\n");
  while (empty(all[0])) all.shift();
  while (empty(all.at(-1))) all.pop();
  // Around a line break white space isn't seen either.
  return all.join("\u0001").replace(/(?:\u0001[ \t])*\u0001\n(?:\u0001[ \t](?=\u0001))*/g, "\u0001\n");
}
const children = (parent: { content: { forEach(f: (n: Node) => void): void } }) => {
  const all: Node[] = [];
  parent.content.forEach((n) => void all.push(n));
  return all;
};

/** `flat`: everything has to stay on one line, as in a heading or a cell.
    `safe`: every sign that could mean something is escaped. */
export function writeInline(block: Node, options: { flat?: boolean; defs?: Definitions; read?: (text: string) => string; safe?: boolean } = {}): string {
  const all = children(block);
  const text = attempt(all, options);
  if (text !== undefined) return text;
  // Some styles can't be written inside each other. The words matter more.
  let plain = all;
  for (const type of [marks.mono, marks.kbd, marks.tint, marks.sub, marks.sup, marks.highlight, marks.strike, marks.underline, marks.em, marks.strong, marks.link]) {
    plain = plain.map((n) => n.mark(type.removeFromSet(n.marks)));
    const text = attempt(plain, options);
    if (text !== undefined) return text;
  }
  return escaped(all.map((n) => n.text ?? (n.type === nodes.break ? "<br>" : "")).join(""), ALL).trim();
}
function attempt(all: Node[], { flat = false, defs = {}, read = (text: string) => text, safe = false }: NonNullable<Parameters<typeof writeInline>[1]>): string | undefined {
  const breaks = (n?: Node) => n?.type === nodes.break;
  // White space alone on a line would make it an empty one.
  const content = all
    .filter((n, i) => !(n.isText && !n.text!.trim() && breaks(all[i - 1]) && breaks(all[i + 1])))
    // Only words can be code.
    .map((n) => (n.isText ? n : n.mark(marks.mono.removeFromSet(n.marks))));
  while (breaks(content.at(-1)) || (content.length > 1 && content.at(-1)!.isText && !content.at(-1)!.text!.trim())) content.pop();
  if (!content.length) return "";
  const want = seen(content);
  const same = (text: string) => seen(readInline(read(text), defs)) === want;
  const write = (style: Partial<Style>) => emit(content, [], { em: "", tags: false, bare: true, escape: NONE, ...style }, flat).trim();
  const styles: Partial<Style>[] = [{}, { em: "_" }, { bare: false }, { bare: false, em: "_" }, { bare: false, tags: true }];
  for (const style of safe ? [] : styles.slice(0, 4)) {
    const text = write(style);
    if (same(text)) return text;
  }
  for (const style of styles) {
    const text = write({ ...style, escape: ALL });
    if (!same(text)) continue;
    if (safe) return text;
    // Then without each kind that turns out not to matter here.
    const escape = new Set(ALL);
    for (const kind of ALL) {
      escape.delete(kind);
      if (!same(write({ ...style, escape }))) escape.add(kind);
    }
    return write({ ...style, escape });
  }
}
/** What is written between two pipes of a table. */
export function writeCell(cell: Node, defs: Definitions = {}) {
  const pipes = (text: string) => text.replaceAll("|", "\\|");
  const bars = (n: Node) => (n.type === nodes.formula ? n.type.create({ ...n.attrs, tex: named(n.attrs.tex) }, null, n.marks) : n);
  const plain = cell.copy(Fragment.from(children(cell).map(bars)));
  const read = (text: string) => {
    const cells = cellsOf("| " + pipes(text) + " |");
    return cells.length === 1 ? cells[0] : "\u0000";
  };
  return pipes(writeInline(plain, { flat: true, defs, read }));
}
