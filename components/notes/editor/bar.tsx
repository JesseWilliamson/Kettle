"use client";

// On a phone: a bar above the keyboard, for blocks or for the selected words.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowUp, Ellipsis, IndentDecrease, IndentIncrease, KeyboardOff, Link2, Plus, Sigma, Undo2 } from "lucide-react";
import { toggleMark } from "prosemirror-commands";
import { indent, lineBeside, move, outdent } from "@/lib/editor/commands";
import { schema } from "@/lib/editor/schema";
import type { NoteEditor } from "./engine";
import { ColourMenu, markButtons, useUI } from "./overlays";

const { marks } = schema;
const key = "grid h-11 min-w-0 flex-1 place-items-center rounded-lg text-foreground active:bg-accent aria-pressed:bg-brand-soft aria-pressed:text-brand-ink [&_svg]:size-[19px]";
export function PhoneBar({ editor }: { editor: NoteEditor }) {
  const focused = useUI(editor, (s) => s.focused);
  const words = useUI(editor, (s) => s.words);
  const styles = useUI(editor, (s) => s.styles);
  const busy = useUI(editor, (s) => s.formula !== null || !!s.link?.editing || !!s.picker || !!s.insert || !!s.drawing);
  const menu = useUI(editor, (s) => !!s.menu);
  const bar = useRef<HTMLDivElement>(null);
  const shown = (focused || menu) && !busy;
  const place = () => {
    const view = window.visualViewport;
    if (bar.current && view) bar.current.style.transform = `translateY(${Math.round(view.offsetTop + view.height - bar.current.offsetHeight)}px)`;
  };
  useLayoutEffect(place);
  useEffect(() => {
    const view = window.visualViewport;
    view?.addEventListener("resize", place);
    view?.addEventListener("scroll", place);
    return () => {
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
    };
  }, []);
  if (!shown) return null;
  const button = (name: string, icon: ReactNode, run: () => void, pressed?: boolean) => (
    // Pressing one keeps the keyboard open.
    <button key={name} type="button" className={key} aria-label={name} aria-pressed={pressed} onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      {icon}
    </button>
  );
  const add = () => {
    const { $from } = editor.view.state.selection;
    if (!($from.parent.type === schema.nodes.paragraph && !$from.parent.content.size)) editor.run(lineBeside(true));
    editor.view.focus();
    editor.change((tr) => tr.insertText("/"));
  };
  return createPortal(
    <div ref={bar} className="ne-bar fixed inset-x-0 top-0 z-50 flex border-t border-input bg-popover px-1 py-0.5 print:hidden" role="toolbar" aria-label={words ? "Style" : "Blocks"}>
      {words ? (
        <>
          {markButtons.map(({ name, type, icon }) => button(name, icon, () => editor.run(toggleMark(marks[type])), styles.has(marks[type])))}
          {button("Link", <Link2 />, () => editor.editLink(), styles.has(marks.link))}
          {button("Formula", <Sigma />, () => editor.formula())}
          <ColourMenu editor={editor} className={key} />
        </>
      ) : (
        <>
          {button("Add a block", <Plus />, add)}
          {button("Further out", <IndentDecrease />, () => editor.run(outdent))}
          {button("Further in", <IndentIncrease />, () => editor.run(indent))}
          {button("Move up", <ArrowUp />, () => editor.run(move(false)))}
          {button("Move down", <ArrowDown />, () => editor.run(move(true)))}
          {button("Undo", <Undo2 />, () => editor.undo())}
          {button("Block options", <Ellipsis />, () => void editor.openMenu())}
          {button("Hide keyboard", <KeyboardOff />, () => editor.view.dom.blur())}
        </>
      )}
    </div>,
    document.body,
  );
}
