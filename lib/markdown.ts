// Markdown for chat messages: marked, KaTeX for $math$, DOMPurify on the
// output. [[n_…]] citations become
// buttons with data-node, which the message view turns into graph links, and
// [[w_…]] links to the web pages a reply rests on.
import { Marked, type Tokens } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import type { Proposition } from "@/lib/schema/graph";
import type { Source } from "@/lib/schema/lookup";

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

/** Renders a message. `streaming` hides a citation that is still arriving. */
export function render(text: string, lookup: Resolve, streaming = false, pages: Cited = {}) {
  resolve = lookup;
  sources = pages;
  cited = [];
  // The number of a page stands right at the claim.
  text = text.replace(web, (whole) => whole.trimStart());
  const source = streaming ? text.replace(/\[\[(?:[nw](?:_[A-Za-z0-9]*(?:\|[^\]\n]*)?\]?)?)?$/, "") : text;
  const html = String(parser.parse(source))
    .replaceAll("<table>", '<div class="fa-table"><table>')
    .replaceAll("</table>", "</table></div>");
  return { html: clean(html), cited: [...new Set(cited)] };
}

/** Plain text for copying: citations become proposition names, and web pages are listed below. */
export function plain(text: string, lookup: Resolve, pages: Cited = {}) {
  const said = text
    .replace(citation, (_, id: string) => lookup(id)?.name ?? "")
    .replace(web, (_, id: string) => {
      const found = mark(id, pages);
      return found ? ` [${found.says}]` : "";
    });
  return pages.listed?.length ? said.trimEnd() + "\n\nSources\n" + pages.listed.map((s, i) => `${i + 1}. ${s.title}, ${s.url}`).join("\n") : said;
}
