// Where the floating map sits in the chat: its place and size, and the room the
// conversation leaves for it. Kept in the browser, for every chat.
import { create } from "zustand";
import { preferences } from "./account";

export type Size = { w: number; h: number };
/** How far the window is from the edges it is nearest to. */
type Place = { right?: number; left?: number; bottom?: number; top?: number };
type Saved = { closed?: boolean; folded?: boolean; place?: Place; size?: Size };
export type Rect = { x: number; y: number } & Size;

const key = "pathway-window";
function saved(): Saved {
  try {
    return JSON.parse(preferences.getItem(key) || "{}") ?? {};
  } catch {
    return {};
  }
}
export const useMapWindow = create<Saved>(saved);
export function setMapWindow(change: Saved) {
  useMapWindow.setState(change);
  try {
    preferences.setItem(key, JSON.stringify(useMapWindow.getState()));
  } catch {}
}

export const BAR = 34;
export const smallest: Size = { w: 240, h: 190 };
const FOLDED = 200;
/** Between the window and what is beside it. */
const GAP = 12;
/** The conversation's own column, and the least it may be left with. */
const COLUMN = 760;
const LEAST_COLUMN = 480;
/** Around the map inside the window, and below it for the zoom buttons. */
export const PAD = 14;
export const ZOOM_ROOM = 40;
/** The map's text can't be read below this scale, so it isn't fitted smaller. */
export const READABLE = 0.62;

const clamp = (n: number, least: number, most: number) => Math.max(least, Math.min(most, n));

/** Whether there is room for a window beside a conversation at all. */
export const fits = (area: Size) => area.w >= 900 && area.h >= 320;

export type Layout = {
  /** For the window's style. Its height follows its content unless the person chose one. */
  style: { left?: number; right?: number; top?: number; bottom?: number; width: number; height?: number; maxHeight: number };
  /** The height the whole map needs. */
  map: number;
  /** What the conversation leaves free, so that the window covers none of it. */
  room: { left: number; right: number };
};
export function layout({ folded, place = {}, size }: Saved, area: Size, drawing?: Size, details?: boolean): Layout {
  // By itself the window is as large as its map, in the space beside the
  // conversation; where that is narrow, the conversation gives some up.
  const beside = (area.w - COLUMN) / 2 - 16 - GAP;
  const most = Math.max(290, Math.min(520, area.w - 636), Math.min(560, beside));
  const tallest = area.h - 50;
  const inner = { w: most - 2 - PAD * 2, h: tallest - BAR - ZOOM_ROOM - PAD * 2 };
  const scale = drawing ? Math.max(READABLE, Math.min(1, inner.w / drawing.w, inner.h / drawing.h)) : 1;
  const map = drawing ? Math.ceil(drawing.h * scale) + PAD * 2 + ZOOM_ROOM : 260;
  const fitted = drawing ? clamp(Math.ceil(drawing.w * scale) + 2 + PAD * 2, 290, most) : most;
  const width = folded ? FOLDED : Math.min(size?.w ?? fitted, area.w - 8);

  const across = place.left === undefined ? "right" : "left";
  const down = place.top === undefined ? "bottom" : "top";
  const x = clamp(place[across] ?? 16, 0, area.w - width);
  const y = clamp(place[down] ?? 34, 0, area.h - (folded ? BAR + 2 : smallest.h));
  const maxHeight = area.h - y - (down === "bottom" ? 8 : 0);
  const height = folded || !size ? undefined : Math.min(details ? Math.max(size.h, 515) : size.h, maxHeight);

  const need = x + width + GAP;
  const room = clamp(2 * need + COLUMN - area.w, 0, need);
  return {
    style: { [across]: x, [down]: y, width, height, maxHeight },
    map,
    room: { left: 0, right: 0, [across]: area.w - room - 40 < LEAST_COLUMN ? 0 : room },
  };
}

/** Keeps a window that is being moved inside its area. */
export const inside = (r: Rect, area: Size): Rect => ({
  ...r,
  x: clamp(r.x, 0, Math.max(0, area.w - r.w)),
  y: clamp(r.y, 0, Math.max(0, area.h - r.h)),
});
/** The same for one whose edges are being moved. `by` says which: -1 is left or top. */
export function resized(r: Rect, by: { x: -1 | 0 | 1; y: -1 | 0 | 1 }, dx: number, dy: number, area: Size): Rect {
  const next = { ...r };
  if (by.x > 0) next.w = clamp(r.w + dx, smallest.w, area.w - r.x);
  if (by.y > 0) next.h = clamp(r.h + dy, smallest.h, area.h - r.y);
  if (by.x < 0) {
    next.x = clamp(r.x + dx, 0, r.x + r.w - smallest.w);
    next.w = r.x + r.w - next.x;
  }
  if (by.y < 0) {
    next.y = clamp(r.y + dy, 0, Math.max(0, r.y + r.h - smallest.h));
    next.h = r.y + r.h - next.y;
  }
  return next;
}
/** Measured from the nearest edges, so it stays beside them when the browser changes size. */
export const placeOf = (r: Rect, area: Size): Place => {
  const right = area.w - r.x - r.w;
  const bottom = area.h - r.y - r.h;
  return { ...(right <= r.x ? { right } : { left: r.x }), ...(bottom <= r.y ? { bottom } : { top: r.y }) };
};
