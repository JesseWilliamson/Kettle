// Markdown for chat messages: marked, KaTeX for $math$, DOMPurify on the
// output. [[n_…]] citations become
// buttons with data-node, which the message view turns into graph links.
import { Marked, type Tokens } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import type { Proposition } from "@/lib/schema/graph";

export const citation = /\[\[(n_[A-Za-z0-9]{4,40})(?:\|[^\]\n]{0,200})?\]\]/g;
export type Resolve = (id: string) => Proposition | null | undefined;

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
let cited: string[] = [];
const parser = new Marked({
  gfm: true,
  breaks: true,
  extensions: [
    {
      name: "citationOrMath",
      level: "inline",
      start: (src: string) => {
        const i = src.search(/\[\[n_|\$|\\\(|\\\[/);
        return i < 0 ? undefined : i;
      },
      tokenizer(src: string) {
        const cite = /^\[\[(n_[A-Za-z0-9]{4,40})(?:\|([^\]\n]{0,200}))?\]\]/.exec(src);
        if (cite) return { type: "citationOrMath", raw: cite[0], id: cite[1], label: cite[2] };
        const m = /^\$\$([\s\S]+?)\$\$|^\$(\S(?:[^$\n]*?\S)?)\$(?!\d)|^\\\(([\s\S]+?)\\\)|^\\\[([\s\S]+?)\\\]/.exec(src);
        if (m) return { type: "citationOrMath", raw: m[0], tex: m[1] ?? m[2] ?? m[3] ?? m[4], block: !!(m[1] || m[4]) };
      },
      renderer(token: Tokens.Generic) {
        if (token.tex !== undefined) return math(token.tex, token.block);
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
export function render(text: string, lookup: Resolve, streaming = false) {
  resolve = lookup;
  cited = [];
  const source = streaming ? text.replace(/\[\[(?:n(?:_[A-Za-z0-9]*(?:\|[^\]\n]*)?\]?)?)?$/, "") : text;
  const html = String(parser.parse(source))
    .replaceAll("<table>", '<div class="fa-table"><table>')
    .replaceAll("</table>", "</table></div>");
  return { html: clean(html), cited: [...new Set(cited)] };
}

/** Plain text for copying: citations become proposition names. */
export function plain(text: string, lookup: Resolve) {
  return text.replace(citation, (_, id: string) => lookup(id)?.name ?? "");
}
