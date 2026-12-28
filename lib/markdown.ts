// Markdown for chat messages: marked, KaTeX for $math$, DOMPurify on the
// output. [[n_…]] citations become
// buttons with data-node, which the message view turns into graph links, and
// [[w_…]] links to the web pages a reply rests on. Phrases of a language being
// learnt become words with data-say, which it says, and so do those that the
// teacher only stressed.
import { Marked, type Token, type Tokens } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import type { Proposition } from "@/lib/schema/graph";
import type { Source } from "@/lib/schema/lookup";
import { forgotten, isNew, type Forgotten, type Vocabulary } from "@/lib/speech/forgotten";
import { markAt, settled, unmarked } from "@/lib/speech/marks";

export const citation = /\[\[(n_[A-Za-z0-9]{4,40})(?:\|[^\]\n]{0,200})?\]\]/g;
export type Resolve = (id: string) => Proposition | null | undefined;
const web = /[ \t]*\[\[(w_[A-Za-z0-9]{4,40})\]\]/g;
/** The web pages a text can cite: those listed under it, which have numbers, and earlier ones. */
export type Cited = { listed?: Source[]; earlier?: Source[] };
/** What the citation of a web page reads, or undefined for a page nobody was given. */
function mark(id: string, { listed = [], earlier = [] }: Cited) {
  const i = listed.findIndex((s) => s.id === id);
  const source = listed[i] ?? earlier.find((s) => s.id === id);
  return source && { source, says: i < 0 ? source.site : String(i + 1) };
}

const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
function math(tex: string, block: boolean) {
  try {
    return katex.renderToString(tex, {
      throwOnError: false,
      displayMode: block,
      trust: false,
      maxSize: 20,
      maxExpand: 300,
      output: "html",
    });
  } catch {
    return esc(tex);
  }
}

let resolve: Resolve = () => undefined;
let sources: Cited = {};
let cited: string[] = [];
let met: Vocabulary[] = [];
const parser = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    {
      name: "citationOrMath",
      level: "inline",
      start: (src: string) => {
        const i = src.search(/\[\[[nw]_|\$|\\\(|\\\[/);
        return i < 0 ? undefined : i;
      },
      tokenizer(src: string) {
        const cite = /^\[\[(n_[A-Za-z0-9]{4,40})(?:\|([^\]\n]{0,200}))?\]\]/.exec(src);
        if (cite) return { type: "citationOrMath", raw: cite[0], id: cite[1], label: cite[2] };
        const page = /^\[\[(w_[A-Za-z0-9]{4,40})\]\]/.exec(src);
        if (page) return { type: "citationOrMath", raw: page[0], page: page[1] };
        const m = /^\$\$([\s\S]+?)\$\$|^\$(\S(?:[^$\n]*?\S)?)\$(?!\d)|^\\\(([\s\S]+?)\\\)|^\\\[([\s\S]+?)\\\]/.exec(src);
        if (m) return { type: "citationOrMath", raw: m[0], tex: m[1] ?? m[2] ?? m[3] ?? m[4], block: !!(m[1] || m[4]) };
      },
      renderer(token: Tokens.Generic) {
        if (token.tex !== undefined) return math(token.tex, token.block);
        if (token.page) {
          const found = mark(token.page, sources);
          if (!found) return "";
          const { source, says } = found;
          return `<a class="fa-source" href="${esc(source.url)}" title="${esc(source.title + " · " + source.site)}" aria-label="${esc("Source: " + source.title)}">${esc(says)}</a>`;
        }
        const id: string = token.id;
        cited.push(id);
        const node = resolve(id);
        if (node === null)
          return '<span class="fa-cite" data-missing="true" title="This proposition was deleted">Deleted proposition</span>';
        const name = node?.name || token.label || "Proposition";
        return (
          '<button type="button" class="fa-cite" data-node="' +
          esc(id) +
          '"' +
          (node ? ' title="' + esc(node.statement) + '"' : ' data-pending="true"') +
          ">" +
          esc(name) +
          "</button>"
        );
      },
    },
    {
      name: "phrase",
      level: "inline",
      start: (src: string) => src.indexOf("["),
      tokenizer(src: string) {
        const found = markAt(src);
        if (found) return { type: "phrase", ...found };
      },
      // Not a button element: those can't break across lines.
      renderer: ({ phrase: { lang, text, meaning } }: Tokens.Generic) =>
        `<span class="fa-say" data-say="" role="button" tabindex="0" aria-haspopup="dialog" lang="${esc(lang)}"` +
        (isNew({ lang, text }, met) ? ' data-new=""' : "") +
        (/^(ar|he)$/.test(lang) ? ' dir="rtl"' : "") +
        (meaning ? ` title="${esc(meaning)}"` : "") +
        `>${esc(text)}</span>`,
    },
  ],
  renderer: {
    // Raw HTML in a reply is shown as text, never rendered.
    html: ({ text }) => esc(text),
    image: ({ text }) => (text ? "<em>" + esc(text) + "</em>" : ""),
    checkbox: ({ checked }) => (checked ? "☑ " : "☐ "),
    code({ text, lang }) {
      const language = (lang || "").match(/^\S*/)?.[0] || "";
      return (
        '<div class="fa-code"><div class="fa-code-bar"><span>' +
        esc(language || "code") +
        '</span><button type="button" class="fa-code-copy">Copy</button></div><pre><code>' +
        esc(text) +
        "</code></pre></div>"
      );
    },
  },
});

if (typeof window !== "undefined")
  DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  if (node.tagName !== "A") return;
  const target = node.getAttribute("href") || "";
  if (/^https?:\/\//i.test(target)) {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer");
  } else node.removeAttribute("href");
});
const clean = (html: string) =>
  DOMPurify.sanitize(html, {
    FORBID_TAGS: [
      "style",
      "form",
      "iframe",
      "object",
      "embed",
      "script",
      "link",
      "img",
      "source",
      "picture",
      "video",
      "audio",
      "base",
      "textarea",
      "input",
      "select",
    ],
    FORBID_ATTR: ["src", "srcset", "autofocus", "id", "name", "contenteditable", "background", "action", "formaction"],
    ADD_ATTR: ["target"],
  });

/** The words of a phrase whose mark is still arriving, without its brackets. Only
    where a phrase can begin: a[1], [0, 1] and code keep theirs. */
export function arriving(text: string) {
  const half = /(^|[\s(“"'*_—–-])\[((?:\p{L}[^\[\]\n]*)?)\]?$/u.exec(text);
  if (!half) return settled(text);
  const line = text.slice(text.lastIndexOf("\n") + 1);
  const code = (text.match(/^ {0,3}(```|~~~)/gm)?.length ?? 0) % 2 || (line.match(/`/g)?.length ?? 0) % 2;
  return code ? text : text.slice(0, half.index) + half[1] + half[2];
}

/** Makes phrases of what is stressed or quoted in a text and consists of words they have met.
    It is called for each part of the text, and for what is in a part after it. */
function finding(known: Vocabulary[]) {
  /** The words of a link lead somewhere else. */
  const linked = new WeakSet<Token>();
  const split = (text: string, stressed: boolean): Token[] | undefined => {
    const found = forgotten(text, stressed, known);
    if (!found.length) return;
    const plain = (from: number, to?: number) => {
      const part = text.slice(from, to);
      return part ? [{ type: "text", raw: part, text: part, escaped: false } as Tokens.Text] : [];
    };
    return [...found.flatMap(({ phrase, from, to }, i) => [...plain(found[i - 1]?.to ?? 0, from), { type: "phrase", raw: text.slice(from, to), phrase, unmarked: true }]), ...plain(found.at(-1)!.to)];
  };
  return (token: Token) => {
    const inside = "tokens" in token ? (token.tokens as Token[] | undefined) : undefined;
    if (token.type === "link" || linked.has(token)) inside?.forEach((t) => linked.add(t));
    else if ((token.type === "strong" || token.type === "em") && inside?.length === 1 && inside[0].type === "text") token.tokens = split(inside[0].text, true) ?? inside;
    else if (token.type === "text" && !inside && !token.escaped) token.tokens = split(token.text, false);
  };
}

/** The phrases of a line that `render` finds without their marks, and where they are in it.
    Another voice says them (lib/voice/aloud.ts), so it has to be the same ones. */
export function forgottenIn(line: string, known: Vocabulary[]): Forgotten[] {
  if (!known.length) return [];
  const out: Forgotten[] = [];
  const collect = (tokens: Token[], at: number) => {
    for (const token of tokens) {
      if (token.type === "phrase" && token.unmarked) out.push({ phrase: token.phrase, from: at, to: at + token.raw.length });
      const inside = "tokens" in token && token.tokens;
      if (inside && inside.length) collect(inside, at + Math.max(0, token.raw.indexOf(inside[0].raw)));
      at += token.raw.length;
    }
  };
  const tokens = parser.Lexer.lexInline(line, parser.defaults);
  parser.walkTokens(tokens, finding(known));
  collect(tokens, 0);
  return out;
}

/** Renders a message. `streaming` hides a citation, and the marks of a phrase, that are
    still arriving. `known`: the words of a language that its chat teaches. */
export function render(text: string, lookup: Resolve, streaming = false, pages: Cited = {}, known: Vocabulary[] = []) {
  resolve = lookup;
  sources = pages;
  met = known;
  cited = [];
  // The number of a page stands right at the claim.
  text = text.replace(web, (whole) => whole.trimStart());
  const source = streaming ? arriving(text.replace(/\[\[(?:[nw](?:_[A-Za-z0-9]*(?:\|[^\]\n]*)?\]?)?)?$/, "")) : text;
  const html = String(parser.parse(source, known.length ? { walkTokens: finding(known) } : undefined))
    .replaceAll("<table>", '<div class="fa-table"><table>')
    .replaceAll("</table>", "</table></div>");
  return { html: clean(html), cited: [...new Set(cited)] };
}

/** Plain text for copying: citations become proposition names, of a marked phrase the words are left, and web pages are listed below. */
export function plain(text: string, lookup: Resolve, pages: Cited = {}) {
  const said = unmarked(text)
    .replace(citation, (_, id: string) => lookup(id)?.name ?? "")
    .replace(web, (_, id: string) => {
      const found = mark(id, pages);
      return found ? ` [${found.says}]` : "";
    });
  return pages.listed?.length ? said.trimEnd() + "\n\nSources\n" + pages.listed.map((s, i) => `${i + 1}. ${s.title}, ${s.url}`).join("\n") : said;
}
