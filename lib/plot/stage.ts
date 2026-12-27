// The canvas of the flat plot: painting it, and all that is done on it with a
// pointer or the keys. It paints at most once a frame, and only when something
// has changed.
import { onPaint } from "@/lib/draw/palette";
import { snapped, written } from "./numbers";
import { layersOf, paintPlot, type Layer } from "./paint";
import { nearLine, nearPoint, onGraph } from "./near";
import type { Pad } from "./pad";
import type { Span } from "./state";
import { across, down, kept, panned, shown, unitsAt, viewOf, zoomed, type Shown, type Sides, type Size } from "./view";

/** A place on the plot that is read off. */
type Mark = { x: number; y: number; row: string; color: string; /** Followed along this line with the arrow keys. */ on?: Layer };
export type Readout = { X: number; Y: number; text: string };

/** How near counts as on it, for a mouse and for a finger. */
const NEAR = { point: [13, 24], spot: [10, 22], line: [8, 18] };
const STEP = 1.3;

export const place = (x: number, y: number) => `(${written(x, 5)}, ${written(y, 5)})`;

export function openStage(canvas: HTMLCanvasElement, pad: Pad, on: { /** What to write, and where. */ read(at?: Readout): void }) {
  const context = canvas.getContext("2d", { alpha: false })!;
  const { store, work } = pad;
  let size: Size = { w: 0, h: 0 };
  let scale = 1;
  let covered: Sides = { top: 0, right: 0, bottom: 0, left: 0 };
  let mark: Mark | undefined;
  /** It goes away as soon as the pointer does. */
  let passing = false;
  let frame = 0;
  let layers: Layer[] = [];
  let version = 0;

  const plot = () => store.getState().plot;
  const now = (): Shown => shown(plot().view, size, covered);
  const look = (next: Shown) => pad.look({ view: kept(next, covered) });
  const loose = () => new Set(Object.entries(store.getState().readings).flatMap(([id, r]) => (r.moves ? [id] : [])));
  const spots = () => work.worthKnowing();
  const colorOf = (row: string) => layers.find((l) => l.row === row)?.look.color ?? "$ink";

  function paint() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!size.w || !size.h) return;
    const { lead } = store.getState();
    const { settings } = plot();
    layers = layersOf(plot(), (id) => work.flat.get(id));
    if (mark && !layers.some((l) => l.row === mark!.row)) mark = undefined;
    const s = now();
    context.setTransform(scale, 0, 0, scale, 0, 0);
    paintPlot(context, { shown: s, covered, settings, layers, lead, spots: spots(), mark, loose: loose() });
    on.read(mark && { X: across(s, mark.x), Y: down(s, mark.y), text: place(mark.x, mark.y) });
  }
  const soon = () => void (frame ||= requestAnimationFrame(paint));
  function want() {
    if (!size.w || !size.h) return;
    const { plot, lead } = store.getState();
    work.want({ rows: plot.rows, space: plot.space, settings: plot.settings, box: plot.box, view: viewOf(now()), lead });
  }
  function measure() {
    const { clientWidth: w, clientHeight: h } = canvas;
    const next = Math.min(3, devicePixelRatio || 1);
    if (w === size.w && h === size.h && next === scale) return;
    size = { w, h };
    scale = next;
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    want();
    // At once: a canvas that has a new size is empty.
    paint();
  }
  const put = (next?: Mark, short = false) => {
    mark = next;
    passing = short;
    soon();
  };

  // Pointers -----------------------------------------------------------------------
  type Point = { X: number; Y: number };
  const down_ = new Map<number, Point>();
  type Doing =
    | { do: "pan"; from: Shown; X: number; Y: number; moved: boolean; only?: "x" | "y"; stretch?: boolean }
    | { do: "pinch"; from: Shown; X: number; Y: number; apart: number }
    | { do: "drag"; row: string; dx: number; dy: number; x: number; y: number }
    | { do: "trace"; on: Layer }
    | { do: "hold" };
  let doing: Doing | undefined;
  const at = (e: { clientX: number; clientY: number }): Point => {
    const box = canvas.getBoundingClientRect();
    return { X: e.clientX - box.left, Y: e.clientY - box.top };
  };

  /** Follows a graph with the pointer's x, and any other line to the place nearest by. */
  function follow(on_: Layer, X: number, Y: number) {
    const s = now();
    const [x, y] = unitsAt(s, X, Y);
    const color = on_.look.color;
    const { shape, row } = on_;
    if (shape.as === "line" && shape.graph) {
      const up = shape.graph.across === "y";
      const near = spots().find((p) => Math.abs((up ? down(s, p.y) - Y : across(s, p.x) - X)) < 5 && Math.hypot(across(s, p.x) - X, down(s, p.y) - Y) < 60 && onLine(on_, p.x, p.y, s));
      if (near) return put({ ...near, row, color, on: on_ });
      const u = up ? snapped(y, s.py / 2) : snapped(x, s.px / 2);
      const found = onGraph(on_, u);
      if (!found) return;
      const mine = ++version;
      put({ ...found, row, color, on: on_ });
      void work.value(row, shape.graph.curve, u).then((w) => {
        if (w !== undefined && mine === version && mark?.on === on_) put(up ? { ...mark, x: w, y: u } : { ...mark, x: u, y: w });
      });
      return;
    }
    const near = nearLine([on_], s, X, Y, Infinity);
    const spot = spots().find((p) => Math.hypot(across(s, p.x) - X, down(s, p.y) - Y) < 8);
    if (spot) put({ ...spot, row, color, on: on_ });
    else if (near) put({ x: snapped(near.x, s.px / 4), y: snapped(near.y, s.py / 4), row, color, on: on_ });
  }
  const onLine = (layer: Layer, x: number, y: number, s: Shown) => !!nearLine([layer], s, across(s, x), down(s, y), 2);

  function under({ X, Y }: Point, touch: boolean) {
    const s = now();
    const k = touch ? 1 : 0;
    const free = loose();
    const point = nearPoint(layers.filter((l) => free.has(l.row)), s, X, Y, NEAR.point[k]);
    if (point) return { point };
    const spot = spots().find((p) => Math.hypot(across(s, p.x) - X, down(s, p.y) - Y) < NEAR.spot[k]);
    if (spot) return { spot };
    const fixed = nearPoint(layers, s, X, Y, NEAR.point[k]);
    if (fixed) return { fixed };
    const line = nearLine(layers, s, X, Y, NEAR.line[k]);
    return line ? { line } : {};
  }
  function begin(e: PointerEvent) {
    if (e.button > 0) return;
    const p = at(e);
    canvas.setPointerCapture(e.pointerId);
    down_.set(e.pointerId, p);
    version++;
    if (down_.size === 2) {
      const [a, b] = [...down_.values()];
      doing = { do: "pinch", from: now(), X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2, apart: Math.hypot(a.X - b.X, a.Y - b.Y) };
      return put();
    }
    if (down_.size > 2) return;
    const s = now();
    const pan = () => void (doing = { do: "pan", from: s, ...p, moved: false, stretch: e.shiftKey });
    if (e.shiftKey) return pan();
    const { point, spot, fixed, line } = under(p, e.pointerType !== "mouse");
    if (point) {
      const { x, y, row } = point;
      doing = { do: "drag", row, dx: across(s, x) - p.X, dy: down(s, y) - p.Y, x, y };
      pad.settle();
      pad.lead(row);
      put({ x, y, row, color: colorOf(row) });
    } else if (spot) {
      doing = { do: "hold" };
      const row = store.getState().lead!;
      put({ x: spot.x, y: spot.y, row, color: colorOf(row) });
    } else if (fixed) {
      doing = { do: "hold" };
      pad.lead(fixed.row);
      put({ x: fixed.x, y: fixed.y, row: fixed.row, color: fixed.layer.look.color });
    } else if (line) {
      doing = { do: "trace", on: line.layer };
      pad.lead(line.row);
      follow(line.layer, p.X, p.Y);
    } else pan();
    cursor();
  }
  function move(e: PointerEvent) {
    const p = at(e);
    if (!down_.has(e.pointerId)) return e.pointerType === "mouse" ? hover(p) : undefined;
    down_.set(e.pointerId, p);
    if (!doing) return;
    if (doing.do === "pinch") {
      const [a, b] = [...down_.values()];
      if (!b) return;
      const [X, Y] = [(a.X + b.X) / 2, (a.Y + b.Y) / 2];
      const by = doing.apart / Math.max(12, Math.hypot(a.X - b.X, a.Y - b.Y));
      return look(panned(zoomed(doing.from, doing.X, doing.Y, by), X - doing.X, Y - doing.Y));
    }
    if (doing.do === "pan") {
      const [dx, dy] = [p.X - doing.X, p.Y - doing.Y];
      if (!doing.moved && Math.hypot(dx, dy) < 4) return;
      if (!doing.moved) {
        doing.moved = true;
        doing.only = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        cursor();
      }
      if (!doing.stretch) return look(panned(doing.from, dx, dy));
      // One axis, about the middle of what is seen.
      const { from, only } = doing;
      const [X, Y] = [covered.left + (size.w - covered.left - covered.right) / 2, covered.top + (size.h - covered.top - covered.bottom) / 2];
      return look(zoomed(from, X, Y, Math.exp((only === "x" ? -dx : dy) / 200), only));
    }
    if (doing.do === "trace") return follow(doing.on, p.X, p.Y);
    if (doing.do === "drag") {
      const s = now();
      const moves = store.getState().readings[doing.row]?.moves;
      if (!moves) return;
      const [x, y] = unitsAt(s, p.X + doing.dx, p.Y + doing.dy);
      const to = { x: moves.by[0] === "no" ? doing.x : snapped(x, s.px), y: moves.by[1] === "no" ? doing.y : snapped(y, s.py) };
      pad.drag(doing.row, to.x, to.y);
      put({ ...to, row: doing.row, color: colorOf(doing.row) });
    }
  }
  function finish(e: PointerEvent) {
    if (!down_.delete(e.pointerId)) return;
    if (doing?.do === "pinch" && down_.size) {
      // The finger that is left goes on moving it.
      const [p] = down_.values();
      doing = { do: "pan", from: now(), ...p, moved: true };
      return;
    }
    if (doing?.do === "pan" && !doing.moved && e.type === "pointerup") {
      put();
      pad.lead(undefined);
    }
    if (doing?.do === "drag") pad.settle();
    if (!down_.size) doing = undefined;
    cursor();
  }
  function hover(p: Point) {
    const { point, spot, fixed, line } = under(p, false);
    canvas.style.cursor = point ? "grab" : spot || fixed || line ? "pointer" : "";
    const near = point ?? fixed;
    const row = near?.row ?? store.getState().lead;
    const found = near ?? spot;
    if (found && row) {
      if (mark && !passing && mark.x === found.x && mark.y === found.y) return;
      put({ x: found.x, y: found.y, row, color: near ? near.layer.look.color : colorOf(row) }, true);
    } else if (passing) put();
  }
  const cursor = () => void (canvas.style.cursor = !doing ? "" : doing.do === "pan" ? (doing.moved ? (doing.stretch ? (doing.only === "x" ? "ew-resize" : "ns-resize") : "grabbing") : "") : doing.do === "drag" ? "grabbing" : "pointer");
  const leave = () => void (passing && put());
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const { X, Y } = at(e);
    const turned = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    // Two fingers on a trackpad that move apart come as a wheel with Ctrl.
    const by = Math.exp(Math.max(-60, Math.min(60, turned)) * (e.ctrlKey ? 0.01 : 0.0024));
    look(zoomed(now(), X, Y, by));
  }

  function zoom(by: number) {
    const [X, Y] = [covered.left + (size.w - covered.left - covered.right) / 2, covered.top + (size.h - covered.top - covered.bottom) / 2];
    pad.glide(kept(zoomed(now(), X, Y, by), covered));
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrow = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (arrow && mark?.on && arrow[0]) {
      const s = now();
      follow(mark.on, across(s, mark.x) - arrow[0] * (e.shiftKey ? 20 : 4), down(s, mark.y));
    } else if (arrow) look(panned(now(), arrow[0] * 40, arrow[1] * 40));
    else if (e.key === "+" || e.key === "=") zoom(1 / STEP);
    else if (e.key === "-") zoom(STEP);
    else if (e.key === "0" || e.key === "Home") pad.home();
    else if (e.key === "Escape" && (mark || store.getState().lead)) {
      put();
      pad.lead(undefined);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  }

  pad.zoom = zoom;
  const watch = new ResizeObserver(measure);
  watch.observe(canvas);
  const listeners: [string, (e: any) => void][] = [["pointerdown", begin], ["pointermove", move], ["pointerup", finish], ["pointercancel", finish], ["pointerleave", leave], ["keydown", key]];
  for (const [name, run] of listeners) canvas.addEventListener(name, run);
  canvas.addEventListener("wheel", wheel, { passive: false });
  const stop = [
    onPaint(soon),
    store.subscribe((next, last) => {
      if (next.plot !== last.plot || next.lead !== last.lead) want();
      // What was read off belongs to the rows as they were.
      if (mark && !doing && next.plot.rows !== last.plot.rows) put();
      soon();
    }),
  ];
  return {
    cover(next: Sides) {
      if ((Object.keys(next) as (keyof Sides)[]).every((k) => next[k] === covered[k])) return;
      covered = next;
      want();
      soon();
    },
    measure,
    soon,
    /** What is seen beside the controls. */
    seen: () => kept(now(), covered),
    /** Shows exactly these ranges, or with `y` left out, x with the same scale on both axes. */
    fit(x: Span, y?: Span) {
      const [w, h] = [size.w - covered.left - covered.right, size.h - covered.top - covered.bottom];
      const seen = kept(now(), covered);
      pad.look({ view: y ? { x, y, ratio: (y[1] - y[0]) / h / ((x[1] - x[0]) / w) } : { x, y: seen.y, ratio: 1 } });
    },
    close() {
      pad.zoom = undefined;
      cancelAnimationFrame(frame);
      watch.disconnect();
      for (const [name, run] of listeners) canvas.removeEventListener(name, run);
      canvas.removeEventListener("wheel", wheel);
      stop.forEach((s) => s());
    },
  };
}
export type Stage = ReturnType<typeof openStage>;
