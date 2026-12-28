// Whether the pad is open, what is in it (the whiteboard or the plot) and how
// wide it is. Beside the chat it is open until the person closes it, and all of
// this is remembered for the account. A new chat begins without it, and it stays
// away there until somebody opens it. Where there is no room for both it covers
// the chat instead, and starts closed.
import { useSyncExternalStore } from "react";
import { preferences } from "@/lib/account";

const OPEN = "draw:open";
const WIDTH = "draw:width";
const TOOL = "draw:tool";
/** The narrowest chat worth reading and the narrowest pad worth drawing on. */
export const CHAT_MIN = 480;
export const PAD_MIN = 360;

export type Tool = "draw" | "plot";
export type Panel = { open: boolean; tool: Tool; side: boolean; width: number; most: number };

/** The pad's width beside a chat area this wide: as asked, or a little less than half. */
export function widthIn(room: number, asked?: number) {
  const most = Math.max(PAD_MIN, room - CHAT_MIN);
  return Math.round(Math.min(most, Math.max(PAD_MIN, asked ?? Math.min(room * 0.46, 880))));
}

let room = 0;
let covering = false;
/** In a chat that began without the pad, until it is opened. */
let away = false;
/** While its edge is being dragged. */
let dragged: number | undefined;
let from: Element | null = null;
const listeners = new Set<() => void>();
const asked = () => Number(preferences.getItem(WIDTH)) || undefined;
function now(): Panel {
  const side = room >= CHAT_MIN + PAD_MIN;
  return {
    side,
    open: side ? !away && preferences.getItem(OPEN) !== "off" : covering,
    tool: preferences.getItem(TOOL) === "plot" ? "plot" : "draw",
    width: widthIn(room, dragged ?? asked()),
    most: Math.max(PAD_MIN, room - CHAT_MIN),
  };
}
// Until the page has been measured.
let panel: Panel = { open: false, tool: "draw", side: false, width: PAD_MIN, most: PAD_MIN };
function changed() {
  const next = now();
  if ((Object.keys(next) as (keyof Panel)[]).every((k) => next[k] === panel[k])) return;
  panel = next;
  listeners.forEach((l) => l());
}

export const panelNow = () => panel;
export const usePanel = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => panel,
  );
/** The width the chat and the pad share. */
export function setRoom(width: number) {
  room = width;
  if (now().side) covering = false;
  changed();
}
let byHand = false;
let closed = false;
/** Whether the person has closed it since this was last asked to start over. */
export const closedByHand = () => closed;
export const forgetClosing = () => void (closed = false);
/** Whether the pad was opened, or swapped, by somebody just now, rather than being there from before. */
export function openedByHand() {
  const was = byHand;
  byHand = false;
  return was;
}
/** Opens the pad with this tool in it, or swaps what is in it. By the teacher it isn't `hand`. */
export function openPad(tool: Tool = "draw", hand = true) {
  byHand = hand;
  if (tool !== panel.tool) preferences.setItem(TOOL, tool);
  if (panel.open) return changed();
  away = false;
  if (panel.side) preferences.setItem(OPEN, "on");
  else {
    covering = true;
    from = document.activeElement;
  }
  changed();
}
export function closePad() {
  if (!panel.open) return;
  closed = true;
  const covered = !panel.side;
  if (covered) covering = false;
  else preferences.setItem(OPEN, "off");
  changed();
  if (!covered) return;
  // Once the chat behind it can take the focus again.
  requestAnimationFrame(() => {
    const lost = !document.activeElement || document.activeElement === document.body;
    if (lost && from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
  });
}
/** A new chat begins: the pad waits until somebody opens it. */
export function beginWithoutPad() {
  covering = false;
  away = true;
  changed();
}
/** That chat isn't on the screen any more: in the next one the pad is as it was left. */
export function endWithoutPad() {
  away = false;
  changed();
}
/** For the tool's own button: closes the pad if it is this tool that shows. */
export const togglePad = (tool: Tool = "draw") => (panel.open && panel.tool === tool ? closePad() : openPad(tool));

/** Follows the edge while it's dragged; `done` keeps the width. */
export function resizePad(width: number, done = true) {
  dragged = done ? undefined : width;
  if (done) preferences.setItem(WIDTH, String(widthIn(room, width)));
  changed();
}
export function resetWidth() {
  dragged = undefined;
  preferences.removeItem(WIDTH);
  changed();
}
