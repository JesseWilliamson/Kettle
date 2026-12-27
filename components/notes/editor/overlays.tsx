"use client";

// Everything that floats over the text: the menu of "/", the bar above selected
// words, where a formula or a link is written, the menu of a block.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import {
  ArrowRightLeft, Bold, Check, ChevronDown, Code, Copy, CopyPlus, ExternalLink, Highlighter, Italic, Link2, MoveDown, MoveUp, Palette, Pencil, Sigma, Strikethrough, Trash2, Underline, Unlink,
} from "lucide-react";
import { useStore } from "zustand";
import { toggleMark } from "prosemirror-commands";
import { NodeSelection, TextSelection, type Command } from "prosemirror-state";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/toaster";
import { duplicate, move, remove, sameLook, tint, turnInto } from "@/lib/editor/commands";
import { COLORS, safeHref, schema, type Color } from "@/lib/editor/schema";
import { blocksOf, nodesOf } from "@/lib/editor/selection";
import { writeBlocks } from "@/lib/editor/text";
import { mod } from "@/lib/keys";
import { useNotes } from "@/lib/notes";
import { getApp } from "@/lib/store";
import type { NoteEditor } from "./engine";
import { PhoneBar } from "./bar";
import { Float } from "./float";
import { Gutter } from "./gutter";
import { blockItems, looks, type More } from "./items";
import { Choices, narrow, optionId, useChoice } from "./list";
import { setMaths } from "./maths";
import { sayDate } from "./refs";
import { TableTools } from "./table-tools";
import type { Choice, UI } from "./ui";
import { copyText } from "./views";
import { useMedia } from "@/components/graph/use-media";

const { nodes, marks } = schema;
export const useUI = <T,>(editor: NoteEditor, pick: (s: UI) => T) => useStore(editor.ui, pick);

export function Overlays({ editor, more }: { editor: NoteEditor; more: More }) {
  const phone = useMedia("(hover: none)");
  return (
    <>
      <Suggestions editor={editor} more={more} />
      {!phone && <FormatBar editor={editor} />}
      {!phone && <Gutter editor={editor} />}
      {phone && <PhoneBar editor={editor} />}
      <TableTools editor={editor} />
      <FormulaField editor={editor} />
      <LinkCard editor={editor} />
      <BlockMenu editor={editor} />
      <Picker editor={editor} />
    </>
  );
}

// "/", "@", "[[", ":" and "#" -------------------------------------------------------
const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayFrom = (days: number) => isoDay(new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate() + days));
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
/** A day from words: "tomorrow", "friday", "24 dec", "2027-01-03". */
export function dayOf(query: string): string | null {
  const q = query.trim().toLowerCase();
  if (sayDate(q)) return q;
  if (q.length < 3) return null;
  const nth = DAYS.findIndex((d) => d.startsWith(q.replace(/^next /, "")));
  if (nth >= 0) return dayFrom(((nth - new Date().getDay() + 7) % 7 || 7));
  if (!/\d/.test(q) || !/[a-z/.]/.test(q)) return null;
  const at = new Date(/\d{4}/.test(q) ? q : q + " " + new Date().getFullYear());
  return isNaN(+at) ? null : isoDay(at);
}
function useSuggestions(editor: NoteEditor, more: More): { choices: Choice[]; label: string; wide?: boolean } {
  const asking = useUI(editor, (s) => s.asking);
  const notes = useNotes((s) => s.list);
  const items = useMemo(() => blockItems(editor, more), [editor, more]);
  const [emojis, setEmojis] = useState<{ emoji: string; name: string; words: string }[]>();
  const kind = asking?.kind;
  useEffect(() => {
    if (kind === "emoji" && !emojis) void import("./emoji").then((m) => setEmojis(m.emojis()));
  }, [kind]);
  return useMemo(() => {
    if (!asking) return { choices: [], label: "" };
    const { query } = asking;
    if (asking.kind === "slash") return { choices: narrow(items, query), label: "Blocks" };
    if (asking.kind === "emoji")
      return {
        label: "Emoji",
        choices: narrow((emojis ?? []).map(({ emoji, name, words }) => ({ id: emoji, label: name, words, icon: emoji, run: () => editor.putInline(schema.text(emoji), false) })), query).slice(0, 40),
      };
    if (asking.kind === "tag") {
      const known = [...new Set((notes ?? []).flatMap((n) => n.tags ?? []))].sort();
      const q = query.toLowerCase();
      const found = known.filter((t) => t.toLowerCase().includes(q) && t.toLowerCase() !== q).slice(0, 8);
      return { label: "Tags", choices: found.map((tag) => ({ id: tag, label: "#" + tag, run: () => editor.putInline(schema.text("#" + tag)) })) };
    }
    const q = query.trim().toLowerCase();
    const ref = (target: string, words = "") => () => editor.putInline(nodes.ref.create({ target, words }));
    const days: Choice[] = [["Today", 0], ["Tomorrow", 1], ["Yesterday", -1]].map(([label, n]) => ({ id: "d" + n, group: "Date", label: label as string, icon: "📅", run: ref(dayFrom(n as number)) }));
    const said = dayOf(q);
    const dates = q ? [...days.filter((d) => d.label.toLowerCase().startsWith(q)), ...(said && !days.some((d) => d.label.toLowerCase().startsWith(q)) ? [{ id: "day", group: "Date", label: sayDate(said)!, icon: "📅", run: ref(said) }] : [])] : days;
    const all = notes ?? [];
    const matching = all.filter((n) => n.id !== editor.id && (!q || n.name.toLowerCase().includes(q) || n.also?.some((a) => a.toLowerCase().includes(q))));
    const pages = matching
      .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)))
      .slice(0, q ? 8 : 6)
      .map((n): Choice => {
        const twice = all.some((o) => o.id !== n.id && o.name.toLowerCase() === n.name.toLowerCase());
        // Its name, as in Obsidian, unless that isn't clear or can't be written there.
        const odd = twice || /[[\]|#^\n]/.test(n.name) || n.name === "Untitled";
        return { id: n.id, group: "Notes", label: n.name, icon: n.icon ?? <Link2 />, run: ref(odd ? n.id : n.name, odd ? n.name.replace(/[[\]|]/g, " ") : "") };
      });
    const bracket = editor.view.state.doc.textBetween(asking.from, Math.min(asking.from + 1, asking.to)) === "[";
    const known = !q || q.length < 3 ? [] : (getApp().graph?.nodes ?? []).filter((n) => n.name.toLowerCase().includes(q)).slice(0, 4);
    const graph = known.map((n): Choice => ({ id: n.id, group: "Your graph", label: n.name, icon: <span className="size-2 rounded-full bg-brand" />, run: ref(n.id) }));
    return { label: "Links", wide: true, choices: bracket ? [...pages, ...graph, ...dates] : [...dates, ...pages, ...graph] };
  }, [asking, items, notes, emojis]);
}
function Suggestions({ editor, more }: { editor: NoteEditor; more: More }) {
  const asking = useUI(editor, (s) => s.asking);
  const focused = useUI(editor, (s) => s.focused);
  const { choices, label, wide } = useSuggestions(editor, more);
  const id = useId();
  const { current, setAt, key } = useChoice(choices, asking ? asking.kind + asking.query : "");
  const shown = !!asking && focused && choices.length > 0;
  useLayoutEffect(() => {
    if (!shown) return;
    editor.menuKey = (e) => !e.ctrlKey && !e.metaKey && !e.altKey && key(e);
    const { dom } = editor.view;
    dom.setAttribute("aria-controls", id);
    dom.setAttribute("aria-activedescendant", optionId(id, current));
    return () => {
      editor.menuKey = null;
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-activedescendant");
    };
  });
  if (!shown) return null;
  return (
    <Float key={asking.from} at={() => editor.rect(asking.from)}>
      <Choices id={id} label={label} choices={choices} current={current} onHover={setAt} wide={wide} />
    </Float>
  );
}

/** A list with a field to search it, for languages, emoji and the like. */
function Picker({ editor }: { editor: NoteEditor }) {
  const picker = useUI(editor, (s) => s.picker);
  if (!picker) return null;
  return <PickerBox key={picker.label} {...picker} onLeave={() => (editor.ui.setState({ picker: null }), editor.view.focus())} />;
}
/** `stays`: choosing doesn't close it. */
export function PickerBox({ at, label, choices, chosen, stays, onLeave }: NonNullable<UI["picker"]> & { onLeave: () => void; stays?: boolean }) {
  const [query, setQuery] = useState("");
  const id = useId();
  const found = useMemo(() => narrow(choices, query).slice(0, 80).map((c) => ({ ...c, run: () => (stays || onLeave(), c.run()) })), [choices, query]);
  const { current, setAt, key } = useChoice(found, query);
  const search = choices.length > 10;
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  return (
    <Float at={at} onLeave={onLeave} role="dialog" aria-label={label}>
      <input
        ref={field}
        className={cn("h-10 w-full border-b bg-transparent px-3.5 text-[13.5px] outline-none placeholder:text-faint max-sm:text-base", !search && "sr-only")}
        placeholder="Search"
        aria-label={"Search " + label.toLowerCase()}
        role="combobox"
        aria-expanded="true"
        aria-controls={id}
        aria-activedescendant={optionId(id, current)}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || !key(e)) return;
          e.preventDefault();
        }}
      />
      {found.length ? <Choices id={id} label={label} choices={found} current={current} onHover={setAt} chosen={chosen} /> : <p className="w-[264px] px-3.5 py-3 text-[13.5px] text-faint">Nothing found</p>}
    </Float>
  );
}

// The bar above selected words ----------------------------------------------------------
export const markButtons: { name: string; keys: string; type: keyof typeof marks; icon: ReactNode }[] = [
  { name: "Bold", keys: "B", type: "strong", icon: <Bold /> },
  { name: "Italic", keys: "I", type: "em", icon: <Italic /> },
  { name: "Underline", keys: "U", type: "underline", icon: <Underline /> },
  { name: "Strikethrough", keys: "Shift+X", type: "strike", icon: <Strikethrough /> },
  { name: "Code", keys: "E", type: "mono", icon: <Code /> },
];
const small = "size-8 rounded-md [&_svg:not([class*='size-'])]:size-4 aria-pressed:bg-brand-soft aria-pressed:text-brand-ink";
function FormatBar({ editor }: { editor: NoteEditor }) {
  const words = useUI(editor, (s) => s.words);
  const pressing = useUI(editor, (s) => s.pressing);
  const focused = useUI(editor, (s) => s.focused);
  const link = useUI(editor, (s) => s.link);
  const styles = useUI(editor, (s) => s.styles);
  const [menu, setMenu] = useState(false);
  const [hidden, setHidden] = useState(-1);
  if (!words || pressing || link || !(focused || menu) || hidden === words.from) return null;
  const run = (command: Command) => editor.run(command);
  return (
    <Float side="above" at={() => editor.rect(words.from, words.to)} role="toolbar" aria-label="Style" gap={8} onMouseDown={(e) => e.preventDefault()} onKeyDown={(e) => e.key === "Escape" && (setHidden(words.from), editor.view.focus())}>
      <div className="flex items-center gap-0.5 p-1">
        <TurnMenu editor={editor} onOpen={setMenu} />
        <span className="mx-0.5 h-5 w-px bg-border" />
        {markButtons.map(({ name, keys, type, icon }) => (
          <Button key={type} variant="ghost" className={cn(small, "p-0")} aria-label={name} title={`${name} (${mod}+${keys})`} aria-pressed={styles.has(marks[type])} onClick={() => run(toggleMark(marks[type]))}>
            {icon}
          </Button>
        ))}
        <Button variant="ghost" className={cn(small, "p-0")} aria-label="Link" title={`Link (${mod}+K)`} aria-pressed={styles.has(marks.link)} onClick={() => editor.editLink()}>
          <Link2 />
        </Button>
        <Button variant="ghost" className={cn(small, "p-0")} aria-label="Formula" title={`Formula (${mod}+Shift+E)`} onClick={() => editor.formula()}>
          <Sigma />
        </Button>
        <ColourMenu editor={editor} onOpen={setMenu} />
      </div>
    </Float>
  );
}
function TurnMenu({ editor, onOpen }: { editor: NoteEditor; onOpen: (open: boolean) => void }) {
  const look = useUI(editor, (s) => s.look);
  const now = looks.find((l) => sameLook(look, l.look));
  if (!now) return null;
  return (
    <DropdownMenu modal={false} onOpenChange={onOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-8 gap-1 rounded-md px-2 text-[13px] text-foreground" aria-label={"Turn into: " + now.label}>
          {now.label} <ChevronDown className="size-3.5 text-faint" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[210px]" onCloseAutoFocus={(e) => (e.preventDefault(), editor.view.focus())}>
        {looks.map(({ id, label, look, icon }) => (
          <DropdownMenuItem key={id} onSelect={() => editor.run(turnInto(look))}>
            {icon} {label} {id === now.id && <Check className="ml-auto" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
const NAMES: Record<Color, string> = { gray: "Grey", brown: "Brown", orange: "Orange", yellow: "Yellow", green: "Green", blue: "Blue", purple: "Purple", pink: "Pink", red: "Red" };
export function ColourItems({ editor }: { editor: NoteEditor }) {
  const row = (behind: boolean) => (
    <div className="px-1.5 pb-1.5">
      <p className="px-1 pt-1 pb-1.5 text-[11.5px] font-medium text-faint">{behind ? "Background" : "Words"}</p>
      <div className="grid grid-cols-5 gap-1 pointer-coarse:gap-0">
        {[null, ...COLORS].map((color) => (
          <DropdownMenuItem key={color ?? "none"} className="grid size-8 place-items-center rounded-md p-0 pointer-coarse:size-11" aria-label={(color ? NAMES[color] : behind ? "No" : "Usual") + (behind ? " background" : " colour")} onSelect={() => editor.run(tint(color, behind))}>
            <span className={cn("ne-swatch", color)} data-behind={behind || undefined}>A</span>
          </DropdownMenuItem>
        ))}
      </div>
    </div>
  );
  return (
    <>
      {row(false)}
      {row(true)}
    </>
  );
}
export function ColourMenu({ editor, onOpen, className }: { editor: NoteEditor; onOpen?: (open: boolean) => void; className?: string }) {
  return (
    <DropdownMenu modal={false} onOpenChange={onOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={className ?? cn(small, "p-0")} aria-label="Colour" title="Colour">
          <Highlighter />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-0" onCloseAutoFocus={(e) => (e.preventDefault(), editor.view.focus())}>
        <ColourItems editor={editor} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Formulas ------------------------------------------------------------------------------
function FormulaField({ editor }: { editor: NoteEditor }) {
  const pos = useUI(editor, (s) => s.formula);
  useUI(editor, (s) => (pos === null ? 0 : s.version));
  const node = pos === null ? null : editor.view.state.doc.nodeAt(pos);
  const right = !!node && (node.type === nodes.formula || node.type === nodes.math);
  useEffect(() => {
    if (pos !== null && !right) editor.ui.setState({ formula: null });
  });
  return right ? <FormulaBox key={pos} editor={editor} pos={pos!} /> : null;
}
function FormulaBox({ editor, pos }: { editor: NoteEditor; pos: number }) {
  const node = editor.view.state.doc.nodeAt(pos)!;
  const block = node.type === nodes.math;
  const [tex, setTex] = useState<string>(node.attrs.tex);
  const field = useRef<HTMLTextAreaElement>(null);
  const error = tex.trim() ? setMaths(tex, block || node.attrs.big).error : undefined;
  useEffect(() => {
    const dom = field.current!;
    dom.focus({ preventScroll: true });
    dom.setSelectionRange(tex.length, tex.length);
    (editor.view.nodeDOM(pos) as HTMLElement | null)?.classList.add("ne-writing");
    return () => (editor.view.isDestroyed ? undefined : (editor.view.nodeDOM(pos) as HTMLElement | null)?.classList.remove("ne-writing"));
  }, []);
  const write = (next: string) => {
    setTex(next);
    editor.change((tr) => tr.setNodeAttribute(pos, "tex", next).setSelection(NodeSelection.create(tr.doc, pos)));
  };
  /** Back to the text: behind the formula, or before it. */
  const done = (before = false, line = false) => {
    if (editor.ui.getState().formula !== pos) return;
    editor.ui.setState({ formula: null });
    const { state } = editor.view;
    const now = state.doc.nodeAt(pos);
    if (!now) return editor.view.focus();
    const tr = state.tr;
    if (!now.attrs.tex.trim()) {
      if (block) tr.replaceWith(pos, pos + 1, nodes.paragraph.create()).setSelection(TextSelection.create(tr.doc, pos + 1));
      else tr.delete(pos, pos + 1).setSelection(TextSelection.create(tr.doc, pos));
    } else if (!block) tr.setSelection(TextSelection.create(tr.doc, before ? pos : pos + 1));
    else {
      const next = tr.doc.resolve(pos + 1).nodeAfter;
      if (!next || line) tr.insert(pos + 1, nodes.paragraph.create());
      tr.setSelection(TextSelection.near(tr.doc.resolve(pos + 1)));
    }
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
  };
  return (
    <Float at={() => editor.rect(pos)} align={block ? "center" : "start"} onLeave={() => done()} role="dialog" aria-label="Formula">
      <div className={cn("flex items-end gap-1.5 p-1.5", block ? "w-[min(560px,calc(100vw-18px))]" : "w-[min(360px,calc(100vw-18px))]")}>
        <textarea
          ref={field}
          className="field-sizing-content max-h-[40dvh] min-h-8 min-w-0 flex-1 resize-none bg-transparent px-2 py-1.5 font-mono text-[13px] leading-[1.55] outline-none placeholder:text-faint max-sm:text-base"
          rows={block ? 2 : 1}
          aria-label="LaTeX"
          aria-invalid={!!error}
          placeholder={block ? "\\int_0^1 x^2 \\, dx" : "e = mc^2"}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          value={tex}
          onChange={(e) => write(block ? e.target.value : e.target.value.replace(/\n/g, " "))}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const { selectionStart: a, selectionEnd: b } = e.currentTarget;
            const out = (before = false, line = false) => (e.preventDefault(), e.stopPropagation(), done(before, line));
            if (e.key === "Escape" || (e.key === "Enter" && (!block || e.ctrlKey || e.metaKey))) out(false, block && e.key === "Enter");
            else if ((e.key === "ArrowRight" || (block && e.key === "ArrowDown")) && a === b && b === tex.length) out();
            else if (e.key === "ArrowLeft" && !a && !b && !block) out(true);
            else if (e.key === "Backspace" && !tex) out();
          }}
        />
        <Button size="sm" className="flex-none pointer-coarse:h-10" onClick={() => done()}>
          Done
        </Button>
      </div>
      {error && (
        <p className="border-t px-3.5 py-2 text-[12.5px] break-words text-danger" role="status">
          {error}
        </p>
      )}
    </Float>
  );
}

// Links ------------------------------------------------------------------------------------
function LinkCard({ editor }: { editor: NoteEditor }) {
  const link = useUI(editor, (s) => s.link);
  // Resting on a link shows where it leads.
  useEffect(() => {
    const { dom } = editor.view;
    let timer = 0;
    const over = (e: PointerEvent) => {
      const a = (e.target as HTMLElement).closest?.<HTMLElement>("a[href]:not(.ne-ref, .ne-contents a, .ne-embed a)");
      window.clearTimeout(timer);
      const { link, words, pressing } = editor.ui.getState();
      if (link?.editing || e.pointerType !== "mouse" || words || pressing) return;
      if (a)
        timer = window.setTimeout(() => {
          if (!a.isConnected) return;
          const at = editor.view.posAtDOM(a, 0);
          const $at = editor.view.state.doc.resolve(at);
          const node = $at.nodeAfter;
          const mark = node && marks.link.isInSet(node.marks);
          if (mark) editor.ui.setState({ link: { from: at, to: at + node.nodeSize, href: mark.attrs.href, text: node.textContent, editing: false } });
        }, 350);
      else if (link) timer = window.setTimeout(() => editor.ui.getState().link?.editing || editor.ui.setState({ link: null }), 250);
    };
    const out = () => window.clearTimeout(timer);
    dom.addEventListener("pointerover", over);
    dom.addEventListener("pointerleave", out);
    return () => {
      dom.removeEventListener("pointerover", over);
      dom.removeEventListener("pointerleave", out);
      window.clearTimeout(timer);
    };
  }, [editor]);
  if (!link) return null;
  const close = () => editor.ui.setState({ link: null });
  if (link.editing) return <LinkField key={link.from} editor={editor} link={link} close={close} />;
  return (
    <Float at={() => editor.rect(link.from, link.to)} onLeave={close} onPointerLeave={(e) => e.pointerType === "mouse" && close()} role="group" aria-label="Link">
      <div className="flex max-w-[min(380px,calc(100vw-18px))] items-center gap-0.5 py-1 pr-1 pl-3 text-[13px]">
        <span className="min-w-0 truncate text-muted-foreground" title={link.href}>{link.href.replace(/^https?:\/\/(www\.)?|^mailto:|\/$/g, "")}</span>
        <Button variant="ghost" className={cn(small, "ml-1.5 p-0 pointer-coarse:size-11")} aria-label="Open link" title="Open" asChild>
          <a href={safeHref(link.href) || undefined} target="_blank" rel="noopener noreferrer">
            <ExternalLink />
          </a>
        </Button>
        <Button variant="ghost" className={cn(small, "p-0 pointer-coarse:size-11")} aria-label="Copy link" title="Copy" onClick={async () => { if (await copyText(link.href)) toast("Link copied."); close(); }}>
          <Copy />
        </Button>
        <Button variant="ghost" className={cn(small, "p-0 pointer-coarse:size-11")} aria-label="Edit link" title="Edit" onClick={() => editor.ui.setState({ link: { ...link, editing: true } })}>
          <Pencil />
        </Button>
      </div>
    </Float>
  );
}
function LinkField({ editor, link, close }: { editor: NoteEditor; link: NonNullable<UI["link"]>; close: () => void }) {
  const [href, setHref] = useState(link.href);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus({ preventScroll: true }), []);
  const full = (href: string) => safeHref(/^[a-z][a-z\d+.-]*:/i.test(href.trim()) ? href : /^[^\s@/]+@[^\s@/]+\.\w+$/.test(href.trim()) ? "mailto:" + href.trim() : "https://" + href.trim());
  const good = /[.:@]/.test(href.trim()) && !!full(href);
  const set = (to: string) => {
    editor.change((tr) => {
      tr.removeMark(link.from, link.to, marks.link);
      if (to) tr.addMark(link.from, link.to, marks.link.create({ href: to }));
      return tr.setSelection(TextSelection.create(tr.doc, link.to)).removeStoredMark(marks.link);
    });
    close();
    editor.view.focus();
  };
  return (
    <Float at={() => editor.rect(link.from, link.to)} onLeave={() => (close(), editor.view.focus())} role="dialog" aria-label="Link">
      <form className="flex w-[min(340px,calc(100vw-18px))] items-center gap-1 p-1.5" onSubmit={(e) => (e.preventDefault(), good ? set(full(href)) : !href.trim() && set(""))}>
        <input ref={field} className="h-8 min-w-0 flex-1 bg-transparent px-2 text-[13.5px] outline-none placeholder:text-faint max-sm:text-base" placeholder="Paste a link" aria-label="Address" inputMode="url" value={href} onChange={(e) => setHref(e.target.value)} />
        {link.href && (
          <Button type="button" variant="ghost" className={cn(small, "p-0 pointer-coarse:size-11")} aria-label="Remove link" title="Remove link" onClick={() => set("")}>
            <Unlink />
          </Button>
        )}
        <Button size="sm" type="submit" className="pointer-coarse:h-10" disabled={!good}>
          Save
        </Button>
      </form>
    </Float>
  );
}

// A block's menu ------------------------------------------------------------------------------
function BlockMenu({ editor }: { editor: NoteEditor }) {
  const menu = useUI(editor, (s) => s.menu);
  const look = useUI(editor, (s) => s.look);
  if (!menu) return null;
  const rect = menu.at();
  if (!rect) return null;
  const copy = async () => {
    const range = blocksOf(editor.view.state.selection);
    if (range && (await copyText(writeBlocks(nodesOf(range))))) toast("Copied as Markdown.");
  };
  return (
    <DropdownMenu modal={false} open onOpenChange={(open) => open || editor.ui.setState({ menu: null })}>
      <DropdownMenuTrigger asChild>
        <span className="pointer-events-none fixed" style={{ left: rect.left, top: rect.top, width: Math.min(rect.width, 24), height: Math.min(rect.height, 28) }} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side={menu.from === "handle" ? "left" : "bottom"} align="start" collisionPadding={8} className="w-[224px]" onCloseAutoFocus={(e) => (e.preventDefault(), editor.ui.getState().formula ?? editor.view.focus())}>
        {look && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <ArrowRightLeft /> Turn into
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-[210px]" collisionPadding={8}>
              {looks.map((l) => (
                <DropdownMenuItem key={l.id} onSelect={() => editor.run(turnInto(l.look))}>
                  {l.icon} {l.label} {sameLook(look, l.look) && <Check className="ml-auto" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        {look && look.to !== "code" && look.to !== "math" && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Palette /> Colour
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-auto min-w-0" collisionPadding={8}>
              <ColourItems editor={editor} />
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuItem onSelect={() => editor.run(duplicate)}>
          <CopyPlus /> Duplicate <DropdownMenuShortcut>{mod}+D</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void copy()}>
          <Copy /> Copy
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.run(move(false))}>
          <MoveUp /> Move up <DropdownMenuShortcut>{mod}+⇧+↑</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => editor.run(move(true))}>
          <MoveDown /> Move down <DropdownMenuShortcut>{mod}+⇧+↓</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => editor.run(remove)}>
          <Trash2 /> Delete <DropdownMenuShortcut>Del</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
