// Whether somebody can write at length here. Decided by what the device can do,
// not by its name: a mouse or a trackpad, and room enough, go with a keyboard.
// The person can say otherwise, and it is remembered for this browser.
import { useSyncExternalStore } from "react";
import { preferences } from "@/lib/account";
import type { Place } from "./forms";

const key = "fillament:practice-place";
/** Narrower than this, code and derivations don't fit beside a line number. */
const ROOM = 600;

export const judged = (device: { pointer: boolean; hover: boolean; width: number }): Place =>
  device.pointer && device.hover && device.width >= ROOM ? "keys" : "touch";

const queries = ["(any-pointer: fine)", "(any-hover: hover)", `(min-width: ${ROOM}px)`];
export const detected = (): Place => {
  const [pointer, hover, room] = queries.map((q) => matchMedia(q).matches);
  return judged({ pointer, hover, width: room ? ROOM : 0 });
};
const said = (): Place | undefined => {
  const value = preferences.getItem(key);
  return value === "keys" || value === "touch" ? value : undefined;
};

const listeners = new Set<() => void>();
export const placeNow = (): Place => said() ?? detected();
/** What the person says; the device's own again when that is the same. */
export function setPlace(place: Place) {
  if (place === detected()) preferences.removeItem(key);
  else preferences.setItem(key, place);
  listeners.forEach((l) => l());
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  const media = queries.map((q) => matchMedia(q));
  media.forEach((m) => m.addEventListener("change", listener));
  return () => {
    listeners.delete(listener);
    media.forEach((m) => m.removeEventListener("change", listener));
  };
}
export const usePlace = () => useSyncExternalStore(subscribe, placeNow, () => "keys" as const);
