// What the editor asks its menus and panels to show. The editor itself is
// ProseMirror and knows nothing of React; it writes here, and overlays.tsx reads.
import type { ReactNode } from "react";
import { createStore } from "zustand/vanilla";
import type { MarkType, Node } from "prosemirror-model";
import type { Asking } from "@/lib/editor/suggest";
import type { Look } from "@/lib/editor/commands";

/** Something to choose in a menu. */
export type Choice = { id: string; label: string; icon?: ReactNode; hint?: string; group?: string; words?: string; run: () => void };
/** Where a floating thing is held, asked again whenever the page moves. */
export type Anchor = () => DOMRect | null;
export type UI = {
  focused: boolean;
  /** Words are selected: their styles and what the block is. */
  words: { from: number; to: number } | null;
  styles: Set<MarkType>;
  look: Look | null;
  /** Blocks are selected. */
  blocks: boolean;
  /** While a mouse button is down, nothing pops up. */
  pressing: boolean;
  asking: Asking | null;
  /** A formula being written, by its place. */
  formula: number | null;
  link: { from: number; to: number; href: string; text: string; editing: boolean } | null;
  /** The menu of a block. */
  menu: { at: Anchor; from: "handle" | "key" } | null;
  picker: { at: Anchor; label: string; choices: Choice[]; chosen?: string } | null;
  /** A disputed claim that was pressed, by its id. */
  claim: { id: string; at: Anchor } | null;
  /** Something from Learnbetter or elsewhere is being looked for. */
  insert: "chat" | "graph" | "note" | "database" | "link" | null;
  /** The whiteboard is open: with a drawing of the note, or empty. */
  drawing: { id?: string; pos: number } | null;
  /** An address was pasted alone on a line, and could be more than a link. */
  address: { url: string; from: number; to: number } | null;
  /** Counts changes, for what looks at the document. */
  version: number;
};
export const makeUI = () =>
  createStore<UI>()(() => ({ focused: false, words: null, styles: new Set(), look: null, blocks: false, pressing: false, asking: null, formula: null, link: null, menu: null, picker: null, claim: null, insert: null, drawing: null, address: null, version: 0 }));
export type UIStore = ReturnType<typeof makeUI>;

/** React inside the document: elements that the editor made, and what goes in them. */
export type Portal = { key: number; dom: HTMLElement; node: Node; render: (node: Node) => ReactNode };
export const makePortals = () => createStore<{ all: Portal[] }>()(() => ({ all: [] }));
export type Portals = ReturnType<typeof makePortals>;
/** Scrolls something to the middle, at once for people who don't want motion. */
export const glideTo = (to: Element | null | undefined) =>
  to?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
