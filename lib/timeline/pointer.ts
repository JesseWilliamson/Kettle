// Where the pointer is on the whiteboard or the calculator while somebody talks:
// "this side here" often is only pointed at. Noted in a voice conversation only,
// and only where it stays for a moment.
import { drawings } from "@/lib/draw/pads";
import { plots } from "@/lib/plot/drafts";
import { note } from "./log";

const LOOK_MS = 100;
/** Shorter is passing over something. */
const STAY_MS = 350;
/** Within so many pixels it is the same place: the sides of a triangle are one thing on the board. */
const NEAR = { board: 60, plot: 16 };

type Spot = { ids: string[]; place?: [number, number] };
let talking: (() => string) | undefined;
let stay: (Spot & { key: string; on: "board" | "plot"; x: number; y: number; at: number }) | undefined;
let looked = 0;
let later: ReturnType<typeof setTimeout> | undefined;

/** A conversation is on, in the chat with this pad. */
export function listenIn(key?: () => string) {
  clearTimeout(later);
  talking = key;
  stay = undefined;
}
export const talkingIn = () => talking?.();

/** The pointer rests no longer where it was, or a message is being sent. */
export function pointedAway(now = Date.now()) {
  clearTimeout(later);
  if (stay && now - stay.at >= STAY_MS) note(stay.key, { at: stay.at, to: now, on: stay.on, do: "point", ids: stay.ids, ...(stay.place ? { place: stay.place } : {}) });
  stay = undefined;
}
/** What is there on the calculator: a place in its own units. */
function onPlot(x: number, y: number): Spot | undefined {
  const plot = plots.live()?.pad?.store.getState().plot;
  const area = document.querySelector("canvas[data-graph]")?.getBoundingClientRect();
  if (!plot || plot.space || !area?.width) return;
  const [right, up] = [(x - area.left) / area.width, (area.bottom - y) / area.height];
  if (right < 0 || right > 1 || up < 0 || up > 1) return;
  const { view, settings } = plot;
  const value = (axis: "x" | "y", part: number) => {
    const v = view[axis][0] + part * (view[axis][1] - view[axis][0]);
    return settings.axis?.[axis]?.log ? 10 ** v : v;
  };
  const place: [number, number] = [value("x", right), value("y", up)];
  return place.every(Number.isFinite) ? { ids: [], place } : undefined;
}
type Moved = Pick<PointerEvent, "clientX" | "clientY" | "pointerType" | "buttons" | "target">;
export function pointed({ clientX, clientY, pointerType, buttons, target }: Moved, on: "board" | "plot") {
  const e = { clientX, clientY, pointerType, buttons, target };
  if (!talking || e.pointerType === "touch") return;
  const now = Date.now();
  // Drawing is noted as what is drawn.
  if (e.buttons) return pointedAway(now);
  clearTimeout(later);
  // Where it comes to rest is the last that is heard of it.
  if (now - looked < LOOK_MS) return void (later = setTimeout(() => pointed(e, on), LOOK_MS));
  looked = now;
  const key = talking();
  const { clientX: x, clientY: y } = e;
  // Over the controls it points at nothing.
  const spot = !(e.target instanceof HTMLCanvasElement) ? undefined : on === "plot" ? onPlot(x, y) : drawings.live()?.at(x, y);
  if (stay && spot && stay.key === key && stay.on === on && stay.ids.join() === spot.ids.join() && Math.hypot(x - stay.x, y - stay.y) < NEAR[on]) return void (stay.place = spot.place);
  pointedAway(now);
  if (spot) stay = { ...spot, key, on, x, y, at: now };
}
