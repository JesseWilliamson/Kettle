// The canvas of the flat plot: painting it, and all that is done on it with a
// pointer or the keys. It paints at most once a frame, and only when something
// has changed.
import { coast, coasts, easedZoom, flick, framesSince, HELD_MS, SHORT, speedOf } from "@/lib/coast";
import { onPaint } from "@/lib/draw/palette";
import { partOfPi, readOff, roundestOn, type Line } from "./numbers";
import { canMove, sliderLine } from "./sheet";
import { holds, layersOf, paintPlot, type Layer } from "./paint";
import { onPicture } from "./pictures";
import { nearLine, nearPoint, onGraph, traced, type Near } from "./near";
import type { Pad } from "./pad";
import type { Plot, Span } from "./state";
import { NOTCH, wheelOf } from "./wheel";
import { across, axesAt, down, kept, logsOf, numberAt, panned, shown, stretched, STEP, unitsAt, viewOf, zoomed, type Axes, type Shown, type Sides, type Size } from "./view";

/** A place on the plot that is read off. */
type Mark = {
  x: number;
  y: number;
  row: string;
  color: string;
  /** Followed along this line with the arrow keys. */
  on?: Layer;
  /** It is this one of the points of its row, or of a table's column. */
  point?: { n: number; column?: number };
  /** Worth knowing, and exact: parts of π are written as such. */
  spot?: boolean;
};
export type Readout = { X: number; Y: number; text: string; /** Whether the line it is on goes up at its left and at its right: there is room below it then. */ rises?: [left: boolean, right: boolean] };

/** How near counts as on it, for a mouse and for a finger. */
const NEAR = { point: [13, 24], spot: [13, 24], line: [8, 18], /** Of 0, 0, for the wheel. */ zero: 50 };

export function openStage(canvas: HTMLCanvasElement, pad: Pad, on: { /** What to write, and where: what was read off last, and what is open besides. */ read(last: Readout | undefined, others: readonly Readout[]): void }) {
  const context = canvas.getContext("2d", { alpha: false })!;
  const { store, work } = pad;
  let size: Size = { w: 0, h: 0 };
  let scale = 1;
  let covered: Sides = { top: 0, right: 0, bottom: 0, left: 0 };
  let mark: Mark | undefined;
  /** It goes away as soon as the pointer does. */
  let passing = false;
  /** Those that a click has opened, of any curve. They stay until another closes them, or one on the paper all. */
  let opened: Mark[] = [];
  /** Just closed: it isn't shown again before the pointer has left it. */
  let shut: Mark | undefined;
  /** Where a curve was followed last. The arrow keys go on from there. */
  let left: Mark | undefined;
  /** The point that can be moved under the pointer, or in hand. */
  let held: Mark | undefined;
  /** What was read off last, for screen readers: closing one doesn't say another once more. */
  let latest: Mark | undefined;
  let frame = 0;
  let layers: Layer[] = [];
  let version = 0;

  const plot = () => store.getState().plot;
  const now = (): Shown => shown(plot().view, size, covered);
  /** `as` is what goes on with it: all of that is one step to undo. */
  const look = (next: Shown, as: string, mayBeClick = false) => pad.look({ view: kept(next, covered) }, as, mayBeClick);
  /** What a hand does from the first finger to the last, and what goes on by itself after it. */
  let hand = "hand 0";
  let hands = 0;
  const logs = () => logsOf(plot().settings);
  /** On a number that reads well, or where the slider that it goes with has one. */
  const snap = (u: number, axis: "x" | "y", pixel: number, line?: Line) => roundestOn(logs()[axis], u, pixel, line);
  /** The numbers at a place, which is in powers on an axis of powers. */
  function said({ x, y, spot }: Mark, s: Shown) {
    const number = (log: boolean, u: number, pixel: number) => {
      const v = numberAt(log, u);
      return (spot && partOfPi(v)) || readOff(v, log ? v * Math.LN10 * pixel : pixel);
    };
    return `(${number(logs().x, x, s.px)}, ${number(logs().y, y, s.py)})`;
  }
  /** Rows with a point that can be dragged, and columns of tables, as "row column". */
  const loose = () => new Set(Object.entries(store.getState().readings).flatMap(([id, r]) => (r.moves ? [id] : Object.keys(r.lines ?? {}).map((column) => `${id} ${column}`))));
  const spots = () => work.worthKnowing();
  const colorOf = (row: string) => layers.find((l) => l.row === row)?.look.color ?? "$ink";
  /** A point is read off where it is drawn, wherever the pointer is: (a, a²) stays on its curve, and a slider ends. */
  function asDrawn(m: Mark): Mark | undefined {
    if (!m.point) return layers.some((l) => l.row === m.row) ? m : undefined;
    const { n, column } = m.point;
    const shape = layers.find((l) => l.row === m.row && l.shape.as === "points" && l.shape.column === column)?.shape;
    const at = shape?.as === "points" ? shape.at[n] : undefined;
    return at && { ...m, x: at[0], y: at[1] };
  }
  /** On which side of a place the line is above it, about as far away as a label reaches. */
  function rises(m: Mark, s: Shown): Readout["rises"] {
    // Below is where the hand is.
    if (m.point || touched) return;
    const line = nearLine(layers, s, across(s, m.x), down(s, m.y), 4, m.row);
    if (!line) return;
    const { shape } = line.layer;
    if (shape.as === "line" && shape.graph?.across === "x") {
      const above = (side: number) => (onGraph(line.layer, m.x + side * 30 * s.px)?.y ?? m.y) > m.y + 2 * s.py;
      return [above(-1), above(1)];
    }
    const [dx, dy] = line.way;
    return [dx * dy > 0, dx * dy < 0];
  }
  /** Whether both are at the same point of a row, or else at the same place. */
  function alike(a: Mark, b: Mark) {
    if (a.point && b.point) return a.row === b.row && a.point.n === b.point.n && a.point.column === b.point.column;
    const s = now();
    return Math.abs(a.x - b.x) < s.px && Math.abs(a.y - b.y) < s.py;
  }
  const isOpen = (m: Mark) => opened.some((o) => alike(o, m));
  const markOf = ({ x, y, row, layer, point = 0 }: Near): Mark => ({ x, y, row, color: layer.look.color, point: { n: point, column: layer.shape.column } });

  function paint() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!size.w || !size.h) return;
    const { lead } = store.getState();
    const { settings } = plot();
    layers = layersOf(plot(), (id) => work.flat.get(id), store.getState().readings);
    mark &&= asDrawn(mark);
    opened = opened.flatMap((m) => asDrawn(m) ?? []);
    const marks = mark && !isOpen(mark) ? [...opened, mark] : opened;
    const s = now();
    context.setTransform(scale, 0, 0, scale, 0, 0);
    paintPlot(context, { shown: s, covered, settings, layers, lead, spots: spots(), marks: marks.filter((m) => !m.point), loose: loose(), held: held?.point && { row: held.row, ...held.point }, edged: true });
    const read = (all: readonly Mark[]) => all.map((m): Readout => ({ X: across(s, m.x), Y: down(s, m.y), text: said(m, s), rises: rises(m, s) })).filter(({ X, Y }) => Number.isFinite(X + Y));
    const last = marks.findLast((m) => latest && alike(m, latest));
    on.read(read(last ? [last] : [])[0], read(marks.filter((m) => m !== last)));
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
    latest = next ?? latest;
    soon();
  };
  function hold(next?: Mark) {
    if (held === next || (held && next && alike(held, next))) return;
    held = next;
    soon();
  }
  function openAt(m: Mark) {
    if (!isOpen(m)) opened = [...opened, m];
    latest = m;
    put();
  }
  function closeAt(m: Mark) {
    opened = opened.filter((o) => !alike(o, m));
    shut = m;
    put();
  }
  /** The row that was taken here. What is in hand can come from the list too, and Delete on the paper isn't meant for that. */
  let taken: string | undefined;
  /** In hand, with its row in sight. */
  function take(row: string) {
    taken = row;
    pad.lead(row);
    pad.reveal?.(row);
  }
  /** Nothing is read off any more, and nothing is in hand. */
  function clear() {
    opened = [];
    left = taken = undefined;
    put();
    pad.lead(undefined);
  }

  // Moving on by itself ---------------------------------------------------------------
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let [vx, vy] = [0, 0];
  /** What the units of a pixel still have to be multiplied by, about a place that stays. */
  let zooming: { by: number; X: number; Y: number } | undefined;
  let going = 0;
  let last = 0;
  /** It is this that moves the view, and nobody else. */
  let own = false;
  function halt() {
    cancelAnimationFrame(going);
    [vx, vy, going, last, zooming] = [0, 0, 0, 0, undefined];
  }
  const go = () => void (going ||= requestAnimationFrame(onward));
  function onward(time: number) {
    going = 0;
    const dt = last ? framesSince(last, time) : 1;
    last = time;
    let next = now();
    const as = zooming ? "zoom" : hand;
    const on = coast(vx, vy, dt);
    ({ vx, vy } = on);
    next = panned(next, on.dx, on.dy);
    if (zooming) {
      const { by, X, Y } = zooming;
      // Three times as fast as the graph of the topics: a press on a button is done with after an eighth of a second.
      const part = 1 / easedZoom(1, 1 / by, dt * 3);
      const nearer = zoomed(next, X, Y, part);
      zooming = nearer === next || part === by ? undefined : { by: by / part, X, Y };
      next = nearer;
    }
    own = true;
    look(next, as);
    own = false;
    if (zooming || coasts(vx, vy)) go();
    else halt();
    paint();
  }
  function ease(by: number, X: number, Y: number) {
    pad.stay();
    if (still.matches) return look(zoomed(now(), X, Y, by), "zoom");
    [vx, vy] = [0, 0];
    zooming = { by: (zooming?.by ?? 1) * by, X, Y };
    go();
  }
  /** Any key or press ends it, wherever it is. More of the same zoom adds to what is left of it. */
  function interrupt(e: Event) {
    pad.stay();
    const more = e instanceof KeyboardEvent ? e.target === canvas && "+=-".includes(e.key) : e.target !== canvas;
    if (!more || !zooming) halt();
  }

  // Pointers -----------------------------------------------------------------------
  type Point = { X: number; Y: number };
  const down_ = new Map<number, Point>();
  /** How fast it is dragged, by its last places. */
  type Pace = Point & { time: number; vx: number; vy: number; far: number };
  const pace = (p: Point, e: Event): Pace => ({ ...p, time: e.timeStamp, vx: 0, vy: 0, far: 0 });
  type Doing =
    | { do: "pan"; from: Shown; X: number; Y: number; moved: boolean; waits: boolean; pace: Pace; /** With Shift: scaled instead, by what was taken. */ stretch?: Axes; /** The row whose action a click here does. */ click?: string }
    | { do: "pinch"; from: Shown; X: number; Y: number; apart: number; axes: Axes }
    | { do: "drag"; row: string; dx: number; dy: number; x: number; y: number; /** Of a table: its column and line. */ cell?: [column: number, line: number]; from: Point; moved?: boolean; waits: boolean; /** What is read off meanwhile: not of a picture. */ mark?: Mark }
    | { do: "trace"; on: Layer }
    | { do: "hold"; from: Point; /** It was open: a click closes it. */ open?: Mark };
  let doing: Doing | undefined;
  /** A finger was there last, not the mouse. */
  let touched = false;
  /** Where the mouse is on the canvas. */
  let pointer: Point | undefined;
  /** What moves less than this is a click. What `waits` does nothing until then, and all else goes with the first pixel: a finger is never quite still, and something that a click is for shouldn't shake. */
  const CLICK = 4;
  const at = (e: { clientX: number; clientY: number }): Point => {
    const box = canvas.getBoundingClientRect();
    return { X: e.clientX - box.left, Y: e.clientY - box.top };
  };

  /** Reads a graph at one place along its axis: about, and exactly as soon as the worker has it. */
  function readAt(on_: Layer, u: number, about = onGraph(on_, u)) {
    const { shape, row, look } = on_;
    if (!about || shape.as !== "line" || !shape.graph) return;
    const up = shape.graph.across === "y";
    const mine = ++version;
    put({ ...about, row, color: look.color, on: on_ });
    void work.value(row, shape.graph.curve, u).then((w) => {
      if (w !== undefined && mine === version && mark?.on === on_) put(up ? { ...mark, x: w, y: u } : { ...mark, x: u, y: w });
    });
  }
  /** Follows a line to the place near the pointer. */
  function follow(on_: Layer, X: number, Y: number) {
    version++;
    const s = now();
    const near = traced(on_, s, X, Y);
    if (!near) return;
    const { shape, row, look } = on_;
    const spot = spots().find((p) => Math.hypot((p.x - near.x) / s.px, (p.y - near.y) / s.py) < 5 && onLine(on_, p.x, p.y, s));
    if (spot) return put({ ...spot, row, color: look.color, on: on_, spot: true });
    if (shape.as !== "line" || !shape.graph) return put({ x: snap(near.x, "x", s.px / 4), y: snap(near.y, "y", s.py / 4), row, color: look.color, on: on_ });
    // Half a pixel along the graph is less than that along the axis where it is steep.
    const [dx, dy] = near.way.map((d) => Math.abs(d) / Math.hypot(...near.way));
    const u = shape.graph.across === "y" ? snap(near.y, "y", s.py * dy) : snap(near.x, "x", s.px * dx);
    readAt(on_, u, onGraph(on_, u) ?? near);
  }
  /** The line that a place is on, as it is drawn now: for another view it is another path. */
  function lineOf({ on, x, y }: Mark): Layer | undefined {
    const curve = ({ shape }: Layer) => (shape.as === "line" ? shape.graph?.curve : undefined);
    const own = on ? layers.filter((l) => l.row === on.row && l.shape.n === on.shape.n && l.shape.column === on.shape.column && curve(l) === curve(on)) : [];
    const s = now();
    return (own.length > 1 && nearLine(own, s, across(s, x), down(s, y), Infinity)?.layer) || own[0];
  }
  /** On along a line with the keys, by so many pixels. It stops once at each point worth knowing. */
  function stroll(from_: Mark, by: number) {
    const on_ = lineOf(from_);
    if (!on_) return;
    const { x, y } = from_;
    const s = now();
    const { shape, row, look } = on_;
    if (shape.as !== "line" || !shape.graph) return follow(on_, across(s, x) + by, down(s, y));
    const up = shape.graph.across === "y";
    const [from, to] = up ? [y, y + by * s.py] : [x, x + by * s.px];
    const along = (p: { x: number; y: number }) => ((up ? p.y : p.x) - from) / (to - from);
    const [spot] = spots().filter((p) => along(p) > 1e-6 && along(p) <= 1.25 && onLine(on_, p.x, p.y, s)).sort((a, b) => along(a) - along(b));
    if (!spot) return readAt(on_, snap(to, up ? "y" : "x", (up ? s.py : s.px) / 2));
    version++;
    put({ ...spot, row, color: look.color, on: on_, spot: true });
  }
  const onLine = (layer: Layer, x: number, y: number, s: Shown) => !!nearLine([layer], s, across(s, x), down(s, y), 2);

  function under({ X, Y }: Point, touch: boolean): { /** One that can be moved. */ point?: Near; /** A place that a click opens. */ known?: Mark; line?: Near } {
    const s = now();
    const k = touch ? 1 : 0;
    const free = loose();
    const point = nearPoint(layers.filter((l) => isLoose(free, l)), s, X, Y, NEAR.point[k]);
    if (point) return { point };
    const fixed = nearPoint(layers, s, X, Y, NEAR.point[k]);
    const { lead } = store.getState();
    let known = fixed && markOf(fixed);
    let least = fixed ? fixed.away : NEAR.spot[k];
    // Those of another curve that are open can be clicked too, which closes them.
    const others = opened.filter((m) => !m.point && m.row !== lead);
    for (const m of [...others, ...(lead ? spots().map(({ x, y }): Mark => ({ x, y, row: lead, color: colorOf(lead), spot: true })) : [])]) {
      const away = Math.hypot(across(s, m.x) - X, down(s, m.y) - Y);
      if (away > least) continue;
      least = away;
      known = m;
    }
    if (known) return { known };
    const line = nearLine(layers, s, X, Y, NEAR.line[k]);
    return line ? { line } : {};
  }
  /** What does something when it is clicked, also when that is inside its edge. */
  function clicks({ X, Y }: Point, touch: boolean): string | undefined {
    const { readings } = store.getState();
    const s = now();
    const k = touch ? 1 : 0;
    return layers.find((l) => readings[l.row]?.click && (nearPoint([l], s, X, Y, NEAR.point[k]) || nearLine([l], s, X, Y, NEAR.line[k]) || holds(context, l, s, X, Y)))?.row;
  }
  /** The picture in hand, which can be moved then. */
  function pictured({ X, Y }: Point) {
    const { lead, readings } = store.getState();
    const layer = layers.find((l) => l.row === lead && l.shape.as === "picture");
    return layer && readings[layer.row]?.moves?.by.some(canMove) && holds(context, layer, now(), X, Y) ? layer : undefined;
  }
  /** How far apart two fingers are: along the axis they are both by, if they are. */
  const apart = (axes: Axes, a: Point, b: Point) => (axes === "x" ? Math.abs(a.X - b.X) : axes === "y" ? Math.abs(a.Y - b.Y) : Math.hypot(a.X - b.X, a.Y - b.Y));
  function begin(e: PointerEvent) {
    if (e.button > 0) return;
    const p = at(e);
    hold();
    canvas.setPointerCapture(e.pointerId);
    down_.set(e.pointerId, p);
    version++;
    if (down_.size === 2) {
      const [a, b] = [...down_.values()];
      const s = now();
      const axes = axesAt(s, covered, a, b);
      doing = { do: "pinch", from: s, X: (a.X + b.X) / 2, Y: (a.Y + b.Y) / 2, apart: apart(axes, a, b), axes };
      return put();
    }
    if (down_.size > 2) return;
    hand = `hand ${++hands}`;
    const s = now();
    const touch = (touched = e.pointerType !== "mouse");
    const pan = (more: { stretch?: Axes; click?: string } = {}) => void (doing = { do: "pan", from: s, ...p, moved: false, waits: touch || !!more.click, pace: pace(p, e), ...more });
    if (e.shiftKey) {
      pan({ stretch: axesAt(s, covered, p) });
      return cursor();
    }
    const { point, known, line } = under(p, touch);
    const click = point ? undefined : clicks(p, touch);
    const picture = point || click ? undefined : pictured(p);
    if (click) pan({ click });
    else if (picture && !known && !line && picture.shape.as === "picture") {
      const [[x0, y0], [x1, y1]] = picture.shape.at;
      const [x, y] = [(x0 + x1) / 2, (y0 + y1) / 2];
      doing = { do: "drag", row: picture.row, dx: across(s, x) - p.X, dy: down(s, y) - p.Y, x, y, from: p, waits: true };
      pad.settle();
    } else if (point) {
      const { x, y, row, layer } = point;
      const { column } = layer.shape;
      const line = column === undefined ? undefined : store.getState().readings[row]?.lines?.[column]?.[point.point ?? 0];
      doing = { do: "drag", row, dx: across(s, x) - p.X, dy: down(s, y) - p.Y, x, y, from: p, waits: touch || !!store.getState().readings[row]?.click, mark: markOf(point), ...(line === undefined ? {} : { cell: [column!, line] }) };
      pad.settle();
      pad.grasp(row);
      take(row);
      put(markOf(point), !touch);
      hold(markOf(point));
    } else if (known) {
      doing = { do: "hold", from: p, open: isOpen(known) ? known : undefined };
      take(known.row);
      openAt(known);
    } else if (line) {
      doing = { do: "trace", on: line.layer };
      take(line.row);
      follow(line.layer, p.X, p.Y);
    } else pan();
    cursor();
  }
  function move(e: PointerEvent) {
    const p = at(e);
    if (e.pointerType === "mouse") [pointer, touched] = [p, false];
    if (!down_.has(e.pointerId)) return e.pointerType === "mouse" ? hover(p, e.shiftKey) : undefined;
    down_.set(e.pointerId, p);
    if (!doing) return;
    if (doing.do === "pinch") {
      const [a, b] = [...down_.values()];
      if (!b) return;
      const [X, Y] = [(a.X + b.X) / 2, (a.Y + b.Y) / 2];
      const { from, axes } = doing;
      const by = doing.apart / Math.max(12, apart(axes, a, b));
      // Fingers on one axis leave the other as it is.
      if (axes !== "both") return look(panned(zoomed(from, doing.X, doing.Y, by, axes), axes === "x" ? X - doing.X : 0, axes === "y" ? Y - doing.Y : 0), hand);
      return look(panned(zoomed(from, doing.X, doing.Y, by), X - doing.X, Y - doing.Y), hand);
    }
    if (doing.do === "pan") {
      const [dx, dy] = [p.X - doing.X, p.Y - doing.Y];
      const far = Math.hypot(dx, dy) >= CLICK;
      if (!doing.moved && !far && doing.waits) return;
      if (!doing.moved && far) {
        doing.moved = true;
        cursor();
      }
      if (doing.stretch) return look(stretched(doing.from, covered, doing.stretch, [doing.X, doing.Y], [p.X, p.Y]), hand, !doing.moved);
      const { pace: was } = doing;
      const [bx, by, ms] = [p.X - was.X, p.Y - was.Y, e.timeStamp - was.time];
      doing.pace = { ...p, time: e.timeStamp, vx: speedOf(was.vx, bx, ms), vy: speedOf(was.vy, by, ms), far: was.far + Math.hypot(bx, by) };
      return look(panned(doing.from, dx, dy), hand, !doing.moved);
    }
    if (doing.do === "trace") return follow(doing.on, p.X, p.Y);
    if (doing.do === "drag") {
      const s = now();
      const { cell, row } = doing;
      if (!doing.moved && doing.waits && Math.hypot(p.X - doing.from.X, p.Y - doing.from.Y) < CLICK) return;
      doing.moved = true;
      const [x, y] = unitsAt(s, p.X + doing.dx, p.Y + doing.dy);
      const free = freeIn(row, cell?.[0]);
      if (!free.some(Boolean)) return;
      // Along an axis that the pointer hasn't gone, the number stays as it was typed.
      const [lineX, lineY] = [0, 1].map((i) => sliderLine(cell ? undefined : store.getState().readings[row]?.moves?.by[i]));
      const to = { x: free[0] && p.X !== doing.from.X ? snap(x, "x", s.px, lineX) : doing.x, y: free[1] && p.Y !== doing.from.Y ? snap(y, "y", s.py, lineY) : doing.y };
      const [atX, atY] = [numberAt(logs().x, to.x), numberAt(logs().y, to.y)];
      if (cell) pad.dragCell(row, ...cell, atX, atY);
      else pad.drag(row, atX, atY);
    }
  }
  function finish(e: PointerEvent) {
    if (!down_.delete(e.pointerId)) return;
    const p = at(e);
    if (doing?.do === "pinch" && down_.size) {
      // The finger that is left goes on moving it.
      const [p] = down_.values();
      doing = { do: "pan", from: now(), ...p, moved: true, waits: true, pace: pace(p, e) };
      return;
    }
    // A click that shook a little leaves the paper where it was, to the last digit: at home it is still at home, and there is nothing to undo.
    if (doing?.do === "pan" && !doing.moved) pad.unlook(hand);
    if (doing?.do === "pan" && !doing.moved && !doing.stretch && e.type === "pointerup") {
      if (doing.click) pad.act(doing.click, "click");
      else clear();
    }
    if (doing?.do === "hold" && doing.open && e.type === "pointerup" && Math.hypot(p.X - doing.from.X, p.Y - doing.from.Y) < CLICK) closeAt(doing.open);
    if (doing?.do === "drag" && !doing.moved && e.type === "pointerup") {
      const { row, mark: point } = doing;
      if (store.getState().readings[row]?.click) pad.act(row, "click");
      else if (point) isOpen(point) ? closeAt(point) : openAt(point);
    } else if (doing?.do === "drag" && doing.mark && e.pointerType !== "mouse") openAt(doing.mark);
    // A pointer beside the curve hides nothing: what it read off goes with it. Under a finger it is seen only now.
    if (doing?.do === "trace" && e.pointerType === "mouse") {
      left = mark;
      put();
    }
    // With a mouse it stays where it is let go. A finger that flicks it means more than that.
    if (doing?.do === "pan" && doing.moved && !doing.stretch && e.type === "pointerup" && e.pointerType !== "mouse" && !still.matches) {
      const { time, far, ...speed } = doing.pace;
      if (far >= SHORT && e.timeStamp - time < HELD_MS) {
        ({ vx, vy } = flick(speed.vx, speed.vy, true, size.w, size.h));
        if (coasts(vx, vy)) go();
      }
    }
    if (doing?.do === "drag") pad.settle();
    // A point that was dragged is still on its way here: what is under the mouse then shows with its next move.
    const dragged = doing?.do === "drag" && !!doing.mark;
    if (!down_.size) doing = undefined;
    if (e.pointerType !== "mouse") {
      hold();
      cursor();
    } else if (!dragged) hover(p, e.shiftKey);
  }
  const RESIZE = { x: "ew-resize", y: "ns-resize", both: "nesw-resize" };
  function hover(p: Point, shift: boolean) {
    if (shift) {
      // Nothing can be taken now but the axes.
      canvas.style.cursor = RESIZE[axesAt(now(), covered, p)];
      hold();
      return away();
    }
    const { point, known, line } = under(p, false);
    hold(point && markOf(point));
    canvas.style.cursor = point ? ways(point.row, point.layer.shape.column) : known || line || clicks(p, false) ? "pointer" : pictured(p) ? "grab" : "";
    const found = point ? markOf(point) : known;
    if (shut && !(found && alike(found, shut))) shut = undefined;
    if (!found || shut || isOpen(found)) return away();
    if (!passing || !mark || !alike(mark, found)) put(found, true);
  }
  const isLoose = (free: ReadonlySet<string>, { row, shape }: Layer) => free.has(row) || (shape.column !== undefined && free.has(`${row} ${shape.column}`));
  /** Which ways a point goes: along x, along y. */
  const freeIn = (row: string, column?: number) => (column === undefined ? (store.getState().readings[row]?.moves?.by.map(canMove) ?? []) : pad.freeIn(row, column));
  function ways(row: string, column?: number) {
    const [x, y] = freeIn(row, column);
    return x && y ? "move" : x ? RESIZE.x : RESIZE.y;
  }
  const cursor = () => void (canvas.style.cursor = !doing ? "" : doing.do === "pan" ? (doing.stretch ? RESIZE[doing.stretch] : doing.moved ? "grabbing" : "") : doing.do !== "drag" ? "pointer" : doing.mark ? ways(doing.row, doing.mark.point?.column) : "grabbing");
  const away = () => void (passing && put());
  function leave() {
    pointer = undefined;
    if (!doing) hold();
    away();
  }
  /** Shift says what a drag does, also in the middle of one: that goes on from here in the other way. */
  function shift(e: KeyboardEvent) {
    if (e.key !== "Shift" || e.repeat) return;
    const held = e.type === "keydown";
    const [p] = down_.values();
    if (doing?.do === "pan" && !doing.click) {
      const s = now();
      doing = { ...doing, from: s, ...p, stretch: held ? axesAt(s, covered, p) : undefined };
      cursor();
      // Whoever types a capital isn't thinking of the axes.
    } else if (!doing && pointer && !(e.target instanceof HTMLElement && e.target.matches("input, textarea, math-field"))) hover(pointer, held);
  }
  const turned = wheelOf(NOTCH.flat);
  /** At once, and all of it: whoever turns the wheel sees where to stop. */
  function wheel(e: WheelEvent) {
    e.preventDefault();
    if (doing) return;
    const { by } = turned(e);
    if (by === 1) return;
    halt();
    pad.stay();
    const s = now();
    const { X, Y } = middleOf(s, at(e), by);
    const next = zoomed(s, X, Y, by);
    if (next !== s) look(next, "wheel");
  }
  /** What stays where it is: the place under the pointer. Whoever goes nearer beside 0, 0 means that. */
  function middleOf(s: Shown, p: Point, by: number): Point {
    const zero = { X: across(s, 0), Y: down(s, 0) };
    // An axis of powers has no 0.
    const near = by < 1 && !logs().x && !logs().y && Math.abs(p.X - zero.X) < NEAR.zero && Math.abs(p.Y - zero.Y) < NEAR.zero;
    return near ? zero : p;
  }

  function zoom(by: number) {
    const [X, Y] = [covered.left + (size.w - covered.left - covered.right) / 2, covered.top + (size.h - covered.top - covered.bottom) / 2];
    ease(by, X, Y);
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const arrow = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    const followed = mark?.on ? mark : left;
    const { lead } = store.getState();
    if (arrow?.[0] && followed) stroll(followed, -arrow[0] * (e.shiftKey ? 20 : 4));
    else if (arrow) look(panned(now(), arrow[0] * 40, arrow[1] * 40), "arrows");
    else if (e.key === "+" || e.key === "=") zoom(1 / STEP);
    else if (e.key === "-") zoom(STEP);
    else if (e.key === "0" || e.key === "Home") pad.home();
    else if (e.key === "Escape" && (mark || opened.length || lead)) clear();
    else if ((e.key === "Backspace" || e.key === "Delete") && lead && lead === taken) pad.remove(lead);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }

  pad.zoom = zoom;
  pad.halt = halt;
  document.addEventListener("pointerdown", interrupt, true);
  document.addEventListener("keydown", interrupt, true);
  document.addEventListener("keydown", shift);
  document.addEventListener("keyup", shift);
  const watch = new ResizeObserver(measure);
  watch.observe(canvas);
  const listeners: [string, (e: any) => void][] = [["pointerdown", begin], ["pointermove", move], ["pointerup", finish], ["pointercancel", finish], ["pointerleave", leave], ["keydown", key]];
  for (const [name, run] of listeners) canvas.addEventListener(name, run);
  canvas.addEventListener("wheel", wheel, { passive: false });
  const stop = [
    onPaint(soon),
    onPicture(soon),
    store.subscribe((next, last) => {
      if (next.plot !== last.plot || next.lead !== last.lead) want();
      // Put somewhere else, or something was typed. What a slider does that plays is neither.
      if ((!own && next.plot.view !== last.plot.view) || (next.plot.rows !== last.plot.rows && !next.playing.size)) halt();
      // What was read off a curve belongs to it as it was. A point is looked up again.
      const holds = (m: Mark) => !!m.point || (next.plot.rows === last.plot.rows && next.plot.settings === last.plot.settings);
      if (!opened.every(holds)) opened = opened.filter(holds);
      // What was opened stays when another curve is taken. What was only followed doesn't.
      const inHand = (m: Mark) => !!m.point || (holds(m) && m.row === next.lead);
      if (left && !inHand(left)) left = undefined;
      if (mark && !doing && !inHand(mark)) put();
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
      pad.look({ view: y ? { x, y, ratio: (y[1] - y[0]) / h / ((x[1] - x[0]) / w) } : { x, y: seen.y, ratio: 1 } }, "fit");
    },
    close() {
      halt();
      pad.zoom = pad.halt = undefined;
      document.removeEventListener("pointerdown", interrupt, true);
      document.removeEventListener("keydown", interrupt, true);
      document.removeEventListener("keydown", shift);
      document.removeEventListener("keyup", shift);
      cancelAnimationFrame(frame);
      watch.disconnect();
      for (const [name, run] of listeners) canvas.removeEventListener(name, run);
      canvas.removeEventListener("wheel", wheel);
      stop.forEach((s) => s());
    },
  };
}
export type Stage = ReturnType<typeof openStage>;
