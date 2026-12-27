"use client";

// The editor of a note, loaded when one is opened (note-view.tsx).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { NoteEditor } from "./engine";
import type { More } from "./items";
import { Overlays } from "./overlays";
import type { Portals } from "./ui";
import { renderEmbed } from "./embeds";
import { addPictures, Inserts, PictureInput } from "./inserts";
import "./editor.css";

export type { NoteEditor };
export default function Editor({ id, text, toTitle, onTag, onReady }: { id: string; text: string; toTitle: () => void; onTag: (tag: string) => void; onReady: (editor: NoteEditor | null) => void }) {
  const mount = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<NoteEditor | null>(null);
  const hooks = useRef({ toTitle, onTag });
  hooks.current = { toTitle, onTag };
  useLayoutEffect(() => {
    const made = new NoteEditor(mount.current!, id, text, {
      toTitle: () => hooks.current.toTitle(),
      onTag: (tag) => hooks.current.onTag(tag),
      embed: renderEmbed,
      onFiles: (files, pos) => (void addPictures(made, files, pos === null ? null : between(made, pos)), true),
      onAddress: (url, from, to) => made.ui.setState({ address: { url, from, to } }),
    });
    setEditor(made);
    onReady(made);
    return () => {
      onReady(null);
      setEditor(null);
      made.destroy();
    };
  }, [id]);
  useEffect(() => editor?.sync(text), [editor, text]);
  const choose = useRef(() => {});
  const more = useMemo<More>(() => ({ picture: () => choose.current(), draw: () => editor?.ui.setState({ drawing: { pos: -1 } }) }), [editor]);
  return (
    <>
      <div ref={mount} className="ne-holder" />
      {editor && (
        <>
          <Overlays editor={editor} more={more} />
          <Inserts editor={editor} />
          <PictureInput editor={editor} open={choose} />
          <Inside portals={editor.portals} />
        </>
      )}
    </>
  );
}
/** The nearest place between blocks. */
function between(editor: NoteEditor, pos: number) {
  const $pos = editor.view.state.doc.resolve(pos);
  if (!$pos.depth) return pos;
  return $pos.parentOffset < $pos.parent.content.size / 2 ? $pos.before(1) : $pos.after(1);
}
/** What is made with React inside the text. */
function Inside({ portals }: { portals: Portals }) {
  return useStore(portals, (s) => s.all).map(({ key, dom, node, render }) => createPortal(render(node), dom, String(key)));
}
