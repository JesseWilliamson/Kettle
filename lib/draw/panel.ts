// Whether the pad is open, and how wide. Beside the chat it is open until the
// person closes it, and both are remembered for the account. Where there is no
// room for both it covers the chat instead, and starts closed.
import { useSyncExternalStore } from "react";
import { preferences } from "@/lib/account";

const OPEN = "draw:open";
const WIDTH = "draw:width";
/** The narrowest chat worth reading and the narrowest pad worth drawing on. */
export const CHAT_MIN = 480;
export const PAD_MIN = 360;

export type Panel = { open: boolean; side: boolean; width: number; most: number };

/** The pad's width beside a chat area this wide: as asked, or a little less than half. */
export function widthIn(room: number, asked?: number) {
  const most = Math.max(PAD_MIN, room - CHAT_MIN);
  return Math.round(Math.min(most, Math.max(PAD_MIN, asked ?? Math.min(room * 0.46, 880))));
}

let room = 0;
let covering = false;
/** While its edge is being dragged. */
let dragged: number | undefined;
let from: Element | null = null;
const listeners = new Set<() => void>();
const asked = () => Number(preferences.getItem(WIDTH)) || undefined;
function now(): Panel {
  const side = room >= CHAT_MIN + PAD_MIN;
  return {
    side,
    open: side ? preferences.getItem(OPEN) !== "off" : covering,
    width: widthIn(room, dragged ?? asked()),
    most: Math.max(PAD_MIN, room - CHAT_MIN),
  };
}
// Until the page has been measured.
let panel: Panel = { open: false, side: false, width: PAD_MIN, most: PAD_MIN };
function changed() {
  const next = now();
  if ((Object.keys(next) as (keyof Panel)[]).every((k) => next[k] === panel[k])) return;
  panel = next;
  listeners.forEach((l) => l());
}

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
export function openPad() {
  if (panel.open) return;
  if (panel.side) preferences.setItem(OPEN, "on");
  else {
    covering = true;
    from = document.activeElement;
  }
  changed();
}
export function closePad() {
  if (!panel.open) return;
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
/** The page has no pad any more: one over the chat doesn't come back by itself. */
export function leavePad() {
  covering = false;
  changed();
}
export const togglePad = () => (panel.open ? closePad() : openPad());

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
