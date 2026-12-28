// Whose turn it is on the pad. The teacher opens it, swaps what is in it and
// moves the view, but never while the person is drawing, typing or looking
// around there: then it leaves a mark at the edge that leads to the place.
import { useSyncExternalStore } from "react";
import { getRoute } from "@/lib/route";
import { chatPad } from "./pads";
import { closedByHand, forgetClosing, openPad, panelNow, type Tool } from "./panel";

/** So long after the last touch somebody is still at it. */
const BUSY_MS = 2500;
let last = -Infinity;
let down = false;
const lifted = () => {
  last = performance.now();
  down = false;
  for (const kind of ["pointerup", "pointercancel"]) window.removeEventListener(kind, lifted, true);
};
/** Something was done on the pad; `pressed`: a pen, finger or mouse went down, and stays so until it is lifted anywhere. */
export function touched(pressed = false) {
  last = performance.now();
  if (!pressed || down) return;
  down = true;
  for (const kind of ["pointerup", "pointercancel"]) window.addEventListener(kind, lifted, true);
}
export const handsOn = () => down || performance.now() - last < BUSY_MS;
/** For how long, in milliseconds. Less than nothing while the pen is down. */
export const handsOff = () => (down ? -1 : performance.now() - last);
/** The calculator is what they have their hands on, not the whiteboard. */
export const atCalculator = () => panelNow().open && panelNow().tool === "plot";

export type Offer = {
  key: string;
  /** Where the place is from what is in sight, or what it is on. */
  to: "left" | "right" | "up" | "down" | Tool;
  go: () => void;
};
let offer: Offer | undefined;
const listeners = new Set<() => void>();
export function setOffer(next?: Offer) {
  if (offer === next) return;
  offer = next;
  listeners.forEach((l) => l());
}
export const useOffer = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => offer,
  );
/** A message is being sent: what was offered for the last reply is over. */
export function newTurn() {
  forgetClosing();
  setOffer();
}

/**
 * Shows a tool beside the chat for the teacher, and says whether it is on the
 * screen. It takes no focus. Whoever closed the pad since they sent their
 * message wants it closed, and on a phone the card in the reply leads there.
 */
export function bringUp(key: string, tool: Tool): boolean {
  const { side, open, tool: now } = panelNow();
  const route = getRoute();
  if (route.view !== "chat" || chatPad(route.chatId) !== key) return false;
  if (open && now === tool) return true;
  if (!side || (!open && closedByHand())) return false;
  if (open && handsOn()) {
    setOffer({ key, to: tool, go: () => openPad(tool, false) });
    return false;
  }
  openPad(tool, false);
  return true;
}
