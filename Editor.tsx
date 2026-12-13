import { vim, CodeMirror } from "@replit/codemirror-vim";
import { InlineProperty } from "./Properties";
import { helixMode } from "./Helix";
import { listEditing, markdownPairs } from "./ListEditing";
import * as Icons from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  EditorView,
  Decoration,
  type DecorationSet,
  WidgetType,
  keymap,
  drawSelection,
  lineNumbers as numbered,
  panels,
  highlightSpecialChars,
} from "@codemirror/view";
import {
  ChangeSet,
  type ChangeSpec,
  Compartment,
  EditorState,
  Range,
  Transaction,
  StateField,
  StateEffect,
} from "@codemirror/state";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import {
  history,
  historyField,
  historyKeymap,
  defaultKeymap,
  indentWithTab,
  undo,
  redo,
  undoDepth,
  redoDepth,
  isolateHistory,
  indentMore,
  indentLess,
  cursorCharLeft,
  cursorCharRight,
  selectCharLeft,
  selectCharRight,
} from "@codemirror/commands";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import {
  foldService,
  foldState,
  foldKeymap,
  foldGutter,
  syntaxHighlighting,
  syntaxTree,
  defaultHighlightStyle,
} from "@codemirror/language";
import {
  autocompletion,
  completionKeymap,
  acceptCompletion,
  type Completion,
} from "@codemirror/autocomplete";
import { Marked } from "marked";
import DOMPurify from "dompurify";
import katex from "katex";
import { parseDocument, isMap, isScalar, isSeq } from "yaml";
import { title, Vault, resolve, getAttachment, folder } from "./vault";
import "./editor.css";
import { attachmentType } from "./attachment.mjs";

const frontmatter = /^(?:\uFEFF)?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?=\r?\n|$)/;
const taskRE = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)\[([ xX])\](?=\s|$)/;
const audioRE = /\.(mp3|m4a|ogg|wav|flac)$/i,
  videoRE = /\.(webm|mp4|mov|ogv)$/i;
const imageRE = /\.(png|jpeg|jpg|gif|avif|webp)$/i;
const esc = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
function decode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
function math(s: string, block = false) {
  try {
    return katex.renderToString(s, {
      throwOnError: false,
      displayMode: block,
      trust: false,
      maxSize: 20,
      maxExpand: 300,
      output: "html",
    });
  } catch {
    return esc(s);
  }
}
function target(value: string, path: string) {
  const n = decode(value.trim());
  if (n.startsWith("#")) return path + n;
  if (!/^\.\.?\//.test(n)) return n;
  const parts = folder(path).split("/").filter(Boolean);
  for (const part of n.split("/")) {
    if (part === "..") {
      if (!parts.length) return "";
      parts.pop();
    } else if (part !== "." && part) parts.push(part);
  }
  return parts.join("/");
}
function localLink(n: string, body: string, path: string) {
  if (/^https?:\/\//i.test(n))
    return (
      '<a href="' + esc(n) + '" rel="noreferrer noopener">' + body + "</a>"
    );
  const t = target(n, path);
  if (!t || /^[a-z]+:|^\/\//i.test(t)) return body;
  return (
    '<a tabindex="0" role="link" class="internal" data-note="' +
    esc(t) +
    '">' +
    body +
    "</a>"
  );
}
function section(s: string, anchor: string) {
  if (!anchor) return s;
  const lines = s.split(/\r?\n/);
  if (anchor.startsWith("^")) {
    const idx = lines.findIndex(
      (l) => l.trimEnd().endsWith(" " + anchor) || l.trim() === anchor,
    );
    if (idx < 0) return "";
    let start = idx;
    if (lines[idx].trim() === anchor && idx > 0) {
      start--;
      while (start > 0 && !lines[start].trim()) start--;
    }
    while (
      start > 0 &&
      lines[start - 1].trim() &&
      !/^#{1,6} /.test(lines[start - 1])
    )
      start--;
    return lines
      .slice(start, idx + 1)
      .join("\n")
      .trim()
      .slice(0, -anchor.length);
  }
  const index = lines.findIndex(
    (l) =>
      /^#{1,6} /.test(l) &&
      l.replace(/^#+ /, "").trim().toLowerCase() === anchor.toLowerCase(),
  );
  if (index < 0) return "";
  const depth = lines[index].indexOf(" ");
  let end = index + 1;
  while (
    end < lines.length &&
    (lines[end].match(/^(#+) /)?.[1].length || 7) > depth
  )
    end++;
  return lines.slice(index, end).join("\n");
}
function imageHTML(n: string, alt: string, path: string) {
  const width = alt.match(/^(\d{1,4})(?:x(\d{1,4}))?$/);
  if (/^[a-z]+:|^\/\//i.test(n)) return esc(alt || n);
  if (audioRE.test(n) || videoRE.test(n)) {
    const tag = audioRE.test(n) ? "audio" : "video";
    return (
      "<" +
      tag +
      ' controls playsinline preload="metadata" data-image="' +
      esc(n) +
      '" data-source="' +
      esc(path) +
      '" aria-label="' +
      esc(alt || n) +
      '">' +
      esc(alt || n) +
      "</" +
      tag +
      ">"
    );
  }
  if (!imageRE.test(n)) return esc(alt || n);
  return (
    '<img loading="lazy" data-image="' +
    esc(n) +
    '" data-source="' +
    esc(path) +
    '" alt="' +
    esc(width ? n : alt || n) +
    '"' +
    (width
      ? ' width="' +
        width[1] +
        '"' +
        (width[2] ? ' height="' + width[2] + '"' : "")
      : "") +
    ">"
  );
}
function hydrateMedia(parent: HTMLElement, path: string) {
  const urls: string[] = [];
  let cancel = false;
  parent
    .querySelectorAll<HTMLImageElement | HTMLMediaElement>(
      "img[data-image],audio[data-image],video[data-image]",
    )
    .forEach(async (img) => {
      const key = decode(img.dataset.image!),
        origin = img.dataset.source || path;
      for (const n of [...new Set([target("./" + key, origin), key])]) {
        if (cancel) return;
        try {
          const url = await getAttachment(n);
          if (!url) continue;
          if (cancel) {
            URL.revokeObjectURL(url);
            return;
          }
          urls.push(url);
          img.src = url;
          return;
        } catch {}
      }
    });
  return () => {
    cancel = true;
    urls.forEach((u) => URL.revokeObjectURL(u));
  };
}
const calloutRE = /^\[!([\w-]+)\]([+-]?)[ \t]*(.*)$/i;
function calloutKind(n: string) {
  const key = n.toLowerCase();
  return (
    [
      "tip|hint|important|success|check|done",
      "warning|caution|attention|question|help|faq",
      "failure|fail|missing|danger|error|bug",
      "example",
      "quote|cite",
    ].find((x) => x.split("|").includes(key)) || "note"
  ).split("|")[0];
}
function taskPositions(text: string) {
  const positions: number[] = [];
  let fence = "",
    start = 0;
  for (const line of text.split("\n")) {
    const f = line.match(/^\s*(?:>\s*)*(`{3,}|~{3,})/);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1].startsWith(fence)) fence = "";
    }
    const task = line.match(taskRE);
    if (!fence && task) positions.push(start + task[1].length + 1);
    start += line.length + 1;
  }
  return positions;
}
function clean(html: string) {
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: [
      "style",
      "form",
      "iframe",
      "object",
      "embed",
      "svg",
      "script",
      "link",
      "source",
      "picture",
      "base",
      "textarea",
    ],
    FORBID_ATTR: [
      "src",
      "srcset",
      "autofocus",
      "id",
      "name",
      "contenteditable",
      "background",
      "action",
      "formaction",
    ],
  });
}
// Sanitize only renderer output. Untrusted raw HTML is escaped by the renderer,
// so restricted KaTeX can retain its own layout attributes.
function renderNote(
  source: string,
  v: Vault,
  path: string,
  ancestors: string[],
  budget: { left: number },
  interactive: boolean,
): string {
  const prefix = source.match(frontmatter)?.[0] || "";
  const body = source.slice(prefix.length);
  const positions = interactive ? taskPositions(body) : [];
  let count = 0;
  const footnotes = new Map<string, string>(),
    references: string[] = [];
  const parser = new Marked({
    breaks: true,
    extensions: [
      {
        name: "footDefinition",
        level: "block",
        start(s) {
          return s.search(/^\[\^[^\]\n]+\]:\s/m);
        },
        tokenizer(s) {
          const m = s.match(
            /^\[\^([^\]\n]+)\]:[ \t]+([^\n]*(?:\n(?:\t| {4})[^\n]*)*)\n?/,
          );
          if (!m) return;
          footnotes.set(m[1], m[2].replace(/\n(?:\t| {4})/g, "\n"));
          return { type: "footDefinition", raw: m[0], label: m[1] };
        },
        renderer() {
          return "";
        },
      },
      {
        name: "footReference",
        level: "inline",
        start(s) {
          return s.search(/\[\^|\^\[/);
        },
        tokenizer(s) {
          const m = s.match(/^\[\^([^\]\n]+)\]|^\^\[([^\]\n]+)\]/);
          if (!m) return;
          const label = m[1] || "inline-" + footnotes.size;
          if (m[2]) footnotes.set(label, m[2]);
          if (!footnotes.has(label)) return;
          return { type: "footReference", raw: m[0], label };
        },
        renderer(t) {
          if (!references.includes(t.label)) references.push(t.label);
          const index = references.indexOf(t.label) + 1;
          return (
            '<sup><button type="button" class="foot-link" data-foot="' +
            index +
            '" aria-label="Footnote ' +
            index +
            '">' +
            index +
            "</button></sup>"
          );
        },
      },
      {
        name: "vaultInline",
        level: "inline",
        start(s) {
          return s.search(/!?\[\[|==|%%|\$|#[\p{L}_\d]|\^[a-z\d-]+(?=\n|$)/iu);
        },
        tokenizer(s, tokens) {
          const m = s.match(
            /^(!?)\[\[([^\]\n|]+)(?:\|([^\]\n]*))?\]\]|^==([^=\n]+)==|^%%([\s\S]*?)%%|^\$\$([\s\S]+?)\$\$|^\$(\S(?:[^$\n]*?\S)?)\$(?!\d)|^#[\p{L}\p{M}\d_/-]+|^\^([a-z\d-]+)(?=\n|$)/iu,
          );
          if (!m) return;
          if (
            m[0].startsWith("#") &&
            (!/[^\d#]/.test(m[0]) ||
              /[\p{L}\d_/]$/u.test(tokens.at(-1)?.raw || ""))
          )
            return;
          return { type: "vaultInline", raw: m[0], m };
        },
        renderer(token) {
          const m: RegExpMatchArray = token.m;
          if (m[2]) {
            const n = m[2].trim(),
              label = m[3] || n;
            if (!m[1]) return localLink(n, esc(label), path);
            if (imageRE.test(n) || audioRE.test(n) || videoRE.test(n))
              return imageHTML(n, m[3] || "", path);
            const [note, anchor] = target(n, path).split("#");
            const key = note && resolve(v, note, path);
            const heading = localLink(
              n,
              esc(m[3] || title(note || path)),
              path,
            );
            if (
              !key ||
              !key.toLowerCase().endsWith(".md") ||
              ancestors.includes(key) ||
              ancestors.length > 3 ||
              budget.left-- <= 0
            )
              return heading;
            const content = section(v[key], anchor);
            return (
              '<span class="note-embed">' +
              heading +
              '<span class="embed-body" data-origin="' +
              esc(key) +
              '">' +
              renderNote(content, v, key, [...ancestors, key], budget, false) +
              "</span></span>"
            );
          }
          if (m[4]) return "<mark>" + esc(m[4]) + "</mark>";
          if (m[5] !== undefined) return "";
          if (m[6] || m[7]) return math(m[6] || m[7], !!m[6]);
          if (m[8]) return '<span data-block="' + esc(m[0]) + '"></span>';
          return (
            '<span class="tag" role="link" tabindex="0" data-tag="' +
            esc(m[0]) +
            '">' +
            esc(m[0]) +
            "</span>"
          );
        },
      },
    ],
    renderer: {
      paragraph({ tokens }) {
        if (
          !tokens.some(
            (t) => t.type === "vaultInline" && t.raw.startsWith("![["),
          )
        )
          return false;
        const content = this.parser.parseInline(tokens);
        return '<div class="embed-paragraph">' + content + "</div>";
      },
      html({ text }) {
        return /^<br\s*\/?>$/i.test(text) ? "<br>" : esc(text);
      },
      image({ href, text }) {
        return imageHTML(href, text, path);
      },
      link({ href, tokens }) {
        return localLink(href, this.parser.parseInline(tokens), path);
      },
      code({ text, lang }) {
        return (
          '<pre class="code-block"><button type="button" data-copy="true" aria-label="Copy code">Copy</button><code' +
          (lang ? ' data-language="' + esc(lang) + '"' : "") +
          ">" +
          esc(text) +
          "</code></pre>"
        );
      },
      checkbox({ checked }) {
        const pos = positions[count++];
        const canEdit =
          pos !== undefined && checked === (body[pos].toLowerCase() === "x");
        return (
          '<input type="checkbox" aria-label="Toggle task" ' +
          (checked ? "checked " : "") +
          (canEdit ? 'data-task="' + (pos + prefix.length) + '"' : "disabled") +
          "> "
        );
      },
      blockquote({ text }) {
        const [first, ...rest] = text.split("\n"),
          m = first.match(calloutRE);
        if (!m) return false;
        const kind = calloutKind(m[1]),
          label = m[3] || m[1][0].toUpperCase() + m[1].slice(1);
        const tag = m[2] ? "details" : "div",
          heading = m[2] ? "summary" : "div";
        const content =
          ancestors.length < 7
            ? renderNote(
                rest.join("\n"),
                v,
                path,
                [...ancestors, path],
                budget,
                false,
              )
            : esc(rest.join("\n"));
        return (
          "<" +
          tag +
          ' class="slate-callout callout-' +
          kind +
          '" ' +
          (m[2] === "+" ? "open" : "") +
          "><" +
          heading +
          ' class="callout-title">' +
          esc(label) +
          "</" +
          heading +
          ">" +
          content +
          "</" +
          tag +
          ">"
        );
      },
    },
  });
  let rendered = parser.parse(body, { async: false });
  if (references.length) {
    rendered +=
      '<ol class="footnotes">' +
      references
        .map((name, i) => {
          const n = i + 1,
            body = footnotes.get(name) || "";
          return (
            '<li data-footnote="' +
            n +
            '">' +
            esc(body) +
            ' <button class="foot-link" type="button" data-back="' +
            n +
            '" aria-label="Return to reference ' +
            n +
            '">↩</button></li>'
          );
        })
        .join("") +
      "</ol>";
  }
  // A nested quote or malformed list can make ordinal task mapping ambiguous.
  // Never edit the wrong task if the lexer and the source disagree.
  return count === positions.length
    ? rendered
    : rendered.replace(/data-task="\d+"/g, "disabled");
}
export function preview(s: string, v: Vault, path = "") {
  try {
    return clean(renderNote(s, v, path, [path], { left: 30 }, true));
  } catch {
    return "<pre>" + esc(s) + "</pre>";
  }
}
class Bullet extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const span = document.createElement("span");
    span.className = "live-bullet";
    span.textContent = "•";
    return span;
  }
}
class Task extends WidgetType {
  constructor(
    readonly done: boolean,
    readonly at: number,
  ) {
    super();
  }
  eq(w: Task) {
    return w.at === this.at && w.done === this.done;
  }
  toDOM(view: EditorView) {
    const c = document.createElement("input");
    c.type = "checkbox";
    c.checked = this.done;
    c.setAttribute("aria-label", "Toggle task");
    c.onchange = () =>
      view.dispatch({
        changes: {
          from: this.at,
          to: this.at + 1,
          insert: c.checked ? "x" : " ",
        },
        userEvent: "input",
      });
    return c;
  }
}
class Inline extends WidgetType {
  constructor(
    readonly html: string,
    readonly path: string,
    readonly from: number,
  ) {
    super();
  }
  eq(w: Inline) {
    return this.html === w.html && this.path === w.path && this.from === w.from;
  }
  toDOM(view: EditorView) {
    const el = document.createElement("span");
    el.className = "inline-render";
    el.innerHTML = this.html;
    if (this.html.includes("data-image"))
      this.cleanup = hydrateMedia(el, this.path);
    el.onmousedown = (e) => {
      if (
        (e.target as HTMLElement).closest(
          "a,summary,input,button,[data-note],[data-tag],video,audio",
        )
      )
        return;
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    };
    return el;
  }
  cleanup?: () => void;
  destroy() {
    this.cleanup?.();
  }
}
type Cell = { from: number; to: number };
function cellRanges(row: string, base: number) {
  const ranges: Cell[] = [];
  const separators = [...row.matchAll(/(?<!\\)\|/g)].map((m) => m.index!);
  if (!separators.length) return [];
  if (row.slice(0, separators[0]).trim()) separators.unshift(-1);
  if (row.slice(separators.at(-1)! + 1).trim()) separators.push(row.length);
  for (let i = 1; i < separators.length; i++) {
    const start = separators[i - 1] + 1,
      end = separators[i],
      raw = row.slice(start, end);
    const left = raw.length - raw.trimStart().length;
    ranges.push({
      from: base + start + left,
      to: base + start + left + raw.trim().length,
    });
  }
  return ranges;
}
class LiveTable extends WidgetType {
  constructor(
    readonly raw: string,
    readonly from: number,
    readonly html: string,
    readonly path: string,
  ) {
    super();
  }
  eq(other: LiveTable) {
    return (
      other.raw === this.raw &&
      other.from === this.from &&
      other.html === this.html
    );
  }
  cleanup?: () => void;
  destroy() {
    this.cleanup?.();
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    wrap.className = "slate-table reading";
    wrap.innerHTML = this.html;
    this.cleanup = hydrateMedia(wrap, this.path);
    const rows = this.raw.split("\n"),
      insertAt = this.from + this.raw.length;
    const current = () =>
      view.dom.isConnected &&
      view.state.sliceDoc(this.from, insertAt) === this.raw;
    let pos = this.from;
    const offsets = rows.map((row) => {
      const cells = cellRanges(row, pos);
      pos += row.length + 1;
      return cells;
    });
    offsets.splice(1, 1);
    const tools = document.createElement("div");
    const button = (label: string, action: () => void) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.onclick = () => {
        if (current()) action();
      };
      tools.append(b);
    };
    button("+ Row", () =>
      view.dispatch({
        changes: {
          from: insertAt,
          insert: "\n|" + "   |".repeat(offsets[0].length),
        },
        userEvent: "input",
      }),
    );
    button("+ Column", () =>
      view.dispatch({
        changes: {
          from: this.from,
          to: insertAt,
          insert: rows
            .map(
              (row, r) =>
                row.trimEnd() +
                (row.trimEnd().endsWith("|") ? "" : " |") +
                (r === 1 ? " --- |" : "   |"),
            )
            .join("\n"),
        },
        userEvent: "input",
      }),
    );
    button("Edit Markdown", () => {
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });
    wrap.prepend(tools);
    const cells = Array.from(
      wrap.querySelectorAll<HTMLTableCellElement>("th,td"),
    );
    cells.forEach((cell, i) => {
      const row = (cell.parentElement as HTMLTableRowElement).rowIndex,
        col = cell.cellIndex;
      const range = offsets[row]?.[col];
      if (!range) return;
      const { from, to } = range;
      const edit = () => {
        if (!current() || cell.querySelector("input")) return;
        const initial = view.state.sliceDoc(from, to),
          field = document.createElement("input");
        const contents = Array.from(cell.childNodes);
        field.setAttribute(
          "aria-label",
          "Row " + (row + 1) + " column " + (col + 1),
        );
        field.value = initial;
        cell.replaceChildren(field);
        let ended = false;
        const end = (cancel = false, next?: number) => {
          if (ended) return;
          ended = true;
          const value = field.value.replace(/(?<!\\)\|/g, "\\|");
          cell.replaceChildren(...contents);
          if (cancel || !current()) return;
          if (value !== initial)
            view.dispatch({
              changes: { from, to, insert: value },
              userEvent: "input",
            });
          if (next !== undefined && next >= 0 && next < cells.length)
            requestAnimationFrame(() => {
              const list = Array.from(
                view.dom.querySelectorAll<HTMLElement>(".slate-table"),
              );
              const table = list.find(
                (t) => t.dataset.pos === String(this.from),
              );
              table?.querySelectorAll<HTMLElement>("td,th")[next]?.click();
            });
        };
        field.onkeydown = (e) => {
          if (e.isComposing) return;
          if (["Escape", "Enter", "Tab"].includes(e.key)) {
            e.preventDefault();
            e.stopPropagation();
            end(
              e.key === "Escape",
              e.key === "Tab" ? i + (e.shiftKey ? -1 : 1) : undefined,
            );
          }
        };
        field.onblur = () => {
          if (wrap.isConnected) end();
        };
        field.focus();
        field.select();
      };
      cell.tabIndex = 0;
      cell.onclick = (e) => {
        if (!(e.target as Element).closest("a,[data-note],[data-tag],input"))
          edit();
      };
      cell.onkeydown = (e) => {
        if (e.key === "Enter" && e.target === cell) edit();
      };
    });
    wrap.dataset.pos = String(this.from);
    return wrap;
  }
}

const refreshEmbeds = StateEffect.define<null>();
const embedVersion = StateField.define<number>({
  create: () => 0,
  update(n, tr) {
    return tr.effects.some((e) => e.is(refreshEmbeds)) ? n + 1 : n;
  },
});
const changeFocus = StateEffect.define<boolean>();
const focused = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const e of tr.effects) if (e.is(changeFocus)) return e.value;
    return value;
  },
});
function live(path: string, data: { current: { v: Vault } }) {
  const rendered = new Map<string, string>();
  let version = -1;
  function render(s: string) {
    let html = rendered.get(s);
    if (!html) {
      html = preview(s, data.current.v, path);
      if (rendered.size > 80) rendered.clear();
      rendered.set(s, html);
    }
    return html;
  }
  return EditorView.decorations.compute(
    ["doc", "selection", focused, embedVersion],
    (state) => {
      if (version !== state.field(embedVersion)) {
        version = state.field(embedVersion);
        rendered.clear();
      }
      const out: Range<Decoration>[] = [];
      let fence = "",
        callout = "";
      const meta =
        state.doc.line(1).text.replace(/^\uFEFF/, "") === "---"
          ? state.doc.toString().match(frontmatter)?.[0].length || 0
          : 0;
      for (let i = 1; i <= state.doc.lines; i++) {
        const { from, to, text: s } = state.doc.line(i);
        const active = (a: number, b: number) =>
          state.field(focused) &&
          state.selection.ranges.some(
            (r) => r.from <= from + b && r.to >= from + a,
          );
        const line = (cls: string) =>
          out.push(Decoration.line({ class: cls }).range(from));
        const hide = (a: number, b: number, widget?: WidgetType) => {
          if (b > a)
            out.push(Decoration.replace({ widget }).range(from + a, from + b));
        };
        const mark = (
          a: number,
          b: number,
          cls: string,
          attributes?: Record<string, string>,
        ) => {
          if (b > a)
            out.push(
              Decoration.mark({ class: cls, attributes }).range(
                from + a,
                from + b,
              ),
            );
        };
        if (from < meta) {
          line("meta");
          const name = s.match(/^[\w -]+(?=:)/);
          if (name) mark(0, name[0].length, "meta-key");
          continue;
        }
        const start = s.match(/^\s*(`{3,}|~{3,})/);
        if (start || fence) {
          line("code");
          if (start) {
            if (!fence) fence = start[1];
            else if (start[1].startsWith(fence)) fence = "";
            line("code-fence");
          }
          continue;
        }
        if (s.includes("|") && i < state.doc.lines) {
          const rule = state.doc.line(i + 1).text;
          if (
            rule.includes("|") &&
            /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(rule)
          ) {
            let end = i + 1;
            while (
              end < state.doc.lines &&
              state.doc.line(end + 1).text.includes("|")
            )
              end++;
            const bottom = state.doc.line(end).to;
            if (!active(0, bottom - from) && bottom - from < 100000) {
              const raw = state.sliceDoc(from, bottom),
                html = render(raw);
              if (
                html.startsWith("<table>") &&
                html.trimEnd().endsWith("</table>")
              ) {
                out.push(
                  Decoration.replace({
                    block: true,
                    widget: new LiveTable(raw, from, html, path),
                  }).range(from, bottom),
                );
                i = end;
                continue;
              }
            }
          }
        }
        if (!s.startsWith(">")) callout = "";
        const h = s.match(/^(#{1,6})\s+/);
        let skip = 0;
        if (h) {
          line("h" + h[1].length);
          skip = h[0].length;
          if (!active(0, s.length)) hide(0, skip);
          else mark(0, skip, "format-mark");
        }
        if (s.startsWith(">")) {
          const prefix = s.match(/^> ?/)![0];
          const m = s.slice(prefix.length).match(calloutRE);
          if (m) {
            callout = calloutKind(m[1]);
            line("callout-title");
            skip = s.indexOf("]") + 1 + (m[2] ? 1 : 0);
            if (!active(0, skip)) {
              if (m[3]) hide(0, skip);
              else {
                hide(0, prefix.length + 2);
                hide(prefix.length + 2 + m[1].length, skip);
              }
            }
          } else {
            skip = prefix.length;
            if (!active(0, skip)) hide(0, skip);
          }
          line(callout ? "slate-callout callout-" + callout : "quote");
        }
        const task = s.match(taskRE);
        if (task && !active(task[1].length, task[0].length - 1)) {
          const at = task[1].length + 1;
          hide(
            s.search(/[-*+\d]/),
            task[0].length,
            new Task(task[2] !== " ", from + at),
          );
          if (task[2] !== " ") line("done");
          skip = task[0].length;
        } else if (!task) {
          const bullet = s.match(/^(\s*)[-*+] /);
          if (bullet) {
            line("bullet");
            skip = bullet[0].length;
            const a = bullet[1].length;
            if (!active(a, a + 1)) hide(a, a + 1, new Bullet());
          }
        }
        if (/^\s*(?:---+|\*\*\*+|___+)\s*$/.test(s) && !active(0, s.length)) {
          line("live-divider");
          continue;
        }
        if (s.length > 16000) continue;
        for (const m of s.matchAll(
          /\\.|(`+)(.+?)\1|(!?)\[\[([^\]\n|]+)(?:\|([^\]\n]*))?\]\]|(!?)\[([^\]\n]*)\]\(([^)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|==([^=]+)==|\*([^*\n]+)\*|(?<!\w)_([^_]+)_(?!\w)|(?<![\p{L}\d_/#])#[\p{L}\p{M}\d_/-]+|\$\$([^$]+)\$\$|\$(\S(?:[^$]*?\S)?)\$(?!\d)|%%(.*?)%%/gu,
        )) {
          const a = m.index!,
            b = a + m[0].length;
          if (a < skip || m[0].startsWith("\\")) continue;
          const reveal = active(a, b);
          if (m[4] || m[8]) {
            const n = m[4] || m[8],
              embed = !!(m[3] || m[6]);
            if (embed && !reveal) {
              hide(a, b, new Inline(render(m[0]), path, from + a));
              continue;
            }
            const external = /^https?:\/\//i.test(n);
            if (!m[4] && !m[7]) continue;
            const labelStart = m[4]
              ? a + 2 + (m[5] ? m[4].length + 1 : 0)
              : a + 1;
            const labelEnd = m[4] ? b - 2 : labelStart + m[7].length;
            if (!reveal) {
              hide(a, labelStart);
              hide(labelEnd, b);
            } else {
              mark(a, labelStart, "format-mark");
              mark(labelEnd, b, "format-mark");
            }
            mark(
              labelStart,
              labelEnd,
              "internal" + (external ? " external" : ""),
              external ? { "data-url": n } : { "data-note": target(n, path) },
            );
          } else if (m[0].startsWith("#")) {
            if (/[^#\d]/.test(m[0])) mark(a, b, "tag", { "data-tag": m[0] });
          } else if (m[0].startsWith("$")) {
            if (!reveal) hide(a, b, new Inline(render(m[0]), path, from + a));
          } else if (m[0].startsWith("%%")) {
            if (!reveal) hide(a, b);
            else mark(a, b, "meta");
          } else {
            const d = m[1]?.length || (m[13] || m[14] ? 1 : 2);
            if (!reveal) {
              hide(a, a + d);
              hide(b - d, b);
            } else {
              mark(a, a + d, "format-mark");
              mark(b - d, b, "format-mark");
            }
            mark(
              a,
              b,
              m[1]
                ? "code"
                : m[9] || m[10]
                  ? "strong"
                  : m[11]
                    ? "strike"
                    : m[12]
                      ? "highlight"
                      : "em",
            );
          }
        }
      }
      return Decoration.set(out, true);
    },
  );
}
function headingRange(state: EditorState, from: number, to: number) {
  const line = state.doc.lineAt(from);
  if (line.number === 1 && line.text === "---") {
    const end = state.doc.toString().match(frontmatter)?.[0].length;
    if (end && end > to) return { from: to, to: end };
  }
  const level = line.text.match(/^(#{1,6}) /)?.[1].length;
  if (!level) return null;
  let end = to,
    fence = "";
  for (let i = line.number + 1; i <= state.doc.lines; i++) {
    const next = state.doc.line(i),
      start = next.text.match(/^\s*(`{3,}|~{3,})/);
    if (start) {
      if (!fence) fence = start[1];
      else if (start[1].startsWith(fence)) fence = "";
    }
    if (!fence && (next.text.match(/^(#{1,6}) /)?.[1].length || 99) <= level)
      break;
    end = next.to;
  }
  return end > to ? { from: to, to: end } : null;
}
function properties(s: string, save: (s: string) => void) {
  const m = s.match(frontmatter);
  if (!m) return null;
  try {
    const doc = parseDocument(m[1]);
    if (doc.errors.length || !isMap(doc.contents)) return null;
    const entries = doc.contents.items;
    return (
      <details className="note-properties" open>
        <summary>Properties</summary>
        {entries.map(({ key, value }, i) => {
          if (!isScalar(key)) return null;
          const name = String(key.value);
          const editable =
            isScalar(value) &&
            value.range &&
            !/[\r\n]/.test(m[1].slice(value.range[0], value.range[1]));
          const change = (next: string | boolean) => {
            if (!isScalar(value) || !value.range) return;
            const [a, b] = value.range,
              old = value.value;
            const replacement =
              typeof old === "number"
                ? String(Number(next))
                : JSON.stringify(next);
            if (
              typeof old === "number" &&
              (!String(next).trim() || !Number.isFinite(Number(next)))
            )
              return;
            const offset = m[0].indexOf("\n") + 1;
            save(s.slice(0, offset + a) + replacement + s.slice(offset + b));
          };
          return (
            <div key={name + i}>
              <span>
                {name === "tags" ? (
                  <Icons.Tags />
                ) : isSeq(value) ? (
                  <Icons.List />
                ) : isScalar(value) && typeof value.value === "boolean" ? (
                  <Icons.SquareCheck />
                ) : isScalar(value) && typeof value.value === "number" ? (
                  <Icons.Hash />
                ) : (
                  <Icons.Text />
                )}
                {name}
              </span>
              {editable && isScalar(value) ? (
                typeof value.value === "boolean" ? (
                  <input
                    type="checkbox"
                    aria-label={name}
                    checked={value.value}
                    onChange={(e) => change(e.target.checked)}
                  />
                ) : (
                  <input
                    aria-label={name}
                    key={String(value.value)}
                    defaultValue={String(value.value ?? "")}
                    onBlur={(e) => {
                      if (e.target.value !== String(value.value ?? ""))
                        change(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") e.currentTarget.blur();
                      if (e.key === "Escape") {
                        e.currentTarget.value = String(value.value ?? "");
                        e.currentTarget.blur();
                      }
                    }}
                  />
                )
              ) : isSeq(value) ? (
                <div className="property-list">
                  {value.items.map((item, index) => {
                    const text = String(isScalar(item) ? item.value : item);
                    const wiki = text.match(
                      /^\[\[([^|\]]+)(?:\|([^\]]+))?\]\]$/,
                    );
                    return name === "tags" ? (
                      <span
                        key={index}
                        data-tag={"#" + text.replace(/^#/, "")}
                        className="tag"
                      >
                        {text}
                      </span>
                    ) : wiki ? (
                      <span
                        key={index}
                        data-note={wiki[1]}
                        className="internal"
                      >
                        {wiki[2] || wiki[1]}
                      </span>
                    ) : (
                      <span key={index}>{text}</span>
                    );
                  })}
                </div>
              ) : (
                <span>{String(value ?? "")}</span>
              )}
            </div>
          );
        })}
        <InlineProperty src={s} save={save} />
      </details>
    );
  } catch {
    return null;
  }
}
type HoverTarget = { key: string; reference: string; anchor: DOMRect };
function PagePreview({
  target,
  v,
  onOpen,
  onStay,
  onLeave,
  onClose,
}: {
  target: HoverTarget;
  v: Vault;
  onOpen: (key: string, tab: boolean) => void;
  onStay: () => void;
  onLeave: () => void;
  onClose: () => void;
}) {
  const content = useRef<HTMLDivElement>(null);
  const html = useMemo(() => {
    const text = section(
      v[target.key] || "",
      target.reference.split("#")[1] || "",
    );
    const excerpt = text.slice(0, 12000);
    try {
      return (
        clean(
          renderNote(excerpt, v, target.key, [target.key], { left: 4 }, false),
        ) + (text.length > excerpt.length ? "<p>…</p>" : "")
      );
    } catch {
      return "<pre>" + esc(excerpt) + "</pre>";
    }
  }, [target, v]);
  useEffect(() => {
    if (content.current) return hydrateMedia(content.current, target.key);
  }, [target, html]);
  const rect = target.anchor,
    width = Math.min(390, innerWidth - 24),
    spaceBelow = innerHeight - rect.bottom,
    above = spaceBelow < 300 && rect.top > spaceBelow;
  const placement = above
    ? { bottom: innerHeight - rect.top + 8 }
    : { top: rect.bottom + 8 };
  const height = Math.max(
    80,
    Math.min(365, (above ? rect.top : spaceBelow) - 20),
  );
  return createPortal(
    <div
      className="slate-markdown page-preview"
      role="region"
      aria-label="Page preview"
      style={{
        ...placement,
        width,
        maxHeight: height,
        left: Math.max(12, Math.min(rect.left - 12, innerWidth - width - 12)),
      }}
      data-origin={target.key}
      onMouseEnter={onStay}
      onMouseLeave={onLeave}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a");
        if (!a) return;
        e.preventDefault();
        if (a.dataset.note) {
          const origin =
            a.closest<HTMLElement>("[data-origin]")?.dataset.origin ||
            target.key;
          const note = resolve(v, a.dataset.note, origin);
          const anchor = a.dataset.note.indexOf("#");
          onOpen(
            note
              ? note + (anchor < 0 ? "" : a.dataset.note.slice(anchor))
              : a.dataset.note,
            e.ctrlKey || e.metaKey,
          );
        } else if (/^https?:\/\//i.test(a.href))
          window.open(a.href, "_blank", "noopener,noreferrer");
      }}
    >
      <div className="peek-bar">
        <button
          className="peek-title"
          onClick={(e) => onOpen(target.reference, e.ctrlKey || e.metaKey)}
        >
          {title(target.key)}
        </button>
        <button aria-label="Close page preview" onClick={onClose}>
          ×
        </button>
      </div>
      <div
        className="reading"
        ref={content}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>,
    document.body,
  );
}
function usePreviewHover(v: Vault, path: string, mode: string) {
  const owner = useRef<HTMLDivElement>(null);
  const [peek, setPeek] = useState<HoverTarget | null>(null);
  const timer = useRef<number>(0),
    hovered = useRef<HTMLElement | null>(null);
  const keep = () => clearTimeout(timer.current);
  const close = () => {
    keep();
    setPeek(null);
  };
  const leave = () => {
    keep();
    timer.current = window.setTimeout(close, 220);
  };
  const show = (a: HTMLElement) => {
    keep();
    const n = a.dataset.note || "",
      origin = a.closest<HTMLElement>("[data-origin]")?.dataset.origin || path;
    const key = resolve(v, n, origin);
    if (!key || !key.toLowerCase().endsWith(".md")) {
      close();
      return;
    }
    const hash = n.indexOf("#");
    timer.current = window.setTimeout(() => {
      if (!a.isConnected || hovered.current !== a) return;
      setPeek({
        key,
        reference: key + (hash < 0 ? "" : n.slice(hash)),
        anchor: a.getBoundingClientRect(),
      });
    }, 320);
  };
  useEffect(() => {
    const container = owner.current;
    if (!container) return;
    function over(e: MouseEvent) {
      const link = (e.target as Element).closest<HTMLElement>("[data-note]");
      if (!link || hovered.current === link) return;
      hovered.current = link;
      if (mode === "Read" || e.ctrlKey || e.metaKey) show(link);
    }
    function out(e: MouseEvent) {
      if (
        !hovered.current ||
        (e.relatedTarget instanceof Node &&
          hovered.current.contains(e.relatedTarget))
      )
        return;
      hovered.current = null;
      leave();
    }
    function press(e: KeyboardEvent) {
      if (e.key === "Escape") close();
      if (
        hovered.current &&
        !e.repeat &&
        (e.key === "Control" || e.key === "Meta")
      )
        show(hovered.current);
    }
    container.addEventListener("mouseover", over);
    container.addEventListener("mouseout", out);
    container.addEventListener("mousedown", close);
    window.addEventListener("keydown", press);
    window.addEventListener("resize", close);
    const scroll = container.closest(".scroll");
    scroll?.addEventListener("scroll", close);
    return () => {
      keep();
      hovered.current = null;
      container.removeEventListener("mouseover", over);
      container.removeEventListener("mouseout", out);
      container.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", press);
      window.removeEventListener("resize", close);
      scroll?.removeEventListener("scroll", close);
    };
  }, [mode, path, v]);
  useEffect(() => {
    close();
  }, [mode, path]);
  return { owner, peek, keep, leave, close };
}
const touchQuery = "(max-width: 760px), (pointer: coarse)";
const useTouchTools = () => window.matchMedia(touchQuery).matches;

// Keep offsets in CodeMirror document coordinates, including on CRLF files.
// Every toolbar operation is one undo step, even for multiline selections.
function replaceSelection(
  view: EditorView,
  from: number,
  to: number,
  insert: string,
  start: number,
  end = start,
) {
  const backwards =
    view.state.selection.main.anchor > view.state.selection.main.head;
  view.dispatch({
    changes: { from, to, insert },
    selection: {
      anchor: backwards ? end : start,
      head: backwards ? start : end,
    },
    annotations: isolateHistory.of("full"),
    userEvent: "input.format",
    scrollIntoView: true,
  });
}
function surrounded(state: EditorState, marker: string) {
  const { from, to } = state.selection.main,
    n = marker.length;
  if (from < n || to + n > state.doc.length) return false;
  if (
    state.sliceDoc(from - n, from) !== marker ||
    state.sliceDoc(to, to + n) !== marker
  )
    return false;
  if (marker === "*") {
    // **text** is bold only. The third star of ***text*** supplies italic.
    const left = state.sliceDoc(Math.max(0, from - 3), from);
    const right = state.sliceDoc(to, Math.min(state.doc.length, to + 3));
    if (
      left.endsWith("**") &&
      right.startsWith("**") &&
      !(left === "***" && right === "***")
    )
      return false;
  }
  return true;
}
function formatInline(view: EditorView, marker: string) {
  const state = view.state,
    { from, to } = state.selection.main,
    s = state.sliceDoc(from, to),
    n = marker.length;
  if (surrounded(state, marker)) {
    replaceSelection(view, from - n, to + n, s, from - n, to - n);
  } else if (
    s.length >= n * 2 &&
    s.startsWith(marker) &&
    s.endsWith(marker) &&
    !(
      marker === "*" &&
      s.startsWith("**") &&
      s.endsWith("**") &&
      !s.startsWith("***")
    )
  ) {
    const value = s.slice(n, -n);
    replaceSelection(view, from, to, value, from, from + value.length);
  } else {
    const left = s.match(/^[ \t]*/)?.[0] || "",
      right = s.slice(left.length).match(/[ \t]*$/)?.[0] || "";
    const body = s.slice(left.length, s.length - right.length),
      a = from + left.length + n;
    replaceSelection(
      view,
      from,
      to,
      left + marker + body + marker + right,
      a,
      a + body.length,
    );
  }
  return true;
}
type BlockStyle =
  | "paragraph"
  | "unordered"
  | "ordered"
  | "task"
  | "quote"
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6;
function formatLines(view: EditorView, style: BlockStyle) {
  const state = view.state,
    { from, to, anchor, head } = state.selection.main;
  const first = state.doc.lineAt(from).number,
    last = state.doc.lineAt(to > from ? to - 1 : to).number;
  const selected = Array.from({ length: last - first + 1 }, (_, i) =>
    state.doc.line(first + i),
  );
  const lineParts = selected.map((line) => {
    const indent = line.text.match(/^[ \t]*/)![0];
    const prefix =
      line.text
        .slice(indent.length)
        .match(
          /^(?:#{1,6}\s+|(?:[-+*]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|> ?)/,
        )?.[0] || "";
    return { line, from: line.from + indent.length, prefix };
  });
  const all = lineParts.every(({ prefix }) => {
    if (style === "task") return /\[[ xX]\]/.test(prefix);
    if (style === "unordered") return /^[-+*] $/.test(prefix);
    if (style === "ordered") return /^\d+[.)] $/.test(prefix);
    if (style === "quote") return prefix.startsWith(">");
    return false;
  });
  let i = 0;
  const changes = state.changes(
    lineParts
      .filter(({ line }) => selected.length === 1 || line.text.trim())
      .map(({ from, prefix }) => {
        const insert =
          all || style === "paragraph"
            ? ""
            : style === "task"
              ? "- [ ] "
              : style === "unordered"
                ? "- "
                : style === "ordered"
                  ? ++i + ". "
                  : style === "quote"
                    ? "> "
                    : "#".repeat(style) + " ";
        return { from, to: from + prefix.length, insert };
      }),
  );
  view.dispatch({
    changes,
    selection: {
      anchor: changes.mapPos(anchor, 1),
      head: changes.mapPos(head, 1),
    },
    annotations: isolateHistory.of("full"),
    userEvent: "input.format",
    scrollIntoView: true,
  });
}
function insertLink(view: EditorView, value: string) {
  const target = value.trim();
  if (!target) return;
  const state = view.state,
    { from, to } = state.selection.main;
  const label = state.sliceDoc(from, to).replace(/\r?\n/g, " ");
  if (/^https?:\/\//i.test(target)) {
    const body = (label || "Link").replace(/[\[\]]/g, "\\$&");
    const text =
      "[" +
      body +
      "](" +
      target
        .replace(/\s/g, "%20")
        .replaceAll("(", "%28")
        .replaceAll(")", "%29") +
      ")";
    replaceSelection(
      view,
      from,
      to,
      text,
      label ? from + text.length : from + 1,
      label ? from + text.length : from + 1 + body.length,
    );
  } else {
    const alias =
      label && label !== target && label !== title(target)
        ? "|" + label.replace(/[\[\]|]/g, " ")
        : "";
    const text = "[[" + target + alias + "]]";
    replaceSelection(view, from, to, text, from + text.length);
  }
}
function insertBlock(view: EditorView, kind: "table" | "code" | "rule") {
  const state = view.state,
    { from, to } = state.selection.main,
    raw = state.sliceDoc(from, to);
  const before = state.doc.lineAt(from).from === from ? "" : "\n",
    after = state.doc.lineAt(to).to === to ? "\n" : "\n\n";
  if (kind === "code") {
    const fence = "`".repeat(
      Math.max(3, ...Array.from(raw.matchAll(/`+/g), (m) => m[0].length + 1)),
    );
    const text = before + fence + "\n" + raw + "\n" + fence + after;
    const a = from + before.length + fence.length + 1;
    replaceSelection(view, from, to, text, a, a + raw.length);
  } else {
    const block =
      kind === "table"
        ? "| Column 1 | Column 2 |\n| --- | --- |\n|   |   |"
        : "---";
    const prefix = state.doc.lineAt(to).from === to ? "" : "\n\n";
    const text = prefix + block + after;
    replaceSelection(view, to, to, text, to + text.length);
  }
}

type TouchPanel = "headings" | "more" | "select" | "link" | null;
function TouchToolbar({
  view,
  state,
  v,
  dismiss,
}: {
  view: EditorView;
  state: EditorState;
  v: Vault;
  dismiss: () => void;
}) {
  const [panel, setPanel] = useState<TouchPanel>(null);
  const [query, queryChanged] = useState("");
  const [extend, extendChanged] = useState(false);
  const bar = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const range = state.selection.main;
  const line = state.doc.lineAt(range.head).text;
  const level = line.match(/^\s*(#{1,6})\s/)?.[1].length || 0;
  const links = useMemo(() => {
    if (panel !== "link") return [];
    const q = query.trim().toLocaleLowerCase();
    if (/^https?:\/\//i.test(q)) return [];
    const names = new Map<string, number>(),
      files = Object.keys(v);
    for (const file of files)
      names.set(title(file), (names.get(title(file)) ?? 0) + 1);
    return files
      .filter((file) => file.toLocaleLowerCase().includes(q))
      .sort(
        (a, b) =>
          Number(title(b).toLowerCase().startsWith(q)) -
            Number(title(a).toLowerCase().startsWith(q)) ||
          title(a).localeCompare(title(b)),
      )
      .slice(0, 30)
      .map((file) => ({
        file,
        name: title(file),
        target: file.toLowerCase().endsWith(".md")
          ? names.get(title(file)) === 1
            ? title(file)
            : file.slice(0, -3)
          : file,
      }));
  }, [v, panel, query]);
  const canSubmit =
    !!query.trim() &&
    !/[\r\n\[\]|]/.test(query) &&
    (!/^[a-z][\w+.-]*:/i.test(query) || /^https?:\/\//i.test(query));
  function edit(action: () => void, next: TouchPanel = null) {
    if (!view.dom.isConnected) return;
    setPanel(next);
    if (next !== "select") extendChanged(false);
    view.focus();
    action();
  }
  function set(next: TouchPanel) {
    if (panel === next) {
      edit(() => {});
      return;
    }
    if (next === "link") {
      const selected = state.sliceDoc(range.from, range.to);
      queryChanged(/^https?:\/\//i.test(selected) ? selected : "");
    } else view.focus();
    setPanel(next);
  }
  function choose(value: string) {
    edit(() => insertLink(view, value));
  }
  const tool = (
    label: string,
    Icon: Icons.LucideIcon,
    action: () => void,
    active?: boolean,
    disabled = false,
  ) => (
    <button
      type="button"
      key={label}
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={action}
      disabled={disabled}
    >
      <Icon size={20} aria-hidden="true" />
    </button>
  );
  useEffect(() => {
    function focusChanged() {
      requestAnimationFrame(() => {
        if (!view.dom.isConnected || !bar.current) return;
        if (!view.hasFocus && !bar.current.contains(document.activeElement))
          dismiss();
      });
    }
    function outside(e: Event) {
      if (
        e.target instanceof Node &&
        !bar.current?.contains(e.target) &&
        !view.dom.contains(e.target)
      )
        dismiss();
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusout", focusChanged);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusout", focusChanged);
    };
  }, [view, dismiss]);
  useEffect(() => {
    if (panel === "link") {
      input.current?.focus({ preventScroll: true });
      input.current?.select();
    }
  }, [panel]);
  useEffect(() => {
    let frame = 0;
    function keepInView() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!bar.current || !view.dom.isConnected || !view.hasFocus) return;
        const scroll = view.dom.closest<HTMLElement>(".scroll"),
          caret = view.coordsAtPos(view.state.selection.main.head);
        if (!scroll || !caret) return;
        const rect = scroll.getBoundingClientRect(),
          bottom =
            Math.min(rect.bottom, bar.current.getBoundingClientRect().top) - 16;
        if (bottom - rect.top < 30) return;
        if (caret.bottom > bottom) scroll.scrollTop += caret.bottom - bottom;
        else if (caret.top < rect.top + 10)
          scroll.scrollTop -= rect.top + 10 - caret.top;
      });
    }
    keepInView();
    window.visualViewport?.addEventListener("resize", keepInView);
    window.addEventListener("resize", keepInView);
    return () => {
      cancelAnimationFrame(frame);
      window.visualViewport?.removeEventListener("resize", keepInView);
      window.removeEventListener("resize", keepInView);
    };
  }, [view, state, panel]);
  return createPortal(
    <div
      className="editor-touchbar"
      ref={bar}
      onMouseDown={(e) => {
        if ((e.target as Element).closest("button")) e.preventDefault();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          edit(() => {});
        }
        if (e.target === input.current) e.stopPropagation();
      }}
    >
      {panel === "link" && (
        <div className="touch-links">
          <div className="touch-link-list" aria-label="Note suggestions">
            {links.map(({ file, name, target }) => (
              <button type="button" key={file} onClick={() => choose(target)}>
                <Icons.FileText />
                <span>{name}</span>
                <small>{folder(file)}</small>
              </button>
            ))}
            {!links.length && query && (
              <div>
                {canSubmit
                  ? /^https?:\/\//i.test(query)
                    ? "Insert web link"
                    : "Link to a new note"
                  : "Enter a valid note name or URL"}
              </div>
            )}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (canSubmit) choose(query);
            }}
          >
            <button
              type="button"
              aria-label="Cancel link"
              onClick={() => edit(() => {})}
            >
              <Icons.X />
            </button>
            <input
              ref={input}
              aria-label="Note name or URL"
              placeholder="Note name or URL"
              value={query}
              onChange={(e) => queryChanged(e.target.value)}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="done"
            />
            <button
              type="submit"
              aria-label="Insert link"
              disabled={!canSubmit}
            >
              <Icons.Check />
            </button>
          </form>
        </div>
      )}
      {panel === "headings" && (
        <div className="touch-tools" role="toolbar" aria-label="Heading levels">
          {(["paragraph", 1, 2, 3, 4, 5, 6] as const).map((n, i) => (
            <button
              type="button"
              key={n}
              aria-pressed={level === i}
              aria-label={i ? "Heading " + i : "Paragraph"}
              onClick={() => edit(() => formatLines(view, n))}
            >
              {i ? "H" + i : "¶"}
            </button>
          ))}
        </div>
      )}
      {panel === "more" && (
        <div
          className="touch-tools touch-more"
          role="toolbar"
          aria-label="More formatting"
        >
          {tool(
            "Redo",
            Icons.Redo2,
            () => edit(() => redo(view), "more"),
            undefined,
            !redoDepth(state),
          )}
          {tool("Selection controls", Icons.TextCursor, () => set("select"))}
          {tool(
            "Bullet list",
            Icons.List,
            () => edit(() => formatLines(view, "unordered")),
            /^\s*[-*+] /.test(line),
          )}
          {tool(
            "Numbered list",
            Icons.ListOrdered,
            () => edit(() => formatLines(view, "ordered")),
            /^\s*\d+[.)] /.test(line),
          )}
          {tool("Increase indent", Icons.IndentIncrease, () =>
            edit(() => indentMore(view), "more"),
          )}
          {tool("Decrease indent", Icons.IndentDecrease, () =>
            edit(() => indentLess(view), "more"),
          )}
          {tool(
            "Blockquote",
            Icons.TextQuote,
            () => edit(() => formatLines(view, "quote")),
            /^\s*>/.test(line),
          )}
          {tool(
            "Highlight",
            Icons.Highlighter,
            () => edit(() => formatInline(view, "==")),
            surrounded(state, "=="),
          )}
          {tool(
            "Strikethrough",
            Icons.Strikethrough,
            () => edit(() => formatInline(view, "~~")),
            surrounded(state, "~~"),
          )}
          {tool(
            "Inline code",
            Icons.Code,
            () => edit(() => formatInline(view, "`")),
            surrounded(state, "`"),
          )}
          {tool("Code block", Icons.SquareCode, () =>
            edit(() => insertBlock(view, "code")),
          )}
          {tool("Insert table", Icons.Table, () =>
            edit(() => insertBlock(view, "table")),
          )}
          {tool("Horizontal rule", Icons.Minus, () =>
            edit(() => insertBlock(view, "rule")),
          )}
        </div>
      )}
      {panel === "select" && (
        <div
          className="touch-tools"
          role="toolbar"
          aria-label="Selection controls"
        >
          {tool("Back to formatting", Icons.ChevronLeft, () => set("more"))}
          {tool("Move left", Icons.ArrowLeft, () =>
            edit(
              () => (extend ? selectCharLeft : cursorCharLeft)(view),
              "select",
            ),
          )}
          {tool("Move right", Icons.ArrowRight, () =>
            edit(
              () => (extend ? selectCharRight : cursorCharRight)(view),
              "select",
            ),
          )}
          {tool(
            "Extend selection",
            Icons.TextSelect,
            () => extendChanged(!extend),
            extend,
          )}
          {tool("Select word", Icons.WholeWord, () =>
            edit(() => {
              const word = state.wordAt(range.head);
              if (word) view.dispatch({ selection: word });
            }, "select"),
          )}
          {tool("Select line", Icons.TextCursorInput, () =>
            edit(() => {
              const l = state.doc.lineAt(range.head);
              view.dispatch({ selection: { anchor: l.from, head: l.to } });
            }, "select"),
          )}
          {tool("Select all", Icons.ScanText, () =>
            edit(
              () =>
                view.dispatch({
                  selection: { anchor: 0, head: state.doc.length },
                }),
              "select",
            ),
          )}
        </div>
      )}
      {panel !== "link" && (
        <div
          role="toolbar"
          aria-label="Markdown formatting"
          className="touch-tools"
        >
          {tool(
            "Undo",
            Icons.Undo2,
            () => edit(() => undo(view)),
            undefined,
            !undoDepth(state),
          )}
          {tool(
            "Heading",
            Icons.Heading,
            () => set("headings"),
            panel === "headings" || level > 0,
          )}
          {tool(
            "Bold",
            Icons.Bold,
            () => edit(() => formatInline(view, "**")),
            surrounded(state, "**"),
          )}
          {tool(
            "Italic",
            Icons.Italic,
            () => edit(() => formatInline(view, "*")),
            surrounded(state, "*"),
          )}
          {tool("Link", Icons.Link, () => set("link"))}
          {tool(
            "Task list",
            Icons.ListTodo,
            () => edit(() => formatLines(view, "task")),
            taskRE.test(line),
          )}
          {tool(
            "More formatting",
            Icons.Ellipsis,
            () => set("more"),
            panel === "more" || panel === "select",
          )}
          {tool("Dismiss keyboard", Icons.KeyboardOff, () => {
            view.contentDOM.blur();
            dismiss();
          })}
        </div>
      )}
    </div>,
    document.body,
  );
}

CodeMirror.commands.save = (cm: CodeMirror) => {
  cm.cm6.dom.dispatchEvent(new CustomEvent("slate:write", { bubbles: true }));
};
export const editorPrefix = new WeakMap<EditorView, string>();
type Props = {
  keybindings?: string;
  pairs?: boolean;
  lineNumbers?: boolean;
  propertiesMode?: string;
  generation?: number;
  commands?: [string, () => void, string?][];
  slash?: boolean;
  path: string;
  s: string;
  v: Vault;
  mode: string;
  save: (s: string) => void;
  editor: { current: EditorView | null };
  go: (n: string, tag?: boolean, tab?: boolean) => void;
};
// A pane outlives the keyed React component for a single tab. Retain just
// immutable CodeMirror values. Keeping EditorState itself would keep old
// listeners, React callbacks and snapshots of the entire vault alive.
type NoteSession = {
  source: string;
  prefix: string;
  selection: EditorState["selection"];
  history: unknown;
  folds: DecorationSet;
};
type PaneSessions = {
  generation: number;
  notes: Map<string, NoteSession>;
  characters: number;
};
const sessions = new WeakMap<Props["editor"], PaneSessions>();
function paneSessions(editor: Props["editor"], generation: number) {
  let pane = sessions.get(editor);
  if (!pane || pane.generation !== generation) {
    pane = { generation, notes: new Map(), characters: 0 };
    sessions.set(editor, pane);
  }
  return pane;
}
function takeSession(pane: PaneSessions, path: string) {
  const entry = pane.notes.get(path);
  if (entry) {
    pane.notes.delete(path);
    pane.characters -= entry.source.length + entry.prefix.length;
  }
  return entry;
}
function retainSession(
  pane: PaneSessions,
  path: string,
  source: string,
  prefix: string,
  state: EditorState,
) {
  takeSession(pane, path);
  // Preserve original newlines for the equality check during restore.
  if (
    source.length + prefix.length > 8_000_000 ||
    state.doc.toString() !== source.replace(/\r\n?/g, "\n")
  )
    return;
  const entry = {
    source,
    prefix,
    selection: state.selection,
    // A fast tab round trip should not merge two separate bursts of typing.
    history: state
      .update({ annotations: isolateHistory.of("full") })
      .state.field(historyField),
    folds: state.field(foldState),
  };
  pane.notes.set(path, entry);
  pane.characters += source.length + prefix.length;
  while (pane.notes.size > 32 || pane.characters > 8_000_000) {
    takeSession(pane, pane.notes.keys().next().value!);
  }
}

// The old immutable vault is common to every pane that saw the edit.
// Remember the exact ranges, since a text diff cannot locate an insertion
// among repeated characters or preserve disjoint changes from multiple cursors.
type PeerEdit = { path: string; prefix: string; changes: ChangeSet };
const peerEdits = new WeakMap<Vault, PeerEdit>();
const normalized = (value: string) => value.replace(/\r\n?/g, "\n");
function projectEdit(
  edit: PeerEdit,
  view: EditorView,
  prefix: string,
  next: string,
) {
  const doc = view.state.doc;
  const offset = normalized(edit.prefix).length - normalized(prefix).length;
  if (edit.changes.length + offset !== doc.length) return;
  const ranges: ChangeSpec[] = [];
  let valid = true;
  edit.changes.iterChanges((from, to, _a, _b, insert) => {
    if (from + offset < 0) valid = false;
    else ranges.push({ from: from + offset, to: to + offset, insert });
  });
  if (!valid) return;
  const changes =
    offset === 0 ? edit.changes : ChangeSet.of(ranges, doc.length);
  // Disk reloads, recovery and unrelated replacements must still invalidate
  // previous history. Only map a change when the result is an exact match.
  if (changes.apply(doc).toString() === next) return changes;
}

// Explorer drags carry both a link fallback and the actual vault paths. Use
// the paths to disambiguate duplicates and embed non-Markdown resources.
function fileDrop(view: EditorView, file: string, vault: () => Vault) {
  const surface =
    view.dom.closest<HTMLElement>(".scroll.view-content") || view.dom;
  const marker = document.createElement("div");
  marker.style.cssText =
    "position:fixed;pointer-events:none;background:var(--accent);width:2px;z-index:100";
  const hide = () => marker.remove();
  const mime = "application/x-slate-path";
  function receive(e: DragEvent) {
    const dt = e.dataTransfer;
    if (
      !dt?.types.includes(mime) ||
      dt.types.includes("application/x-slate-tab") ||
      dt.types.includes("Files")
    )
      return;
    e.preventDefault();
    e.stopPropagation();
    const bounds = view.contentDOM.getBoundingClientRect();
    const pos =
      e.clientY >= bounds.bottom
        ? view.state.doc.length
        : e.clientY < bounds.top
          ? 0
          : view.posAtCoords({ x: e.clientX, y: e.clientY }, false);
    if (e.type === "dragover") {
      dt.dropEffect = "copy";
      const caret = view.coordsAtPos(pos);
      if (!caret) return hide();
      Object.assign(marker.style, {
        left: caret.left + "px",
        top: caret.top + "px",
        height: caret.bottom - caret.top + "px",
      });
      if (!marker.isConnected) document.body.append(marker);
      return;
    }
    hide();
    const first = dt.getData(mime);
    let names = [first];
    try {
      const list = JSON.parse(dt.getData("application/x-slate-list"));
      if (Array.isArray(list) && list.includes(first))
        names = Array.from(new Set(list));
    } catch {}
    const v = vault();
    const valid = names.filter(
      (k) =>
        typeof k === "string" &&
        !/[\r\n]/.test(k) &&
        (Object.hasOwn(v, k) || !!attachmentType(k)),
    );
    if (!valid.length) return;
    const counts = new Map<string, number>();
    for (const k of Object.keys(v)) {
      const short = k.split("/").pop()!.toLowerCase();
      counts.set(short, (counts.get(short) || 0) + 1);
    }
    const insert = valid
      .map((k) => {
        const name = k.split("/").pop()!;
        const short = name.replace(/\.md$/i, "");
        const target =
          counts.get(name.toLowerCase()) === 1 && resolve(v, short, file) === k
            ? short
            : k.replace(/\.md$/i, "");
        return (/\.md$/i.test(k) ? "" : "!") + "[[" + target + "]]";
      })
      .join("\n");
    view.dispatch({
      changes: { from: pos, insert },
      selection: { anchor: pos + insert.length },
      annotations: [
        isolateHistory.of("full"),
        Transaction.userEvent.of("input.drop"),
      ],
      scrollIntoView: true,
    });
    view.focus();
  }
  // The scroll container owns the whitespace below short documents.
  function placeCursor(e: MouseEvent) {
    if (e.button || e.defaultPrevented || !(e.target instanceof HTMLElement))
      return;
    if (
      !e.target.matches(
        "article,.scroll.view-content,.slate-markdown,[data-keybindings],.cm-editor",
      )
    )
      return;
    const rect = view.contentDOM.getBoundingClientRect();
    const box = surface.getBoundingClientRect();
    if (e.clientX >= box.left + surface.clientWidth || e.clientY < rect.top)
      return;
    const head =
      e.clientY >= rect.bottom
        ? view.state.doc.length
        : view.posAtCoords(
            {
              x: Math.max(rect.left, Math.min(rect.right - 1, e.clientX)),
              y: e.clientY,
            },
            false,
          );
    e.preventDefault();
    view.dispatch({
      selection: {
        anchor: e.shiftKey ? view.state.selection.main.anchor : head,
        head,
      },
      scrollIntoView: true,
    });
    view.focus();
  }
  surface.addEventListener("mousedown", placeCursor);
  surface.addEventListener("dragover", receive, true);
  surface.addEventListener("drop", receive, true);
  surface.addEventListener("dragleave", hide, true);
  window.addEventListener("dragend", hide, true);
  window.addEventListener("drop", hide, true);
  return () => {
    hide();
    surface.removeEventListener("mousedown", placeCursor);
    surface.removeEventListener("dragover", receive, true);
    surface.removeEventListener("drop", receive, true);
    surface.removeEventListener("dragleave", hide, true);
    window.removeEventListener("dragend", hide, true);
    window.removeEventListener("drop", hide, true);
  };
}
export function Editor({
  generation = 0,
  keybindings = "standard",
  pairs = true,
  lineNumbers = false,
  propertiesMode = "visible",
  s: raw,
  v,
  mode,
  save: persistNote,
  editor,
  go,
  path,
  commands,
  slash = false,
}: Props) {
  // Keep frontmatter outside the live editing buffer so gg, Ctrl+Home,
  // select-all and deletion cannot accidentally consume the YAML header.
  const candidate =
    mode === "Live" && propertiesMode !== "source"
      ? raw.match(frontmatter)?.[0]
      : undefined;
  const fields = useMemo(
    () => (candidate ? properties(raw, persistNote) : null),
    [candidate, raw, persistNote],
  );
  const prefix =
    fields && candidate
      ? candidate + (raw.slice(candidate.length).match(/^\r?\n/)?.[0] ?? "")
      : "";
  const s = raw.slice(prefix.length);
  const save = (text: string) =>
    persistNote(
      prefix && !prefix.endsWith("\n") && text
        ? prefix + "\n" + text
        : prefix + text,
    );
  const hover = usePreviewHover(v, path, mode);
  const [touch, setTouch] = useState<{
    view: EditorView;
    state: EditorState;
  } | null>(null);
  const dismissTouch = useMemo(() => () => setTouch(null), []);
  useEffect(() => {
    const media = window.matchMedia(touchQuery);
    function update() {
      if (!media.matches) {
        setTouch(null);
        return;
      }
      const view = editor.current;
      if (view?.hasFocus) setTouch({ view, state: view.state });
    }
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [editor]);
  const reading = useRef<HTMLDivElement>(null),
    el = useRef<HTMLDivElement>(null);
  const previousVault = useRef(v);
  const data = useRef({ save, v, go, s, prefix, commands, slash }),
    source = useRef(s);
  data.current = { save, v, go, s, prefix, commands, slash };
  const previousText = useRef(s);
  useEffect(() => {
    if (mode === "Live" && previousText.current === s && s.includes("![[")) {
      editor.current?.dispatch({ effects: refreshEmbeds.of(null) });
    }
    previousText.current = s;
  }, [v, s, mode]);
  const undoStack = useMemo(() => new Compartment(), []);
  const display = useMemo(
    () => (mode === "Read" ? preview(s, v, path) : ""),
    [s, mode, v, path],
  );
  useEffect(() => {
    if (mode === "Read" && reading.current)
      return hydrateMedia(reading.current, path);
  }, [mode, display, path]);
  useEffect(() => {
    if (mode === "Read") return;
    const appearance =
      mode === "Live"
        ? live(path, data)
        : syntaxHighlighting(defaultHighlightStyle);
    source.current = s;
    const pane = paneSessions(editor, generation);
    const cached = takeSession(pane, path);
    const previous =
      cached && cached.prefix + cached.source === raw ? cached : undefined;
    // CodeMirror normally appends its bottom panel to the document. Keep
    // modal controls in the pane even when the article scrolls out of view.
    const surface = el.current?.closest(".scroll.view-content");
    const status =
      surface && keybindings !== "standard"
        ? document.createElement("div")
        : null;
    if (status) {
      status.className = "editor-status";
      status.dataset.binding = keybindings;
      surface!.after(status);
    }
    let state = EditorState.create({
      doc: normalized(previous?.source ?? s),
      selection: previous?.selection,
      extensions: [
        status ? panels({ bottomContainer: status }) : [],
        undoStack.of(
          previous
            ? [history(), historyField.init(() => previous.history)]
            : history(),
        ),
        previous ? foldState.init(() => previous.folds) : [],
        focused,
        embedVersion,
        EditorView.focusChangeEffect.of((_, isFocused) =>
          changeFocus.of(isFocused),
        ),
        keybindings === "vim"
          ? vim({ status: true })
          : keybindings === "helix"
            ? helixMode()
            : [],
        lineNumbers ? numbered() : [],
        markdown({ base: markdownLanguage, addKeymap: false }),
        foldService.of(headingRange),
        foldGutter({
          markerDOM(open) {
            const span = document.createElement("span");
            span.className = open ? "fold-open" : "fold-shut";
            span.title = open ? "Fold" : "Unfold";
            return span;
          },
        }),
        EditorView.lineWrapping,
        window.matchMedia("(pointer: coarse)").matches ? [] : drawSelection(),
        EditorView.scrollMargins.of(() =>
          useTouchTools() ? { bottom: 66 } : null,
        ),
        highlightSpecialChars(),
        highlightSelectionMatches(),
        EditorState.tabSize.of(4),
        EditorView.contentAttributes.of({
          "aria-label": "Markdown editor",
          spellcheck: "true",
        }),
        // Linux layouts can emit lowercase "z" even with Ctrl + Shift.
        // CodeMirror tries the unshifted character binding first in that
        // case, turning Redo into a second Undo whenever undo is available.
        EditorView.domEventHandlers({
          keydown(event, view) {
            if (
              event.isComposing ||
              event.altKey ||
              !event.shiftKey ||
              !(event.ctrlKey || event.metaKey) ||
              event.key.toLowerCase() !== "z"
            )
              return false;
            event.preventDefault();
            redo(view);
            return true;
          },
        }),
        keymap.of([
          ...completionKeymap,
          { key: "Mod-b", run: (view) => formatInline(view, "**") },
          { key: "Mod-i", run: (view) => formatInline(view, "*") },
          { key: "Tab", run: acceptCompletion },
          {
            key: "Mod-Enter",
            run(view) {
              const { from, to, text } = view.state.doc.lineAt(
                  view.state.selection.main.head,
                ),
                task = text.match(taskRE);
              if (task) {
                const at = from + task[1].length + 1;
                view.dispatch({
                  changes: {
                    from: at,
                    to: at + 1,
                    insert: task[2] === " " ? "x" : " ",
                  },
                  userEvent: "input",
                });
              } else if (!/^\s*(?:#|>|\x60\x60\x60|---)/.test(text)) {
                const prefix =
                  text.match(/^\s*(?:[-+*] |\d+[.)] )/)?.[0] ||
                  text.match(/^\s*/)?.[0] ||
                  "";
                view.dispatch({
                  changes: {
                    from: Math.min(from + prefix.length, to),
                    insert: (prefix.trim() ? "" : "- ") + "[ ] ",
                  },
                  userEvent: "input",
                });
              } else return false;
              return true;
            },
          },
        ]),
        pairs ? markdownPairs() : [],
        listEditing,
        keymap.of([
          ...defaultKeymap,
          // Empty pane histories must not fall through to native browser undo.
          ...historyKeymap.map((binding) => ({
            ...binding,
            preventDefault: true,
          })),
          ...searchKeymap,
          ...foldKeymap,
          indentWithTab,
        ]),
        autocompletion({
          activateOnTypingDelay: 65,
          optionClass: (c) => (c.type === "slash" ? "slash-command" : ""),
          override: [
            (c) => {
              if (
                !data.current.slash ||
                !data.current.commands?.length ||
                !c.state.selection.main.empty ||
                c.state.selection.ranges.length > 1
              )
                return null;
              const m = c.matchBefore(/(?:^|\s)\/[\p{L}\p{M}\d _-]{0,90}$/u);
              if (!m) return null;
              const offset = m.from + m.text.indexOf("/");
              if (
                offset > 0 &&
                !/\s/.test(c.state.sliceDoc(offset - 1, offset))
              )
                return null;
              for (
                let node: ReturnType<
                  ReturnType<typeof syntaxTree>["resolveInner"]
                > | null = syntaxTree(c.state).resolveInner(c.pos, -1);
                node;
                node = node.parent
              ) {
                if (
                  [
                    "FencedCode",
                    "InlineCode",
                    "CodeBlock",
                    "URL",
                    "Link",
                  ].includes(node.name)
                )
                  return null;
              }
              return {
                from: offset + 1,
                validFor: /^[\p{L}\p{M}\d _-]{0,90}$/u,
                options: data.current.commands.map(
                  ([label, , detail], index) => ({
                    label,
                    detail,
                    type: "slash",
                    boost: Math.max(-20, 0 - index),
                    apply(
                      view: EditorView,
                      _completion: Completion,
                      from: number,
                      to: number,
                    ) {
                      if (
                        from <= 0 ||
                        view.state.sliceDoc(from - 1, from) !== "/" ||
                        !data.current.slash
                      )
                        return;
                      view.dispatch({
                        changes: { from: from - 1, to, insert: "" },
                        selection: { anchor: from - 1 },
                        userEvent: "input.complete",
                      });
                      view.focus();
                      // Commands may export or duplicate the current note. Wait for
                      // the parent to receive the slash-free document first.
                      window.setTimeout(() => {
                        if (view.dom.isConnected)
                          data.current.commands?.find(
                            ([name]) => name === label,
                          )?.[1]();
                      }, 0);
                    },
                  }),
                ),
              };
            },

            (c) => {
              const m = c.matchBefore(/\[\[[^\]]*$/);
              if (!m) return null;
              const files = Object.keys(data.current.v),
                counts = new Map<string, number>();
              files.forEach((k) =>
                counts.set(title(k), (counts.get(title(k)) || 0) + 1),
              );
              const closing =
                c.state.sliceDoc(c.pos, c.pos + 2) === "]]" ? "" : "]]";
              const [name, heading] = m.text.slice(2).split("#");
              if (heading !== undefined) {
                const k = name ? resolve(data.current.v, name, path) : path;
                if (!k) return null;
                return {
                  from: m.from + 3 + name.length,
                  options: [
                    ...data.current.v[k].matchAll(/^#{1,6} (.+)$/gm),
                  ].map((x) => ({ label: x[1], apply: x[1] + closing })),
                };
              }
              return {
                from: m.from + 2,
                options: files.map((k) => ({
                  label: title(k),
                  detail: folder(k),
                  apply:
                    ((counts.get(title(k)) || 0) > 1 || !k.endsWith(".md")
                      ? k.replace(/\.md$/, "")
                      : title(k)) + closing,
                })),
              };
            },
          ],
        }),
        EditorView.updateListener.of((u) => {
          if (
            u.view.hasFocus &&
            (u.focusChanged || u.selectionSet || u.docChanged) &&
            useTouchTools()
          )
            setTouch({ view: u.view, state: u.state });
          if (
            u.docChanged &&
            !u.transactions.some((t) => t.annotation(Transaction.remote))
          ) {
            const { v: before, prefix: hidden } = data.current;
            const prior = peerEdits.get(before);
            const changes =
              prior?.path === path &&
              prior.prefix === hidden &&
              prior.changes.newLength === u.changes.length
                ? prior.changes.compose(u.changes)
                : u.changes;
            peerEdits.set(before, { path, prefix: hidden, changes });
            const next = u.state.doc.toString();
            source.current = source.current.includes("\r\n")
              ? next.replaceAll("\n", "\r\n")
              : next;
            data.current.save(source.current);
          }
        }),
        appearance,
        EditorView.theme({}, { dark: true }),
      ],
    });
    // Switching Source / Live changes the *visible* buffer, even when the
    // stored note is identical. Map body history past the hidden YAML header.
    if (previous && previous.prefix !== prefix) {
      const difference =
        normalized(previous.prefix).length - normalized(prefix).length;
      const changes = state.changes({
        from: 0,
        to: Math.max(0, -difference),
        insert: normalized(previous.prefix).slice(0, Math.max(0, difference)),
      });
      state = state.update({
        changes,
        selection: state.selection.map(changes, 1),
        annotations: [
          Transaction.addToHistory.of(false),
          Transaction.remote.of(true),
        ],
        filter: false,
      }).state;
    }
    const view = new EditorView({ parent: el.current!, state });
    editor.current = view;
    editorPrefix.set(view, prefix);
    const removeDrop = fileDrop(view, path, () => data.current.v);
    return () => {
      removeDrop();
      setTouch(null);
      retainSession(
        pane,
        path,
        source.current,
        editorPrefix.get(view) ?? prefix,
        view.state,
      );
      editor.current = null;
      view.destroy();
      status?.remove();
    };
  }, [mode, path, generation, keybindings, pairs, lineNumbers, propertiesMode]);
  useEffect(() => {
    const e = editor.current;
    const peer = peerEdits.get(previousVault.current);
    previousVault.current = v;
    if (e) editorPrefix.set(e, prefix);
    if (!e || source.current === s) return;
    const old = e.state.doc.toString(),
      next = s.replace(/\r\n?/g, "\n");
    source.current = s;
    if (peer?.path === path) {
      const changes = projectEdit(peer, e, prefix, next);
      if (changes) {
        e.dispatch({
          changes,
          annotations: [
            Transaction.remote.of(true),
            Transaction.addToHistory.of(false),
            isolateHistory.of("full"),
          ],
          filter: false,
        });
        return;
      }
    }
    // A disk reload or a recovery operation replaced this
    // note. Preserve the mapped cursor but never replay edits from a stale
    // revision over the replacement, even on newline-only changes.
    e.dispatch({ effects: undoStack.reconfigure([]) });
    let a = 0,
      b = 0;
    while (a < old.length && a < next.length && old[a] === next[a]) a++;
    while (
      b < old.length - a &&
      b < next.length - a &&
      old[old.length - b - 1] === next[next.length - b - 1]
    )
      b++;
    e.dispatch({
      effects: undoStack.reconfigure(history()),
      changes: {
        from: a,
        to: old.length - b,
        insert: next.slice(a, next.length - b),
      },
      annotations: [
        Transaction.remote.of(true),
        Transaction.addToHistory.of(false),
      ],
    });
  }, [s, mode, path, generation, prefix, v]);
  function follow(a: HTMLElement, tab = false) {
    const n = a.dataset.note,
      tag = a.dataset.tag,
      url = a.dataset.url || a.getAttribute("href");
    if (n) {
      const origin =
        a.closest<HTMLElement>("[data-origin]")?.dataset.origin || path;
      const resolved = resolve(v, n, origin);
      go(
        resolved
          ? resolved + n.slice(n.indexOf("#") < 0 ? n.length : n.indexOf("#"))
          : n,
        false,
        tab,
      );
    } else if (tag) go(tag, true);
    else if (url && /^https?:\/\//i.test(url))
      window.open(url, "_blank", "noopener,noreferrer");
  }
  const selector = "[data-note],[data-tag],[data-url],a";
  return (
    <div
      ref={hover.owner}
      className="slate-markdown"
      onMouseDownCapture={(e) => {
        if ((e.target as HTMLElement).closest(".page-preview")) return;
        if (mode === "Read" || e.button !== 0 || e.altKey || e.shiftKey) return;
        const a = (e.target as HTMLElement).closest<HTMLElement>(selector);
        if (!a) return;
        e.preventDefault();
        e.stopPropagation();
        follow(a, e.ctrlKey || e.metaKey);
      }}
      onKeyDown={(e) => {
        if (mode === "Read" && e.key === "Enter") {
          const a = (e.target as HTMLElement).closest<HTMLElement>(selector);
          if (a) {
            e.preventDefault();
            follow(a, e.ctrlKey || e.metaKey);
          }
        }
      }}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        if (t.closest(".page-preview")) return;
        if (t.dataset.foot || t.dataset.back) {
          const source = t.closest(".embed-body,.reading");
          source
            ?.querySelector(
              t.dataset.foot
                ? '[data-footnote="' + t.dataset.foot + '"]'
                : '[data-foot="' + t.dataset.back + '"]',
            )
            ?.scrollIntoView({ block: "center" });
          return;
        }
        if (t.dataset.copy) {
          const code =
            t.parentElement?.querySelector("code")?.textContent || "";
          navigator.clipboard.writeText(code).then(
            () => {
              t.textContent = "Copied";
              setTimeout(() => (t.textContent = "Copy"), 1250);
            },
            () => {
              t.textContent = "Copy failed";
            },
          );
          return;
        }
        if (mode !== "Read") return;
        if (t instanceof HTMLInputElement && t.dataset.task) {
          const i = Number(t.dataset.task);
          if (/^[ xX]$/.test(s[i]) && s[i - 1] === "[" && s[i + 1] === "]")
            save(s.slice(0, i) + (t.checked ? "x" : " ") + s.slice(i + 1));
          return;
        }
        const a = t.closest<HTMLElement>(selector);
        if (a) {
          e.preventDefault();
          follow(a, e.ctrlKey || e.metaKey);
        }
      }}
    >
      {touch && mode !== "Read" && (
        <TouchToolbar {...touch} v={v} dismiss={dismissTouch} />
      )}
      {hover.peek && (
        <PagePreview
          target={hover.peek}
          v={v}
          onOpen={(note, tab) => {
            hover.close();
            go(note, false, tab);
          }}
          onClose={hover.close}
          onLeave={hover.leave}
          onStay={hover.keep}
        />
      )}
      {mode === "Read" ? (
        <>
          {properties(s, save)}
          <div
            ref={reading}
            className="reading"
            dangerouslySetInnerHTML={{ __html: display }}
          />
        </>
      ) : (
        <>
          {propertiesMode === "visible" && fields}
          <div ref={el} data-keybindings={keybindings} />
        </>
      )}
    </div>
  );
}
