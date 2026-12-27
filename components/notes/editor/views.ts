// How blocks look and what one can press in them. Plain elements, since a long
// note has thousands; what needs React is put in by portal (ui.ts).
import type { Node } from "prosemirror-model";
import type { Decoration, EditorView, NodeView, NodeViewConstructor } from "prosemirror-view";
import type { ReactNode } from "react";
import { fold } from "@/lib/editor/folds";
import { LANGUAGES, languageOf } from "@/lib/editor/rules";
import { setMaths, soon } from "./maths";
import { refs, showRef } from "./refs";
import { glideTo, type Portals, type UIStore } from "./ui";

export type Setting = { ui: UIStore; portals: Portals; noteId: string; still: boolean; /** How many notes it is inside of. */ depth?: number; editable: () => boolean; embed: (node: Node, change: (attrs: object) => void, setting: Setting) => ReactNode };
type Pos = () => number | undefined;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", props: Record<string, string> = {}, ...inside: (globalThis.Node | string)[]) {
  const made = document.createElement(tag);
  if (className) made.className = className;
  for (const [name, value] of Object.entries(props)) made.setAttribute(name, value);
  made.append(...inside);
  return made;
}
const ICONS = {
  chevron: '<path d="m9 18 6-6-6-6"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
};
const icon = (name: keyof typeof ICONS) => {
  const holder = el("span", "ne-icon", { "aria-hidden": "true" });
  holder.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return holder;
};
/** A button in the text that takes neither the cursor nor the selection. */
function button(className: string, label: string, run: (e: MouseEvent) => void, ...inside: (globalThis.Node | string)[]) {
  const made = el("button", className, { type: "button", contenteditable: "false", "aria-label": label }, ...inside);
  made.addEventListener("mousedown", (e) => e.preventDefault());
  made.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    run(e);
  });
  return made;
}
const outside = (contentDOM: HTMLElement) => (m: { target: globalThis.Node; type: string }) => m.type !== "selection" && !contentDOM.contains(m.target);
const change = (view: EditorView, getPos: Pos, attrs: object) => {
  const pos = getPos();
  if (pos === undefined) return;
  const node = view.state.doc.nodeAt(pos)!;
  view.dispatch(view.state.tr.setNodeMarkup(pos, null, { ...node.attrs, ...attrs }));
};

function item(node: Node, view: EditorView, getPos: Pos): NodeView {
  const contentDOM = el("div", "ne-body");
  const dom = el("div", "ne-item");
  let box: HTMLInputElement | undefined;
  const show = ({ attrs: { list, done, n } }: Node) => {
    dom.dataset.list = list;
    dom.toggleAttribute("data-done", list === "todo" && done);
    dom.style.setProperty("--n", String(n ?? 1));
    if (list === "todo" && !box) {
      box = el("input", "", { type: "checkbox", "aria-label": "Done" });
      box.addEventListener("change", () => change(view, getPos, { done: box!.checked }));
      box.addEventListener("mousedown", (e) => e.stopPropagation());
      box.disabled = !view.editable;
      dom.prepend(el("label", "ne-box", { contenteditable: "false" }, box, icon("check")));
    } else if (list !== "todo" && box) {
      box.parentElement!.remove();
      box = undefined;
    }
    if (box) box.checked = done;
  };
  dom.append(contentDOM);
  show(node);
  return {
    dom,
    contentDOM,
    update: (next) => next.type === node.type && (show(next), true),
    ignoreMutation: outside(contentDOM),
    stopEvent: (e) => !!box && box.parentElement!.contains(e.target as HTMLElement),
  };
}

const openIn = (decorations: readonly Decoration[]): boolean | undefined => decorations.find((d) => "open" in d.spec)?.spec.open;
function toggle(node: Node, view: EditorView, getPos: Pos, decorations: readonly Decoration[]): NodeView {
  const contentDOM = el("div", "ne-body");
  let open = false;
  const caret = button("ne-caret", "Open", () => view.dispatch(fold(view.state.tr, { pos: getPos()!, open: !open })), icon("chevron"));
  const fill = button("ne-fill", "Write in this toggle", () => {
    const pos = getPos()!;
    const end = pos + view.state.doc.nodeAt(pos)!.nodeSize - 1;
    const tr = view.state.tr.insert(end, view.state.schema.nodes.paragraph.create());
    view.dispatch(tr.setSelection((view.state.selection.constructor as any).near(tr.doc.resolve(end + 1))));
    view.focus();
  }, "Empty");
  const dom = el("div", "ne-toggle", {}, caret, contentDOM);
  const show = (next: Node, decorations: readonly Decoration[]) => {
    open = openIn(decorations) ?? next.attrs.open;
    dom.toggleAttribute("data-open", open);
    caret.setAttribute("aria-expanded", String(open));
    if (open && next.childCount === 1 && view.editable) dom.append(fill);
    else fill.remove();
  };
  show(node, decorations);
  return { dom, contentDOM, update: (next, decorations) => next.type === node.type && (show(next, decorations), true), ignoreMutation: outside(contentDOM), stopEvent: (e) => caret.contains(e.target as HTMLElement) || fill.contains(e.target as HTMLElement) };
}
function heading(node: Node, view: EditorView, getPos: Pos, decorations: readonly Decoration[]): NodeView {
  const { level } = node.attrs;
  const contentDOM = el("span", "ne-words");
  let open = true;
  const caret = button("ne-fold", "Fold", () => view.dispatch(fold(view.state.tr, { pos: getPos()!, open: !open })), icon("chevron"));
  const dom = el(("h" + level) as "h1", "", {}, contentDOM, caret);
  const show = (decorations: readonly Decoration[]) => {
    open = openIn(decorations) ?? true;
    dom.toggleAttribute("data-folded", !open);
    caret.setAttribute("aria-expanded", String(open));
  };
  show(decorations);
  return { dom, contentDOM, update: (next, decorations) => next.type === node.type && next.attrs.level === level && (show(decorations), true), ignoreMutation: outside(contentDOM), stopEvent: (e) => caret.contains(e.target as HTMLElement) };
}

/** The colours and icons of Obsidian's callouts. */
export const CALLOUTS: Record<string, { icon: string; color: string; label: string }> = {
  note: { icon: "💡", color: "gray", label: "Note" },
  tip: { icon: "✨", color: "green", label: "Tip" },
  info: { icon: "ℹ️", color: "blue", label: "Info" },
  question: { icon: "❓", color: "purple", label: "Question" },
  important: { icon: "📌", color: "purple", label: "Important" },
  warning: { icon: "⚠️", color: "yellow", label: "Warning" },
  danger: { icon: "🚫", color: "red", label: "Danger" },
  success: { icon: "✅", color: "green", label: "Success" },
  example: { icon: "🧪", color: "orange", label: "Example" },
  quote: { icon: "💬", color: "gray", label: "Quote" },
};
const SAME: Record<string, string> = { hint: "tip", abstract: "info", summary: "info", tldr: "info", todo: "info", help: "question", faq: "question", caution: "warning", attention: "warning", error: "danger", bug: "danger", failure: "danger", fail: "danger", missing: "danger", check: "success", done: "success", cite: "quote" };
export const calloutOf = (type: string) => CALLOUTS[SAME[type.toLowerCase()] ?? type.toLowerCase()] ?? CALLOUTS.note;
function callout(node: Node, view: EditorView, getPos: Pos, _: readonly Decoration[], { ui }: Setting): NodeView {
  const contentDOM = el("div", "ne-body");
  const mark = button("ne-kind", "Kind of callout", () => {
    if (!view.editable) return;
    ui.setState({
      picker: {
        at: () => mark.getBoundingClientRect(),
        label: "Kind of callout",
        chosen: view.state.doc.nodeAt(getPos()!)!.attrs.type,
        choices: Object.entries(CALLOUTS).map(([id, { icon, label }]) => ({ id, label, icon, run: () => change(view, getPos, { type: id }) })),
      },
    });
  });
  const dom = el("div", "ne-callout", {}, mark, contentDOM);
  const show = ({ attrs, firstChild }: Node) => {
    const { icon, color, label } = calloutOf(attrs.type);
    mark.textContent = icon;
    mark.setAttribute("aria-label", label);
    dom.dataset.color = color;
    dom.toggleAttribute("data-titled", attrs.titled && !!firstChild!.content.size);
  };
  show(node);
  return { dom, contentDOM, update: (next) => next.type === node.type && (show(next), true), ignoreMutation: outside(contentDOM), stopEvent: (e) => mark.contains(e.target as HTMLElement) };
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
function code(node: Node, view: EditorView, getPos: Pos, _: readonly Decoration[], { ui }: Setting): NodeView {
  let current = node;
  const contentDOM = el("code", "", { spellcheck: "false" });
  const name = el("span");
  const language = button("ne-language", "Language", () => {
    if (!view.editable) return;
    ui.setState({
      picker: {
        at: () => language.getBoundingClientRect(),
        label: "Language",
        chosen: languageOf(current.attrs.lang),
        choices: [{ id: "", label: "Plain text", run: () => change(view, getPos, { lang: "" }) }, ...Object.entries(LANGUAGES).map(([id, label]) => ({ id, label, run: () => change(view, getPos, { lang: id }) }))],
      },
    });
  }, name, icon("down"));
  const copy = button("ne-copy", "Copy code", async () => {
    if (!(await copyText(current.textContent))) return;
    copy.replaceChildren(icon("check"));
    copy.setAttribute("aria-label", "Copied");
    setTimeout(() => (copy.replaceChildren(icon("copy")), copy.setAttribute("aria-label", "Copy code")), 1500);
  }, icon("copy"));
  const dom = el("div", "ne-code", {}, el("div", "ne-code-bar", { contenteditable: "false" }, language, copy), el("pre", "", {}, contentDOM));
  const show = (next: Node) => {
    current = next;
    name.textContent = LANGUAGES[languageOf(next.attrs.lang)] ?? (next.attrs.lang || "Plain text");
  };
  show(node);
  return { dom, contentDOM, update: (next) => next.type === node.type && (show(next), true), ignoreMutation: outside(contentDOM), stopEvent: (e) => dom.firstElementChild!.contains(e.target as HTMLElement) };
}

/** A formula, in the line or as a block. Pressing it opens where it is written. */
function maths(node: Node, view: EditorView, getPos: Pos, _: readonly Decoration[], { ui }: Setting): NodeView {
  const block = node.isBlock;
  const inner = el(block ? "div" : "span", "ne-set");
  const dom = el(block ? "div" : "span", block ? "ne-math" : "ne-formula", {}, inner);
  let current = node;
  let drawn = "";
  const draw = () => {
    const { tex, big } = current.attrs;
    if (drawn === tex && drawn) return;
    drawn = tex;
    if (!tex.trim()) {
      dom.dataset.empty = "";
      dom.removeAttribute("data-wrong");
      return void (inner.textContent = "Formula");
    }
    dom.removeAttribute("data-empty");
    const { html, error } = setMaths(tex, block || big);
    // KaTeX escapes what it is given and is told to trust nothing.
    inner.innerHTML = html || "";
    if (!html) inner.textContent = tex;
    dom.toggleAttribute("data-wrong", !!error);
  };
  inner.textContent = node.attrs.tex;
  soon(dom, draw);
  dom.addEventListener("click", () => {
    if (view.editable && getPos() !== undefined) ui.setState({ formula: getPos()! });
  });
  return { dom, update: (next) => next.type === node.type && ((current = next), draw(), true), ignoreMutation: () => true };
}

function contents(node: Node, view: EditorView): NodeView {
  const dom = el("nav", "ne-contents", { contenteditable: "false", "aria-label": "Contents" });
  dom.addEventListener("click", (e) => {
    const link = (e.target as HTMLElement).closest<HTMLElement>("[data-nth]");
    if (!link) return;
    e.preventDefault();
    view.dom.dispatchEvent(new CustomEvent("ne-heading", { detail: Number(link.dataset.nth) }));
  });
  return { dom, update: (next) => next.type === node.type, ignoreMutation: () => true, stopEvent: (e) => e.type === "click" };
}
/** Fills every list of contents. Called after a change of the document. */
export function listContents(view: EditorView, before?: Node) {
  if (before === view.state.doc) return;
  const all = view.dom.querySelectorAll<HTMLElement>(".ne-contents");
  if (!all.length) return;
  const found: { level: number; text: string }[] = [];
  view.state.doc.descendants((n) => {
    if (n.type.name === "heading" && n.textContent.trim()) found.push({ level: n.attrs.level, text: n.textContent });
    return !n.isTextblock;
  });
  const top = Math.min(6, ...found.map((h) => h.level));
  const key = JSON.stringify(found);
  for (const dom of all) {
    if (dom.dataset.key === key) continue;
    dom.dataset.key = key;
    dom.replaceChildren(...(found.length ? found.map(({ level, text }, i) => el("a", "", { href: "#", "data-nth": String(i), style: `--depth:${level - top}` }, text)) : [el("span", "ne-none", {}, "Headings show here")]));
  }
}
function page(node: Node): NodeView {
  return { dom: el("div", "ne-page", { contenteditable: "false", id: "page-" + node.attrs.n, role: "separator", "aria-label": "Page " + node.attrs.n, ...(node.attrs.picture ? { title: "Written down from its picture" } : {}) }, "Page " + node.attrs.n) };
}
function rule(): NodeView {
  return { dom: el("div", "ne-rule", { contenteditable: "false" }, el("hr")) };
}
function raw(node: Node): NodeView {
  const contentDOM = el("code", "", { spellcheck: "false" });
  return { dom: el("pre", "ne-raw", { "data-form": node.attrs.form }, contentDOM), contentDOM };
}
function footnote(node: Node, view: EditorView): NodeView {
  const contentDOM = el("div", "ne-body");
  const mark = button("ne-label", "Back to the text", () => {
    const { label } = node.attrs;
    const to = view.dom.querySelector<HTMLElement>(`[data-footref="${CSS.escape(label)}"]`);
    glideTo(to);
  }, node.attrs.label);
  return { dom: el("div", "ne-footnote", { "data-footnote": node.attrs.label }, mark, contentDOM), contentDOM, ignoreMutation: outside(contentDOM), stopEvent: (e) => mark.contains(e.target as HTMLElement) };
}
function footref(node: Node, view: EditorView): NodeView {
  const dom = el("sup", "ne-footref", { "data-footref": node.attrs.label, role: "link", tabindex: "-1", "aria-label": "Footnote " + node.attrs.label }, node.attrs.label);
  dom.addEventListener("click", () => glideTo(view.dom.querySelector(`[data-footnote="${CSS.escape(node.attrs.label)}"]`)));
  return { dom, ignoreMutation: () => true };
}
function ref(node: Node): NodeView {
  const dom = el("a", "ne-ref", { contenteditable: "false", draggable: "false" });
  const show = () => showRef(dom, node.attrs.target, node.attrs.words);
  show();
  refs.add(show);
  return {
    dom,
    update: (next) => next.type === node.type && ((node = next), show(), true),
    ignoreMutation: () => true,
    destroy: () => void refs.delete(show),
  };
}
let keys = 0;
/** A block whose inside is React: a picture, something from a chat, another site. */
function portal(node: Node, view: EditorView, getPos: Pos, _: readonly Decoration[], setting: Setting): NodeView {
  const dom = el(node.isInline ? "span" : "div", "ne-embed", { contenteditable: "false" });
  const key = ++keys;
  const render = (node: Node) => setting.embed(node, (attrs) => change(view, getPos, attrs), setting);
  const { portals } = setting;
  portals.setState((s) => ({ all: [...s.all, { key, dom, node, render }] }));
  return {
    dom,
    update: (next) => {
      if (next.type !== node.type) return false;
      portals.setState((s) => ({ all: s.all.map((p) => (p.key === key ? { ...p, node: next } : p)) }));
      return true;
    },
    selectNode: () => dom.classList.add("ProseMirror-selectednode"),
    deselectNode: () => dom.classList.remove("ProseMirror-selectednode"),
    ignoreMutation: () => true,
    // Its own controls and fields work; pressing the picture itself selects it.
    stopEvent: (e) => !!(e.target as HTMLElement).closest?.("button, input, textarea, iframe, a, [data-own]"),
    destroy: () => portals.setState((s) => ({ all: s.all.filter((p) => p.key !== key) })),
  };
}
/** The space between two columns is dragged to share the width out anew. */
function columns(node: Node, view: EditorView, getPos: Pos): NodeView {
  const dom = el("div", "ne-columns");
  const press = (e: MouseEvent) => {
    if (e.target !== dom || e.button || !view.editable) return;
    const all = [...dom.children] as HTMLElement[];
    const right = all.findIndex((c) => c.getBoundingClientRect().left > e.clientX);
    if (right < 1 || all[0].offsetTop !== all[right].offsetTop) return;
    e.preventDefault();
    const sizes = all.map((c) => c.offsetWidth);
    const sum = sizes.reduce((a, b) => a + b, 0);
    const both = sizes[right - 1] + sizes[right];
    let shares: number[] | null = null;
    const move = (to: MouseEvent) => {
      const left = Math.max(sum * 0.12, Math.min(both - sum * 0.12, sizes[right - 1] + to.clientX - e.clientX));
      shares = sizes.map((w, i) => Math.round(((i === right - 1 ? left : i === right ? both - left : w) / sum) * 100));
      all.forEach((c, i) => (c.style.flexGrow = String(shares![i])));
    };
    const end = () => {
      window.removeEventListener("mousemove", move);
      const pos = getPos();
      const now = pos === undefined ? null : view.state.doc.nodeAt(pos);
      if (!shares || now?.type !== node.type || now.childCount !== shares.length) return;
      const { tr } = view.state;
      const equal = shares.every((s) => Math.abs(s - 100 / shares!.length) < 1.5);
      now.forEach((_, offset, i) => void tr.setNodeAttribute(pos! + 1 + offset, "width", equal ? null : shares![i]));
      view.dispatch(tr);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", end, { once: true });
  };
  dom.addEventListener("mousedown", press);
  return { dom, contentDOM: dom, update: (next) => next.type === node.type, stopEvent: (e) => e.type === "mousedown" && e.target === dom };
}
function column(node: Node): NodeView {
  const dom = el("div", "ne-column");
  const size = ({ attrs }: Node) => {
    dom.style.flexGrow = String(attrs.width || "");
    dom.toggleAttribute("data-wide", !!attrs.width);
  };
  size(node);
  return { dom, contentDOM: dom, update: (next) => next.type === node.type && (size(next), true), ignoreMutation: (m) => m.type === "attributes" };
}
function table(node: Node): NodeView {
  const contentDOM = el("tbody");
  const holder = el("div", "ne-table-scroll", {}, el("table", "", {}, contentDOM));
  return { dom: el("div", "ne-table", {}, holder), contentDOM, update: (next) => next.type === node.type, ignoreMutation: outside(contentDOM) };
}

export const nodeViews = (setting: Setting): Record<string, NodeViewConstructor> => {
  const with_ = (make: (node: Node, view: EditorView, getPos: Pos, decorations: readonly Decoration[], setting: Setting) => NodeView): NodeViewConstructor => (node, view, getPos, decorations) => make(node, view, getPos as Pos, decorations, setting);
  return {
    item: with_(item), toggle: with_(toggle), heading: with_(heading), callout: with_(callout), code: with_(code), math: with_(maths), formula: with_(maths), contents: with_(contents), page, rule, raw, footnote: with_(footnote), footref: with_(footref), ref,
    embed: with_(portal), frame: with_(portal), bit: with_(portal), columns: with_(columns), column, table,
  } as Record<string, NodeViewConstructor>;
};
