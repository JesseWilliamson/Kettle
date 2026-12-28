// A note's editor: ProseMirror with the parts of lib/editor. The text in
// lib/notes.ts stays the truth; a moment after a change it is written out anew,
// where every block that wasn't touched keeps its characters (lib/editor/text.ts).
import { baseKeymap, chainCommands, exitCode, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { undoInputRule } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { Node } from "prosemirror-model";
import { EditorState, NodeSelection, Plugin, Selection, TextSelection, type Command, type Transaction } from "prosemirror-state";
import { goToNextCell, isInTable, selectedRect, tableEditing, addRowAfter, CellSelection } from "prosemirror-tables";
import { EditorView } from "prosemirror-view";
import { blocksFrom, pasteBlocks, rich, textOf } from "@/lib/editor/clipboard";
import * as commands from "@/lib/editor/commands";
import { fold, folds, isOpen, reveal, type Kept } from "@/lib/editor/folds";
import { splitFront } from "@/lib/editor/front";
import { chosen, claimRange, disputed, hints, markClaims, tags, type Marked } from "@/lib/editor/marks";
import { languageOf, rules } from "@/lib/editor/rules";
import { safeHref, schema } from "@/lib/editor/schema";
import { areBlocks, BlockSelection, blocksOf, cursorAt, isCursor, nodesOf } from "@/lib/editor/selection";
import { askingOf, closeAsking, suggest } from "@/lib/editor/suggest";
import { open, write, type Source } from "@/lib/editor/text";
import { preferences } from "@/lib/account";
import { edit, holdPen } from "@/lib/notes";
import { colours } from "./colours";
import { follow } from "./refs";
import { glideTo, makePortals, makeUI } from "./ui";
import { listContents, nodeViews, type Setting } from "./views";

const { nodes, marks } = schema;
export type Hooks = {
  toTitle: () => void;
  onTag: (tag: string) => void;
  embed: Setting["embed"];
  /** Pictures that were pasted or dropped. */
  onFiles?: (files: File[], pos: number | null) => boolean;
  /** An address pasted alone on a line. */
  onAddress?: (url: string, from: number, to: number) => void;
};
const touch = () => matchMedia("(hover: none)").matches;
const says = (node: Node, parent: Node, only: boolean) =>
  node.type === nodes.heading
    ? "Heading " + node.attrs.level
    : node.type !== nodes.paragraph
      ? ""
      : parent.type === nodes.item && parent.firstChild === node
        ? parent.attrs.list === "todo" ? "To-do" : "List"
        : parent.type === nodes.toggle && parent.firstChild === node
          ? "Toggle"
          : only || !parent.type.spec.tableRole
            ? touch() ? "Write something" : "Write, or press / for more"
            : "";

const foldsKey = (id: string) => "learnbetter:note-folds:" + id;
function readFolds(id: string): Kept {
  try {
    return JSON.parse(preferences.getItem(foldsKey(id)) || "{}");
  } catch {
    return {};
  }
}
function keepFolds(id: string, kept: Kept) {
  try {
    if (Object.keys(kept).length) preferences.setItem(foldsKey(id), JSON.stringify(kept));
    else preferences.removeItem(foldsKey(id));
  } catch {}
}

export class NoteEditor {
  readonly ui = makeUI();
  readonly portals = makePortals();
  readonly view: EditorView;
  /** Keys while a menu asks for something: true when it took the key. */
  menuKey: ((e: KeyboardEvent) => boolean) | null = null;
  private source: Source;
  /** What was last read or written. */
  private text: string;
  private timer = 0;
  private slow = 0;
  private release: () => void;
  private claims: Marked[] = [];
  private fence: number | null = null;

  constructor(mount: HTMLElement, readonly id: string, text: string, private hooks: Hooks) {
    this.source = open(text);
    this.text = text;
    const setting: Setting = { ui: this.ui, portals: this.portals, noteId: id, still: false, editable: () => this.view.editable, embed: hooks.embed };
    this.view = new EditorView(mount, {
      state: this.start(),
      nodeViews: nodeViews(setting),
      dispatchTransaction: (tr) => this.dispatch(tr),
      attributes: ({ doc }) => ({ class: "ne", role: "textbox", "aria-multiline": "true", "aria-label": "Note text", spellcheck: "true", autocapitalize: "sentences", ...(doc.childCount > 250 ? { "data-long": "" } : {}) }),
      // Room for the bar of a phone, and some air.
      scrollMargin: { top: 40, bottom: 90, left: 0, right: 0 },
      scrollThreshold: { top: 20, bottom: 70, left: 0, right: 0 },
      clipboardSerializer: rich,
      clipboardTextSerializer: (slice) => textOf(slice, this.source),
      handleTextInput: () => {
        const { selection } = this.view.state;
        // A letter doesn't wipe out whole blocks, nor a formula.
        return areBlocks(selection) || (selection instanceof NodeSelection && (this.after(selection), false));
      },
      handleKeyDown: (_, e) => this.key(e),
      handleClickOn: (_view, _pos, node, pos, e, direct) => this.click(node, pos, e, direct),
      handleClick: (_view, _pos, e) => this.clickText(e),
      handleDOMEvents: {
        focus: () => (this.ui.setState({ focused: true }), false),
        blur: () => (this.ui.setState({ focused: false }), false),
        beforeinput: (_, e) => this.overwrite(e as InputEvent),
        compositionstart: () => {
          const { selection, tr } = this.view.state;
          if (selection instanceof TextSelection && !selection.$from.sameParent(selection.$to)) this.view.dispatch(tr.deleteSelection());
          return false;
        },
        // What a menu asked for waits until an input method is done.
        compositionend: () => (setTimeout(() => this.view.isDestroyed || this.look(), 60), false),
        mousedown: () => {
          this.ui.setState({ pressing: true });
          window.addEventListener("mouseup", () => setTimeout(() => this.view.isDestroyed || (this.ui.setState({ pressing: false }), this.look())), { once: true });
          return false;
        },
      },
    });
    this.view.dom.addEventListener("ne-heading", (e) => this.toHeading((e as CustomEvent<number>).detail));
    this.release = holdPen(id, () => this.flush());
    listContents(this.view);
  }
  private start() {
    return EditorState.create({ doc: this.source.doc, plugins: this.plugins() });
  }
  private plugins() {
    const { toTitle } = this.hooks;
    const isMac = /Mac|iP/.test(navigator.platform);
    const toggle = (type: keyof typeof schema.marks) => toggleMark(marks[type]);
    const look = (to: commands.Look): Command => commands.toggleLook(to);
    const shortcuts: Record<string, Command> = {
      "Mod-b": toggle("strong"),
      "Mod-i": toggle("em"),
      "Mod-u": toggle("underline"),
      "Mod-e": toggle("mono"),
      "Mod-Shift-x": toggle("strike"),
      "Mod-Shift-h": toggle("highlight"),
      "Mod-Shift-e": () => (this.formula(), true),
      "Mod-k": () => this.linkWords(),
      "Mod-z": chainCommands(undoInputRule, undo),
      "Mod-Shift-z": redo,
      ...(isMac ? {} : { "Mod-y": redo }),
      "Mod-a": commands.selectAll,
      "Mod-d": commands.duplicate,
      "Mod-Shift-ArrowUp": commands.move(false),
      "Mod-Shift-ArrowDown": commands.move(true),
      "Mod-/": () => this.openMenu(),
      "Mod-Enter": chainCommands(exitCode, commands.tick, () => this.flip()),
      Escape: () => this.escape(),
      "Mod-End": (state) => !state.doc.lastChild!.isTextblock && !state.doc.lastChild!.textContent && (this.focusEnd(), true),
      ArrowUp: chainCommands(commands.stepBlocks(false, false), (_, __, view) => this.up(view!)),
      ArrowDown: chainCommands(commands.stepBlocks(true, false), (state, dispatch, view) => this.down(state, dispatch, view!)),
      "Shift-ArrowUp": commands.stepBlocks(false, true),
      "Shift-ArrowDown": commands.stepBlocks(true, true),
      Enter: chainCommands((state, dispatch) => this.enterCell(state, dispatch), (state, dispatch) => this.enterAtom(state, dispatch), (state, dispatch) => this.nameLanguage(state, dispatch), commands.enter(isOpen)),
      "Shift-Enter": chainCommands(commands.lineBreak, commands.enter(isOpen)),
      Backspace: chainCommands(undoInputRule, commands.backspace(isOpen, toTitle)),
      Delete: commands.deleteForward,
      Tab: chainCommands((state, dispatch) => this.tab(state, dispatch, 1), (state, dispatch) => this.inCode(state, dispatch, false), commands.indent, (state) => !areBlocks(state.selection)),
      "Shift-Tab": chainCommands((state, dispatch) => this.tab(state, dispatch, -1), (state, dispatch) => this.inCode(state, dispatch, true), commands.outdent, (state) => !areBlocks(state.selection)),
    };
    const levels: commands.Look[] = [{ to: "text" }, { to: "heading", level: 1 }, { to: "heading", level: 2 }, { to: "heading", level: 3 }, { to: "todo" }, { to: "bullet" }, { to: "number" }, { to: "toggle" }, { to: "code" }];
    levels.forEach((to, i) => {
      shortcuts["Mod-Alt-" + i] = look(to);
      shortcuts["Mod-Shift-" + i] = look(to);
    });
    return [
      rules(),
      suggest(),
      keymap(shortcuts),
      keymap(baseKeymap),
      history({ newGroupDelay: 400 }),
      tableEditing({ allowTableNodeSelection: true }),
      new Plugin({ props: { handlePaste: (_, e) => this.paste(e), handleDrop: (_, e) => this.drop(e) } }),
      folds(readFolds(this.id), (kept) => keepFolds(this.id, kept)),
      hints(says),
      tags(),
      colours(),
      chosen(),
      disputed(),
      new Plugin({ view: () => ({ update: (view, before) => (listContents(view, before.doc), this.look()) }) }),
    ];
  }

  // Text ------------------------------------------------------------------------
  private dispatch(tr: Transaction) {
    if (this.view.isDestroyed) return;
    if (tr.docChanged) this.fence = tr.getMeta("fence") ?? (this.fence === null ? null : tr.mapping.map(this.fence));
    const edit = tr.getMeta("edit") as number | undefined;
    this.view.updateState(this.view.state.apply(tr));
    if (edit !== undefined) this.ui.setState({ formula: edit });
    if (tr.docChanged && !tr.getMeta("sync")) this.timer ||= window.setTimeout(() => this.flush(), Math.max(60, this.slow * 12));
  }
  /** Writes the text out now. */
  flush() {
    if (!this.timer) return;
    window.clearTimeout(this.timer);
    this.timer = 0;
    const start = performance.now();
    const text = write(this.view.state.doc, this.source);
    this.slow = performance.now() - start;
    if (text === this.text) return;
    this.text = text;
    edit(this.id, { text });
  }
  /** Shows the text as it is now, when it isn't what was written here. */
  sync(text: string) {
    if (text === this.text) return;
    const { front, body } = splitFront(text);
    const same = body === splitFront(this.text).body;
    this.text = text;
    if (same) {
      // Only its properties are others.
      const was = this.source;
      this.source = { ...was, front, text: front + splitFront(was.text).body };
      return;
    }
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.source = open(text);
    const { anchor } = this.view.state.selection;
    const state = this.start();
    const at = Math.min(anchor, state.doc.content.size);
    this.view.updateState(state.apply(state.tr.setSelection(Selection.near(state.doc.resolve(at)))));
    if (this.claims.length) this.setClaims(this.claims);
  }
  destroy() {
    this.flush();
    this.release();
    this.view.destroy();
  }

  // For the menus ----------------------------------------------------------------
  run(...all: Command[]) {
    for (const command of all) command(this.view.state, this.view.dispatch, this.view);
    this.view.focus();
  }
  change(make: (tr: Transaction) => Transaction | void) {
    const tr = this.view.state.tr;
    this.view.dispatch(make(tr) ?? tr);
  }
  /** Takes what asked for a menu away, and puts blocks in its place. */
  putIn(all: Node[], more?: (tr: Transaction) => Transaction) {
    const { state } = this.view;
    const asking = askingOf(state);
    const tr = state.tr;
    if (asking) tr.delete(asking.from, asking.to);
    commands.insertBlocks(state, all, tr);
    this.view.dispatch(more ? more(tr) : tr);
    if (!this.ui.getState().formula) this.view.focus();
  }
  /** The same with something in the line. */
  putInline(node: Node, space = true) {
    const { state } = this.view;
    const { from, to } = askingOf(state) ?? state.selection;
    const tr = state.tr.replaceWith(from, to, space ? [node, schema.text(" ")] : node);
    this.view.dispatch(tr.setMeta("quiet", true).scrollIntoView());
    this.view.focus();
  }
  /** Without what asked for the menu. */
  clear() {
    const asking = askingOf(this.view.state);
    if (asking) this.view.dispatch(this.view.state.tr.delete(asking.from, asking.to));
  }
  rect(from: number, to = from): DOMRect | null {
    const { size } = this.view.state.doc.content;
    if (this.view.isDestroyed || from > size || to > size) return null;
    const node = this.view.state.doc.nodeAt(from);
    if (to === from && node?.isAtom && !node.isText) return (this.view.nodeDOM(from) as HTMLElement | null)?.getBoundingClientRect() ?? null;
    const [a, b] = [this.view.coordsAtPos(from), this.view.coordsAtPos(to, -1)];
    const left = b.top > a.bottom - 4 ? this.view.dom.getBoundingClientRect().left : a.left;
    return new DOMRect(left, a.top, Math.max(1, (b.top > a.bottom - 4 ? this.view.dom.getBoundingClientRect().right : b.right) - left), b.bottom - a.top);
  }
  /** A formula in the line, from the selected words or empty, being written. */
  formula() {
    const { state } = this.view;
    const { from, to, $from } = state.selection;
    if (!$from.parent.inlineContent || $from.parent.type.spec.code || !$from.sameParent(state.selection.$to)) return;
    const asking = askingOf(state);
    const at = asking?.from ?? from;
    const tr = state.tr.replaceWith(at, to, nodes.formula.create({ tex: asking ? "" : state.doc.textBetween(from, to) }));
    this.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)).setMeta("edit", at));
  }
  private linkWords() {
    const { state } = this.view;
    const link = commands.linkAt(state);
    const { from, to, empty } = state.selection;
    if (link) this.ui.setState({ link: { ...link, editing: true } });
    else if (!empty && state.selection instanceof TextSelection) this.ui.setState({ link: { from, to, href: "", text: state.doc.textBetween(from, to), editing: true } });
    return true;
  }
  undo() {
    undo(this.view.state, this.view.dispatch);
  }
  editLink() {
    this.linkWords();
  }
  openMenu(at?: () => DOMRect | null) {
    const { state } = this.view;
    commands.selectBlocks(state, this.view.dispatch);
    const range = blocksOf(this.view.state.selection);
    if (range) this.ui.setState({ menu: { at: at ?? (() => (this.view.nodeDOM(range.from) as HTMLElement | null)?.getBoundingClientRect() ?? null), from: at ? "handle" : "key" } });
    return true;
  }
  setClaims(list: Marked[]) {
    this.claims = list;
    this.view.dispatch(markClaims(this.view.state, list));
  }
  claimRect(id: string) {
    const range = claimRange(this.view.state, id);
    return range && this.rect(range.from, range.to);
  }
  showClaim(id: string) {
    const range = claimRange(this.view.state, id);
    if (!range) return;
    this.show(range.from);
    this.ui.setState({ claim: { id, at: () => this.claimRect(id) } });
  }
  /** Puts better wording in the place of a claim. */
  correct(id: string, wording: Node[]) {
    const range = claimRange(this.view.state, id);
    if (!range) return false;
    const $from = this.view.state.doc.resolve(range.from);
    const inside = wording[0]?.inlineContent ? wording[0].content : null;
    if (!inside || !$from.sameParent(this.view.state.doc.resolve(range.to))) return false;
    this.view.dispatch(this.view.state.tr.replaceWith(range.from, range.to, inside).scrollIntoView());
    return true;
  }
  focusStart(newLine: boolean) {
    const { doc, tr } = this.view.state;
    const first = doc.firstChild!;
    if (newLine && !(first.type === nodes.paragraph && !first.content.size)) tr.insert(0, nodes.paragraph.create());
    this.view.dispatch(cursorAt(tr, 0).scrollIntoView());
    this.view.focus();
  }
  /** A line at the end to go on with, for a press below the text. */
  focusEnd() {
    const { doc, tr } = this.view.state;
    const last = doc.lastChild!;
    if (last.type !== nodes.paragraph || last.content.size) tr.insert(doc.content.size, nodes.paragraph.create());
    this.view.dispatch(tr.setSelection(Selection.atEnd(tr.doc)).scrollIntoView());
    this.view.focus();
  }
  show(pos: number) {
    const tr = reveal(this.view.state, pos);
    if (tr) this.view.dispatch(tr);
    const dom = this.view.nodeDOM(pos) ?? this.view.domAtPos(pos).node;
    glideTo(dom instanceof HTMLElement ? dom : dom.parentElement);
  }
  /** The nth heading that says something, or the one with these words. */
  toHeading(which: number | string) {
    let n = 0;
    let found = -1;
    this.view.state.doc.descendants((node, pos) => {
      if (node.type === nodes.heading && node.textContent.trim() && found < 0 && (typeof which === "number" ? n++ === which : node.textContent.trim().toLowerCase() === which.trim().toLowerCase())) found = pos;
      return !node.isTextblock;
    });
    if (found >= 0) this.show(found);
    return found >= 0;
  }

  // Keys -------------------------------------------------------------------------
  private key(e: KeyboardEvent) {
    if (e.isComposing || e.keyCode === 229) return false;
    if (this.menuKey?.(e)) {
      e.preventDefault();
      return true;
    }
    const { selection } = this.view.state;
    // Letters do nothing to selected blocks; the keys that do are below.
    return areBlocks(selection) && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
  }
  /** Words that replace several blocks go in the first of them. The browser
      alone would put them in the last. */
  private overwrite(e: InputEvent) {
    const range = e.inputType === "insertText" && !e.isComposing && e.data ? e.getTargetRanges()[0] : null;
    if (!range || range.collapsed || !this.view.dom.contains(range.startContainer) || !this.view.dom.contains(range.endContainer)) return false;
    const { doc, tr } = this.view.state;
    const [from, to] = [this.view.posAtDOM(range.startContainer, range.startOffset), this.view.posAtDOM(range.endContainer, range.endOffset)];
    const selection = TextSelection.between(doc.resolve(from), doc.resolve(to));
    if (!(selection instanceof TextSelection) || selection.$from.sameParent(selection.$to)) return false;
    e.preventDefault();
    this.view.dispatch(tr.setSelection(selection).insertText(e.data!).scrollIntoView());
    return true;
  }
  private after(selection: NodeSelection) {
    this.view.dispatch(this.view.state.tr.setSelection(TextSelection.create(this.view.state.doc, selection.to)));
  }
  private escape() {
    const { state } = this.view;
    if (askingOf(state)) this.view.dispatch(closeAsking(state));
    else if (state.selection instanceof BlockSelection) this.view.dom.blur();
    else commands.selectBlocks(state, this.view.dispatch);
    return true;
  }
  /** Opens or closes the toggle that the cursor is in. */
  private flip() {
    const { state } = this.view;
    const { $from } = state.selection;
    for (let d = $from.depth; d; d--)
      if ($from.node(d).type === nodes.toggle || $from.node(d).type === nodes.heading) {
        const pos = $from.before(d);
        this.view.dispatch(fold(state.tr, { pos, open: !isOpen(state, pos) }));
        return true;
      }
    return false;
  }
  private up(view: EditorView) {
    const { selection } = view.state;
    if (!isCursor(selection)) return false;
    const { $cursor } = selection;
    const first = Selection.findFrom(view.state.doc.resolve(0), 1, true);
    if (!first || $cursor.start() !== first.$from.start() || view.state.doc.firstChild!.isAtom || !view.endOfTextblock("up")) return false;
    this.hooks.toTitle();
    return true;
  }
  private down(state: EditorState, dispatch: Parameters<Command>[1], view: EditorView) {
    const { $from, empty } = state.selection;
    if (!empty || !$from.parent.type.spec.code || !view.endOfTextblock("down") || $from.indexAfter(-1) < $from.node(-1).childCount) return false;
    return exitCode(state, dispatch);
  }
  private enterCell(state: EditorState, dispatch: Parameters<Command>[1]) {
    if (!isInTable(state) || state.selection instanceof CellSelection) return false;
    const { bottom, map, left, tableStart, table } = selectedRect(state);
    if (bottom >= map.height) addRowAfter(state, dispatch);
    const now = this.view.state;
    const rect = bottom >= map.height ? selectedRect(now) : { map, table, tableStart };
    const cell = rect.map.positionAt(bottom, left, rect.table);
    dispatch?.(now.tr.setSelection(TextSelection.near(now.doc.resolve(rect.tableStart + cell + 1))).scrollIntoView());
    return true;
  }
  /** Opens what is selected, such as a formula. */
  private enterAtom({ selection }: EditorState, _dispatch: unknown) {
    if (!(selection instanceof NodeSelection)) return false;
    if (selection.node.type === nodes.formula || selection.node.type === nodes.math) this.ui.setState({ formula: selection.from });
    else if (selection.node.type === nodes.ref) follow(selection.node.attrs.target);
    else return false;
    return true;
  }
  /** "```js" and Enter: the first line names the language. */
  private nameLanguage(state: EditorState, dispatch: Parameters<Command>[1]) {
    const { $from, empty } = state.selection;
    const { parent } = $from;
    if (this.fence === null || !empty || parent.type !== nodes.code || $from.before() !== this.fence || parent.attrs.lang || parent.childCount > 1) return false;
    const lang = languageOf(parent.textContent);
    this.fence = null;
    if (!lang) return false;
    dispatch?.(state.tr.delete($from.start(), $from.end()).setNodeAttribute($from.before(), "lang", lang));
    return true;
  }
  private tab(state: EditorState, dispatch: Parameters<Command>[1], dir: 1 | -1) {
    if (!isInTable(state)) return false;
    if (goToNextCell(dir)(state, dispatch)) return true;
    if (dir > 0) {
      addRowAfter(state, dispatch);
      goToNextCell(1)(this.view.state, dispatch);
    }
    return true;
  }
  private inCode(state: EditorState, dispatch: Parameters<Command>[1], back: boolean) {
    const { $from, $to, empty } = state.selection;
    if (!$from.parent.type.spec.code || !$from.sameParent($to)) return false;
    if (empty && !back) return dispatch?.(state.tr.insertText("  ")), true;
    const text = $from.parent.textContent;
    const tr = state.tr;
    let line = text.lastIndexOf("\n", $from.parentOffset - 1) + 1;
    while (line >= 0 && line <= $to.parentOffset) {
      const at = tr.mapping.map($from.start() + line);
      const lead = /^ {1,2}|^\t/.exec(text.slice(line))?.[0].length ?? 0;
      if (!back) tr.insertText("  ", at);
      else if (lead) tr.delete(at, at + lead);
      const next = text.indexOf("\n", line);
      if (next < 0) break;
      line = next + 1;
    }
    dispatch?.(tr);
    return true;
  }

  // Pressing, pasting ----------------------------------------------------------------
  private click(node: Node, _pos: number, e: MouseEvent, direct: boolean) {
    if (!direct || node.type !== nodes.ref || e.button) return false;
    if (e.ctrlKey || e.metaKey) {
      const { href } = (e.target as HTMLElement).closest("a") ?? {};
      if (href) window.open(href, "_blank");
      return true;
    }
    e.preventDefault();
    return follow(node.attrs.target);
  }
  private clickText(e: MouseEvent) {
    const target = e.target as HTMLElement;
    const tag = target.closest<HTMLElement>(".ne-tag");
    if (tag && (!this.view.editable || e.ctrlKey || e.metaKey)) return this.hooks.onTag(tag.dataset.tag!), true;
    const claim = target.closest<HTMLElement>(".ne-claim");
    if (claim && !target.closest("a[href]")) {
      const id = claim.dataset.claim!;
      this.ui.setState({ claim: { id, at: () => this.claimRect(id) } });
      return false;
    }
    const link = target.closest<HTMLAnchorElement>("a[href]");
    if (link && this.view.dom.contains(link) && !e.button) {
      e.preventDefault();
      // On a phone a press shows where it leads, with a button to go there.
      if (touch()) {
        const found = commands.linkAt(this.view.state, this.view.posAtDOM(link, 0));
        if (found) this.ui.setState({ link: { ...found, editing: false } });
        return false;
      }
      const to = safeHref(link.getAttribute("href")!);
      if (to) window.open(to, "_blank", "noopener,noreferrer");
      return true;
    }
    return false;
  }
  private paste(e: ClipboardEvent) {
    const { clipboardData } = e;
    const { state } = this.view;
    if (!clipboardData) return false;
    const [html, text] = [clipboardData.getData("text/html"), clipboardData.getData("text/plain")];
    const files = [...clipboardData.files];
    if (files.length && !text.trim() && this.hooks.onFiles?.(files, null)) return true;
    const { selection } = state;
    if (selection.$from.parent.type.spec.code && selection.$from.sameParent(selection.$to)) {
      this.view.dispatch(state.tr.insertText(text.replace(/\r\n?/g, "\n")).setMeta("paste", true).scrollIntoView());
      return true;
    }
    const plain = !!(this.view as unknown as { input?: { shiftKey?: boolean } }).input?.shiftKey;
    const url = !plain && /^https?:\/\/\S+$/i.test(text.trim()) ? safeHref(text) : "";
    if (url) {
      if (!selection.empty && selection instanceof TextSelection && selection.$from.sameParent(selection.$to)) {
        this.view.dispatch(state.tr.addMark(selection.from, selection.to, marks.link.create({ href: url })));
        return true;
      }
      const from = areBlocks(selection) ? null : selection.from;
      const alone = from !== null && selection.$from.parent.type === nodes.paragraph && !selection.$from.parent.content.size;
      this.view.dispatch(state.tr.replaceSelectionWith(schema.text(url, [marks.link.create({ href: url })]), false).setStoredMarks([]).setMeta("paste", true).scrollIntoView());
      if (alone) this.hooks.onAddress?.(url, from, from + url.length);
      return true;
    }
    const all = blocksFrom({ html, text, plain });
    if (!all.length) return !!(html || text);
    this.view.dispatch(pasteBlocks(state, all));
    return true;
  }
  private drop(e: DragEvent) {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return false;
    const at = this.view.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!this.hooks.onFiles?.(files, at?.pos ?? null)) return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  /** Tells the menus how things are. */
  look() {
    const { state } = this.view;
    const { selection } = state;
    const was = this.ui.getState();
    const words = selection instanceof TextSelection && !selection.empty && !selection.$from.parent.type.spec.code && state.doc.textBetween(selection.from, selection.to, " ").trim() ? { from: selection.from, to: selection.to } : null;
    const range = blocksOf(selection);
    const look = range ? commands.lookOf(nodesOf(range)[0]) : null;
    const link = was.link && !was.link.editing && (selection.from < was.link.from || selection.from > was.link.to) ? null : was.link;
    this.ui.setState({ words, look, styles: commands.stylesOf(state), blocks: selection instanceof BlockSelection, asking: this.view.composing ? was.asking : askingOf(state), link, version: was.version + 1 });
  }
}
