"use client";

// A note's text to be read, inside another note.
import { useLayoutEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { useStore } from "zustand";
import { EditorState } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { schema } from "@/lib/editor/schema";
import { folds } from "@/lib/editor/folds";
import { tags } from "@/lib/editor/marks";
import { open } from "@/lib/editor/text";
import { colours } from "./colours";
import { follow } from "./refs";
import { makePortals, makeUI } from "./ui";
import { listContents, nodeViews, type Setting } from "./views";

/** Only what is below a heading, when `part` names one. */
function docOf(text: string, part?: string) {
  const { doc } = open(text);
  if (!part) return doc;
  const all = Array.from({ length: doc.childCount }, (_, i) => doc.child(i));
  const from = all.findIndex((n) => n.type === schema.nodes.heading && n.textContent.trim().toLowerCase() === part.trim().toLowerCase());
  if (from < 0) return doc;
  const end = all.findIndex((n, i) => i > from && n.type === schema.nodes.heading && n.attrs.level <= all[from].attrs.level);
  return schema.nodes.doc.create(null, all.slice(from, end < 0 ? undefined : end));
}
export function Still({ id, text, part, depth, embed }: { id: string; text: string; part?: string; depth: number; embed: Setting["embed"] }) {
  const mount = useRef<HTMLDivElement>(null);
  const portals = useMemo(makePortals, []);
  useLayoutEffect(() => {
    const setting: Setting = { ui: makeUI(), portals, noteId: id, still: true, depth, editable: () => false, embed };
    const view = new EditorView(mount.current!, {
      state: EditorState.create({ doc: docOf(text, part), plugins: [folds({}, () => {}), tags(), colours()] }),
      nodeViews: nodeViews(setting),
      editable: () => false,
      attributes: { class: "ne ne-still" },
      handleDOMEvents: {
        click: (_, e) => {
          const link = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href]");
          if (!link) return false;
          e.preventDefault();
          if (link.classList.contains("ne-ref")) follow(link.dataset.target!);
          else if (/^(https?|mailto):/i.test(link.getAttribute("href")!)) window.open(link.href, "_blank", "noopener,noreferrer");
          return true;
        },
      },
    });
    listContents(view);
    return () => view.destroy();
  }, [id, text, part]);
  const all = useStore(portals, (s) => s.all);
  return (
    <>
      <div ref={mount} data-own />
      {all.map(({ key, dom, node, render }) => createPortal(render(node), dom, String(key)))}
    </>
  );
}
