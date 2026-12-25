// Markdown + math for teacher questions: the same stack as the note preview
// (marked, KaTeX, DOMPurify), without vault links, embeds or task checkboxes.
// Question text comes from the model, so raw HTML is escaped and the output
// is sanitized. KaTeX keeps its SVG (square roots, arrows) and MathML, which
// screen readers read in place of the drawn formula.
import { Marked, type TokenizerAndRendererExtension } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";

const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

function tex(source: string, display: boolean) {
  try {
    return katex
      .renderToString(source, {
        displayMode: display,
        throwOnError: false,
        trust: false,
        strict: "ignore",
        maxSize: 20,
        maxExpand: 300,
        output: "htmlAndMathml",
      })
      // The TeX source annotation would be read aloud after the formula.
      .replace(/<annotation\b[\s\S]*?<\/annotation>/g, "");
  } catch {
    return esc(source);
  }
}

// $…$ and \(…\) inline, $$…$$ and \[…\] display. A lone "$5" is not math:
// the opening $ must touch the formula and the closing $ can't precede a digit.
const inlineMath =
  /^\$\$([\s\S]+?)\$\$|^\\\[([\s\S]+?)\\\]|^\\\(([\s\S]+?)\\\)|^\$(\S(?:[^$\n]*?\S)?)\$(?!\d)/;
const blockMath = /^(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\])[ \t]*(?:\n+|$)/;

const extensions: TokenizerAndRendererExtension[] = [
  {
    name: "blockMath",
    level: "block",
    start: (src) => src.match(/^(?:\$\$|\\\[)/m)?.index,
    tokenizer(src) {
      const m = src.match(blockMath);
      if (m) return { type: "blockMath", raw: m[0], text: (m[1] ?? m[2]).trim() };
    },
    renderer: (token) => tex(token.text, true),
  },
  {
    name: "inlineMath",
    level: "inline",
    start: (src) => {
      const i = src.search(/\$|\\[[(]/);
      return i < 0 ? undefined : i;
    },
    tokenizer(src) {
      const m = src.match(inlineMath);
      if (!m) return;
      const display = m[1] !== undefined || m[2] !== undefined;
      return { type: "inlineMath", raw: m[0], text: (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), display };
    },
    renderer: (token) => tex(token.text, token.display),
  },
];

const parser = new Marked({
  gfm: true,
  breaks: true,
  extensions,
  renderer: {
    html: ({ text }) => (/^<br\s*\/?>$/i.test(text) ? "<br>" : esc(text)),
    link({ href, tokens }) {
      const body = this.parser.parseInline(tokens);
      return /^(https?:|mailto:)/i.test(href)
        ? '<a href="' + esc(href) + '" target="_blank" rel="noopener noreferrer">' + body + "</a>"
        : body;
    },
    // No remote images: the alt text stands in.
    image: ({ text }) => esc(text),
    code: ({ text }) => "<pre><code>" + esc(text) + "</code></pre>",
    checkbox: () => "",
  },
});

function clean(html: string) {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true, mathMl: true },
    ADD_ATTR: ["target"],
    FORBID_TAGS: [
      "style", "form", "input", "button", "textarea", "select", "option",
      "iframe", "object", "embed", "img", "audio", "video", "source",
      "picture", "link", "base", "foreignObject", "use", "image",
    ],
    FORBID_ATTR: ["id", "name", "autofocus", "contenteditable", "src", "srcset", "action", "formaction", "background", "xlink:href"],
  });
}

const cache = new Map<string, string>();
function remember(key: string, make: () => string) {
  let html = cache.get(key);
  if (html === undefined) {
    html = make();
    if (cache.size > 300) cache.clear();
    cache.set(key, html);
  }
  return html;
}

/** Block Markdown (paragraphs, lists, code, display math) as sanitized HTML. */
export function renderMarkdown(source: string): string {
  return remember("b" + source, () => {
    try {
      return clean(parser.parse(source, { async: false }));
    } catch {
      return "<p>" + esc(source) + "</p>";
    }
  });
}

/** Inline Markdown for short text such as answer options. */
export function renderInline(source: string): string {
  return remember("i" + source, () => {
    try {
      return clean(parser.parseInline(source, { async: false }));
    } catch {
      return esc(source);
    }
  });
}
