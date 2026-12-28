// The drawing lab in the browser (cloud/LAB.md): the drawings there are, the
// style being tried on them, and how each of them looks in it.
import { usePathname } from "next/navigation";
import { useMemo } from "react";
import { create } from "zustand";
import { preferences } from "./account";
import { call, failure } from "./api";
import { isSame, type Issue, type Layout } from "./figures/issues";
import { lookThrough, type Looked } from "./figures/look";
import { changesIn, styleWith, type Changes, type Group, type Style } from "./figures/style";
import type { DrawingKind, Given, LabContents, LabDraw, LabDrawing, LabDrawn } from "./schema/lab";

// --- where one is ---
export const SHELVES = { chats: "From your chats", sketch: "Sketches", boxes: "Box diagrams", live: "Interactive diagrams" } as const;
export const PAGES = { instructions: "Instructions", tools: "Tools", limits: "Limits" } as const;
export type Shelf = keyof typeof SHELVES;
export type Page = keyof typeof PAGES;
/** "issues" is every drawing with something to look at, "sounds" the speech sounds to listen to. */
export type Place = { at: Shelf | Page | "issues" | "sounds"; id?: string };

export const shelfOf = (d: LabDrawing): Shelf => (d.chat ? "chats" : d.kind);
export const isPage = (at: Place["at"]): at is Page => Object.hasOwn(PAGES, at);
export const labHref = ({ at, id }: Place) => "/lab/" + at + (id ? "/" + encodeURIComponent(id) : "");
export function goTo(place: Place) {
  if (labHref(place) !== location.pathname) history.pushState(null, "", labHref(place));
}
export function usePlace(): Place | undefined {
  const path = usePathname();
  return useMemo(() => {
    const [, , at, id] = path.split("/");
    return at === "issues" || at === "sounds" || Object.hasOwn(SHELVES, at ?? "") || Object.hasOwn(PAGES, at ?? "") ? { at: at as Place["at"], ...(id ? { id: decodeURIComponent(id) } : {}) } : undefined;
  }, [path]);
}

// --- what there is ---
export type Room = Layout | "both";
export type Drawn = Exclude<LabDrawn, { type: "live" }> | (Extract<LabDrawn, { type: "live" }> & Looked);
type Lab = {
  drawings?: LabDrawing[];
  failed?: string;
  /** What the app has, and what is tried on the drawings here. */
  kept: Style;
  style: Style;
  /** Sources changed here. They are stored nowhere. */
  edits: Record<string, string>;
  drawn: Record<string, Drawn>;
  /** The ones on the page, which are laid out before the others. */
  first: string[];
  /** Why the last call for drawings failed. */
  stuck?: string;
  room: Room;
  outlines: boolean;
  /** The issue being looked at, with the drawing it is in. */
  look?: { id: string; layout: Layout; issue: Issue; /** Its drawing is set to where it shows. */ posed?: boolean };
  given?: Given;
};
const start = () => create<Lab>(() => ({ kept: styleWith({}), style: styleWith({}), edits: {}, drawn: {}, first: [], room: "wide", outlines: true }));
// It outlives a change to the code, and keeping a style is one: that writes style.json.
const held = globalThis as { learnbetterLab?: ReturnType<typeof start> };
export const useLab = (held.learnbetterLab ??= start());
const { getState: now, setState: set } = useLab;

const STYLE = "learnbetter:lab-style";
const saved = () => {
  try {
    return JSON.parse(preferences.getItem(STYLE) || "null") as Changes | null;
  } catch {
    return null;
  }
};
export async function loadLab() {
  try {
    const { drawings, kept } = await call<LabContents>("/v2/lab/contents");
    set({ drawings, failed: undefined, kept: styleWith(kept), style: styleWith(saved() ?? kept) });
    void redraw();
  } catch (e) {
    set({ failed: failure(e) });
  }
}
export async function loadGiven() {
  if (now().given) return;
  try {
    set({ given: await call<Given>("/v2/lab/given") });
  } catch (e) {
    set({ failed: failure(e) });
  }
}

// --- drawing them ---
export const sourceOf = (d: LabDrawing) => now().edits[d.id] ?? d.source;
/** What a drawing is laid out from. When this changes it has to be laid out again. */
const basis = (d: LabDrawing) => JSON.stringify(now().style[d.kind]) + sourceOf(d);
const laid = new Map<string, string>();
let busy = false;
export function showing(first: string[]) {
  set({ first });
  void redraw();
}
/** Lays out what has changed until nothing has. A slider that is still moving is followed as fast as that goes. */
export async function redraw() {
  if (busy) return;
  busy = true;
  try {
    for (;;) {
      const { drawings = [], first } = now();
      const old = drawings.filter((d) => laid.get(d.id) !== basis(d));
      if (!old.length) break;
      const seen = old.filter((d) => first.includes(d.id));
      const batch = (seen.length ? seen : old).slice(0, 12);
      const from = batch.map((d) => [d.id, basis(d)] as const);
      const ask: LabDraw = { style: changesIn(now().style), drawings: batch.map((d) => ({ id: d.id, kind: d.kind, source: sourceOf(d) })) };
      const { live } = now().style;
      const answer = await call<{ drawn: Record<string, LabDrawn> }>("/v2/lab/draw", ask, 60_000);
      const drawn: Record<string, Drawn> = {};
      for (const [id, d] of Object.entries(answer.drawn)) drawn[id] = d.type === "live" ? { ...d, ...(await lookThrough(d.diagram, d.title, live)) } : d;
      for (const [id, was] of from) laid.set(id, was);
      set((s) => ({ drawn: { ...s.drawn, ...drawn }, stuck: undefined }));
    }
  } catch (e) {
    set({ stuck: failure(e) });
  } finally {
    busy = false;
  }
}

// --- trying things out ---
/** Only while something is being tried: without it the page has the app's own style, also when that changes. */
function remember() {
  const [tried, kept] = [now().style, now().kept].map((style) => JSON.stringify(changesIn(style)));
  if (tried === kept) preferences.removeItem(STYLE);
  else preferences.setItem(STYLE, tried);
}
function restyle(style: Style) {
  set({ style });
  remember();
  void redraw();
}
export function change(group: Group, name: string, value: unknown) {
  const { style } = now();
  restyle({ ...style, [group]: { ...style[group], [name]: value } });
}
export const undoAll = () => restyle(now().kept);
/** The app draws like this from now on. */
export async function keepStyle() {
  const { kept } = await call<{ kept: Changes }>("/v2/lab/keep", { style: changesIn(now().style) });
  set({ kept: styleWith(kept) });
  remember();
}
export function edit(d: LabDrawing, source: string) {
  const { [d.id]: _, ...others } = now().edits;
  set({ edits: source === d.source ? others : { ...others, [d.id]: source }, look: undefined });
  void redraw();
}
export async function saveNote(id: string, note: string) {
  await call("/v2/lab/note", { id, text: note });
  set((s) => ({ drawings: s.drawings?.map((d) => (d.id === id ? { ...d, note: note.trim() || undefined } : d)) }));
}

/** An issue with where it is seen: on a computer, on a phone, or both. */
export type Found = { issue: Issue; layouts: Layout[] };
export function foundIn(drawn: Drawn | undefined): Found[] {
  if (!drawn || drawn.type === "wrong") return [];
  const all: Found[] = [];
  for (const layout of ["wide", "narrow"] as const)
    for (const issue of drawn.issues[layout]) {
      const same = all.find((f) => isSame(f.issue, issue));
      if (same) same.layouts.push(layout);
      else all.push({ issue, layouts: [layout] });
    }
  return all;
}
/** Something was found in it, or somebody wrote something about it. */
export const needsLook = (d: LabDrawing, drawn: Drawn | undefined) => !!d.note || drawn?.type === "wrong" || foundIn(drawn).length > 0;
/** The groups of options that a kind of drawing is made with. */
export const groupsFor = (kinds: DrawingKind[]): Group[] => [...(kinds.some((k) => k !== "live") ? (["hand"] as const) : []), ...(["sketch", "boxes", "live"] as const).filter((k) => kinds.includes(k))];

// The code was changed under a page that is open: what it draws may look different now.
if (now().drawings) void redraw();
