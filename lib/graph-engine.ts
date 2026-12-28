// The graph's canvas: drawing, camera, pointer and keyboard. Motion comes from
// graph-layout.ts.
//
// Every premise of a chain has its own link to the conclusion. Which premises
// hold together is not drawn. The page's buttons float over the canvas: fitting
// the graph and going to a node keep clear of them.
import { coast, coasts, easedZoom, flick, framesSince, HELD_MS, share, SHORT, speedOf, wheelZoom } from "./coast";
import { preferences } from "./account";
import { topicLayer, FONT } from "./graph-topics";
import { defaults, matcher, type GraphItem, type Look, type Network, blended, faded, hueOf } from "./graph-data";
import { noCrowds, pageLayout, startPlaces, workerLayout, type Crowds, type Layout } from "./graph-layout";

type Particle = GraphItem & {
  x: number;
  y: number;
  vx?: number;
  vy?: number;
  fx?: number | null;
  fy?: number | null;
  r: number;
  rank: number;
  birth?: number;
  growth: number;
  isolated: boolean;
  color?: string;
  /** Its topic's colour, or a mix if it is in several. A link goes from one end's to the other's. */
  hue?: string;
  /** An outline: never tested, so it has no place on the scale from dark to light. */
  hollow?: boolean;
  /** Its name's size at full zoom, for the label and text size it was measured with. */
  name?: { label: string; size: number; half: number; tall: number };
};
type Edge = { source: Particle; target: Particle; flat?: boolean };
/** What floats over the canvas, in pixels from its edges. */
export type Room = { top: number; right: number; bottom: number };
/** Where a node is drawn: its middle and radius, half its name's width and where that ends. */
export type Spot = { key: string; x: number; y: number; r: number; side: number; bottom: number; room: Room };
const scaleKey = "learnbetter:graph:scale";
/** From this many nodes, the physics runs in a worker. */
const WORKER_FROM = 1000;
export const narrowQuery = "(max-width:760px), (max-width:960px) and (max-height:520px)";
/** How clearly a coloured link shows. */
const LINE = 0.55;
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Rasterize once at 2x. Keeping the same texture through a zoom preserves
// wrapping and eliminates jitter from measuring fractional font sizes.
function labelBuffer() {
  const measure = document.createElement("canvas").getContext("2d")!;
  const cache = new Map<string, HTMLCanvasElement>();
  let pixels = 0;
  const limit = 6 * 1024 * 1024;
  function wrap(title: string, size: number) {
    const font = size + FONT;
    measure.font = font;
    const lines: string[] = [];
    for (const word of title.split(" ")) {
      const i = lines.length - 1;
      if (i < 0 || measure.measureText(lines[i] + " " + word).width > 300) lines.push(word);
      else lines[i] += " " + word;
    }
    let width = 0;
    for (const line of lines) width = Math.max(width, measure.measureText(line).width);
    const lineHeight = Math.ceil(size * 1.16);
    return { font, lines, lineHeight, width: Math.ceil(width + 4), height: lines.length * lineHeight };
  }
  function sprite(title: string, size: number, color: string) {
    const key = JSON.stringify([title, size, color]);
    const existing = cache.get(key);
    if (existing) {
      cache.delete(key);
      cache.set(key, existing);
      return existing;
    }
    const { font, lines, lineHeight, width, height } = wrap(title, size);
    const sprite = document.createElement("canvas");
    sprite.width = Math.min(8192, width * 2);
    sprite.height = Math.min(8192, height * 2);
    const ink = sprite.getContext("2d")!;
    ink.scale(2, 2);
    ink.textAlign = "center";
    ink.textBaseline = "middle";
    ink.font = font;
    ink.fillStyle = color;
    lines.forEach((line, i) => ink.fillText(line, sprite.width / 4, (i + 0.5) * lineHeight));
    const cost = sprite.width * sprite.height;
    if (cost <= limit) {
      while (pixels + cost > limit) {
        const [first, old] = cache.entries().next().value!;
        cache.delete(first);
        pixels -= old.width * old.height;
      }
      cache.set(key, sprite);
      pixels += cost;
    }
    return sprite;
  }
  /** A font has arrived: what was drawn without it is drawn again. */
  function forget() {
    cache.clear();
    pixels = 0;
  }
  return { wrap, sprite, forget };
}
export type GraphEngine = ReturnType<typeof graphEngine>;
export function graphEngine(
  el: HTMLCanvasElement,
  /** A click or tap: on a node, or on the background. */
  activate: (key: string | undefined, tab: boolean) => void,
  /** A long touch. */
  hold: (key: string | undefined) => void,
  /** After each drawing: where the node that stands out is, unless it's being dragged. */
  stands: (spot: Spot | undefined) => void,
  /** What floats over the canvas now. */
  floating: () => Room,
) {
  const ctx = el.getContext("2d")!,
    reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let layout: Layout<Particle> = pageLayout(moved);
  let remote = false,
    workers = true;
  let nodes: Particle[] = [],
    edges: Edge[] = [],
    ranked: Particle[] = [],
    byKey = new Map<string, Particle>();
  let springs: Edge[] = [];
  const topics = topicLayer<Particle>();
  let crowds: Crowds = noCrowds,
    crowded = "";
  let room: Room = { top: 0, right: 0, bottom: 0 };
  let opt: Look = defaults,
    id = "",
    /** Something was selected since the last search. */
    picked = false,
    signature = "",
    limit = Infinity,
    matches: Set<string> | null = null;
  // What the camera is easing towards: a node to centre. Any other move of
  // the camera drops it.
  let aim: { key: string; now: boolean; until: number } | undefined;
  let startingScale = 1,
    restoredZoom = false;
  try {
    const value = Number(preferences.getItem(scaleKey));
    if (value >= 1 / 128 && value <= 8) {
      startingScale = value;
      restoredZoom = true;
    }
  } catch {}
  let w = 1,
    h = 1,
    z = startingScale,
    x = 0.5,
    y = 0.5,
    dpr = 1,
    frame = 0,
    last = 0,
    vx = 0,
    vy = 0,
    fitAuto = false,
    /** How far the camera still is from fitting, after something opened over the canvas. */
    lag: { x: number; y: number; z: number } | undefined,
    zoomTarget = startingScale,
    anchorX = 0,
    anchorY = 0;
  let hover: Particle | undefined, cursorPoint: { x: number; y: number } | undefined;
  const emphasis = new WeakMap<Particle | Edge, { bright: number; hot: number }>();
  const labels = labelBuffer();
  const offsets = new WeakMap<Particle, number>();
  let smoothing = 1;
  function tween(item: Particle | Edge, bright: boolean, hot: boolean) {
    let state = emphasis.get(item);
    if (!state) {
      state = { bright: "key" in item ? 0 : 0.2, hot: 0 };
      emphasis.set(item, state);
    }
    const target = bright ? 1 : 0.2;
    state.bright += (target - state.bright) * smoothing;
    state.hot += (Number(hot) - state.hot) * smoothing;
    if (Math.abs(state.bright - target) < 0.002) state.bright = target;
    if (Math.abs(state.hot - Number(hot)) < 0.002) state.hot = Number(hot);
    if (state.bright !== target || state.hot !== Number(hot)) schedule();
    return state;
  }
  let drag:
    | {
        node?: Particle;
        touch: boolean;
        originX: number;
        originY: number;
        moving: boolean;
        panOnly: boolean;
        pointer: number;
        x: number;
        y: number;
        time: number;
        vx: number;
        vy: number;
        d: number;
        dx: number;
        dy: number;
      }
    | undefined;
  let holdTimer = 0;
  let heldPointer = -1;
  function suppressRelease(e: MouseEvent) {
    if (heldPointer < 0) return;
    if ((e as PointerEvent).pointerId === heldPointer || !(e instanceof PointerEvent)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
    heldPointer = -1;
  }
  function clearHeld() {
    heldPointer = -1;
  }
  const cancelHold = () => {
    clearTimeout(holdTimer);
    holdTimer = 0;
  };
  const pointers = new Map<number, { x: number; y: number }>();
  // Waiting on the worker alone asks for a frame without repainting.
  let stale = true;
  const request = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const schedule = () => {
    stale = true;
    request();
  };
  /** The layout moved the nodes. */
  function moved() {
    if (fitAuto) fit();
    schedule();
  }
  const visible = (n: Particle) => n.rank < limit;
  function extent() {
    let left = Infinity,
      right = -Infinity,
      top = Infinity,
      bottom = -Infinity;
    for (const n of nodes) {
      left = Math.min(left, n.x - n.r);
      right = Math.max(right, n.x + n.r);
      top = Math.min(top, n.y - n.r);
      bottom = Math.max(bottom, n.y + n.r);
    }
    return { left, right, top, bottom };
  }
  /** A font has arrived: names measured and drawn without it are out of date. */
  function lettered() {
    labels.forget();
    topics.remeasure();
    for (const n of nodes) n.name = undefined;
    if (fitAuto) fit();
    schedule();
  }
  const textSize = (n: Particle) => 14 + (n.r * opt.size) / 4;
  /** How much of the names shows at a zoom. */
  const nameAlpha = (z: number) => clamp(Math.log2(z) + 1 - opt.fade, 0, 1);
  /** How large its name is, measured once. */
  function nameOf(n: Particle) {
    const size = textSize(n);
    if (n.name?.label !== n.label || n.name.size !== size) {
      const { width, height } = labels.wrap(n.label, size);
      n.name = { label: n.label, size, half: width / 2, tall: height };
    }
    return n.name;
  }
  /** The box around all dots and their names at a zoom, from the graph's origin on the screen. */
  function around(z: number) {
    const all = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    const scale = Math.sqrt(z);
    // Names make room for themselves as they fade in.
    const shown = Math.min(1, 4 * nameAlpha(z));
    for (const n of nodes) {
      const r = n.r * opt.size * scale;
      let side = r,
        low = r;
      if (shown) {
        const name = nameOf(n);
        side = Math.max(r, name.half * scale * shown);
        low += (5 + name.tall) * scale * shown;
      }
      all.left = Math.min(all.left, n.x * z - side);
      all.right = Math.max(all.right, n.x * z + side);
      all.top = Math.min(all.top, n.y * z - r);
      all.bottom = Math.max(all.bottom, n.y * z + low);
    }
    topics.around(z, all);
    return all;
  }
  /** The part of the canvas that nothing floats over, with a margin at the sides. */
  const free = (margin: number) => ({
    left: margin,
    right: w - room.right - margin,
    top: room.top + 8,
    bottom: h - room.bottom - 8,
  });
  /** Where the camera shows the whole graph at a zoom, and whether that works. */
  function framed(z: number, { left, right, top, bottom }: ReturnType<typeof extent>) {
    const all = around(z),
      inner = free(8);
    // In the middle of the canvas, or as close to that as what floats allows.
    const middle = (size: number, a: number, b: number, from: number, to: number, start: number, end: number) =>
      end - start > to - from ? (from + to - start - end) / 2 : clamp(size / 2 - ((a + b) * z) / 2, from - start, to - end);
    return {
      x: middle(w, left, right, inner.left, inner.right, all.left, all.right),
      y: middle(h, top, bottom, inner.top, inner.bottom, all.top, all.bottom),
      // Names stay on the canvas while that leaves them readable: a phone is
      // narrower than some of them.
      fits:
        all.bottom - all.top <= inner.bottom - inner.top &&
        (nameAlpha(z) <= 0.5 || all.right - all.left <= inner.right - inner.left),
    };
  }
  /** Whether everything is in the free part from where the camera is now. */
  function clear() {
    const { left, right, top, bottom } = around(z),
      inner = free(8);
    return (
      x + left >= inner.left &&
      x + right <= inner.right &&
      y + top >= inner.top &&
      y + bottom <= inner.bottom
    );
  }
  function fit() {
    aim = undefined;
    if (!nodes.length) {
      x = w / 2;
      y = h / 2;
      z = 1;
    } else {
      const dots = extent(),
        { left, right, top, bottom } = free(33);
      z = clamp(
        Math.min((right - left) / (dots.right - dots.left), (bottom - top) / (dots.bottom - dots.top)),
        0.003,
        nodes.length < 14 ? 1.65 : 1.32,
      );
      if (!framed(z, dots).fits) {
        let low = 0.003,
          high = z;
        for (let i = 0; i < 16; i++) {
          z = (low + high) / 2;
          if (framed(z, dots).fits) low = z;
          else high = z;
        }
        z = low;
      }
      ({ x, y } = framed(z, dots));
    }
    if (lag) {
      x += lag.x;
      y += lag.y;
      z *= Math.exp(lag.z);
    }
    zoomTarget = z;
    vx = vy = 0;
    fitAuto = true;
    queueZoomSave();
    schedule();
  }
  /** Something else floats over the canvas now: a graph that fitted glides clear of it. */
  function rearrange() {
    room = floating();
    if (!fitAuto) return;
    const was = { x, y, z };
    lag = undefined;
    fit();
    if (reduced.matches) return;
    lag = { x: was.x - x, y: was.y - y, z: Math.log(was.z / z) };
    fit();
  }
  function measure() {
    const oldW = w,
      oldH = h;
    if (!el.clientWidth || !el.clientHeight) return;
    if (w === el.clientWidth && h === el.clientHeight && dpr === (window.devicePixelRatio || 1)) return;
    w = el.clientWidth;
    h = el.clientHeight;
    dpr = window.devicePixelRatio || 1;
    el.width = Math.round(w * dpr);
    el.height = Math.round(h * dpr);
    room = floating();
    lag = undefined;
    if (fitAuto) fit();
    else {
      x += (w - oldW) / 2;
      y += (h - oldH) / 2;
      schedule();
    }
    // Resizing the backing store clears the bitmap. ResizeObserver runs
    // after rAF, so repaint synchronously before this same frame is presented.
    // Do not advance physics a second time while the splitter is moving.
    if (nodes.length) paint();
  }
  const ro = new ResizeObserver(measure);
  ro.observe(el);
  const theme = new MutationObserver(schedule);
  for (const node of [document.body, document.documentElement])
    theme.observe(node, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
  function update(data: Network, o: Look, active: string) {
    const sig = JSON.stringify([
      data.items.map((n) => [n.key, n.time]),
      data.chains.map((c) => [c.id, c.premises, c.conclusion]),
    ]);
    const settingsChanged = o !== opt,
      changed = signature !== sig,
      initial = !signature;
    const forces =
      initial ||
      changed ||
      o.repel !== opt.repel ||
      o.center !== opt.center ||
      o.link !== opt.link ||
      o.distance !== opt.distance ||
      o.rise !== opt.rise ||
      o.size !== opt.size;
    opt = o;
    if (id !== active) picked = true;
    id = active;
    if (changed || initial) {
      if (!initial) fitAuto = false;
      const previous = initial ? new Map<string, Particle>() : byKey;
      const degree = new Map<string, number>();
      const add = (a: string) => degree.set(a, (degree.get(a) ?? 0) + 1);
      for (const c of data.chains) {
        c.premises.forEach(add);
        add(c.conclusion);
      }
      nodes = data.items.map((item) => {
        const old = previous.get(item.key);
        const next: Particle = {
          ...item,
          x: old?.x ?? NaN,
          y: old?.y ?? NaN,
          vx: old?.vx ?? 0,
          vy: old?.vy ?? 0,
          growth: old?.growth ?? 1,
          birth: old?.birth,
          r: clamp(3 * Math.sqrt((degree.get(item.key) ?? 0) + 1), 8, 30),
          rank: 0,
          isolated: !degree.has(item.key),
        };
        // Topology edits must not restart a surviving node's opacity or label tween.
        if (old) {
          const state = emphasis.get(old);
          if (state) emphasis.set(next, state);
          const offset = offsets.get(old);
          if (offset !== undefined) offsets.set(next, offset);
        }
        return next;
      });
      byKey = new Map(nodes.map((n) => [n.key, n]));
      const priorLinks = new Map(edges.map((e) => [e.source.key + "\0" + e.target.key, e]));
      edges = [];
      springs = [];
      const drawn = new Set<string>();
      const connect = (source: Particle, target: Particle, flat?: boolean) => {
        springs.push({ source, target, flat });
        // Two chains can share a premise and a conclusion: one line shows both.
        const pair = source.key + "\0" + target.key;
        if (drawn.has(pair)) return;
        drawn.add(pair);
        const link: Edge = { source, target, flat };
        const old = priorLinks.get(pair);
        const state = old && emphasis.get(old);
        if (state) emphasis.set(link, state);
        edges.push(link);
      };
      for (const c of data.chains) {
        const to = byKey.get(c.conclusion)!;
        for (const p of c.premises) connect(byKey.get(p)!, to, c.flat);
      }
      // Seed additions next to the old neighbours that actually link to them,
      // instead of letting D3 put them on an unrelated phyllotaxis ring. Keep
      // the old particles' momentum, then let the link and charge forces
      // distribute the arrivals. A golden-angle offset separates siblings, on
      // the side of their neighbours that the upward force takes them to.
      if (previous.size) {
        const origin = new Map<Particle, { x: number; y: number; count: number; up: number }>();
        const anchor = (n: Particle, other: Particle, up: number) => {
          if (previous.has(n.key) && (settingsChanged || !previous.get(n.key)?.isolated || n.isolated)) return;
          const ref = previous.get(other.key);
          if (!ref) return;
          const sum = origin.get(n) ?? { x: 0, y: 0, count: 0, up: 0 };
          sum.x += ref.x;
          sum.y += ref.y;
          sum.count++;
          sum.up += up;
          origin.set(n, sum);
        };
        const rises = (e: Edge) => (o.rise && !e.flat ? 1 : 0);
        for (const e of edges) {
          const { source, target } = e;
          // If two orphans join, keep the premise in place. Moving
          // both particles to one another's old locations swaps the pair.
          if (!previous.get(target.key)?.isolated || !previous.has(source.key)) anchor(source, target, -rises(e));
          anchor(target, source, rises(e));
        }
        // Arrivals that only link to other arrivals start beside those, one
        // step up or down.
        for (let grew = true; grew; ) {
          grew = false;
          for (const e of edges)
            for (const [n, other, up] of [
              [e.source, e.target, -rises(e)],
              [e.target, e.source, rises(e)],
            ] as const) {
              const near = origin.get(other);
              if (!near || origin.has(n) || previous.has(n.key)) continue;
              origin.set(n, { ...near, y: near.y - (up * near.count * o.distance) / 4, up });
              grew = true;
            }
        }
        let sequence = 0;
        for (const n of nodes) {
          const center = origin.get(n);
          if (!center && previous.has(n.key)) continue;
          const ref = previous.get(id);
          const a = sequence++ * 2.399963 + ((n.key.length * 31 + n.key.charCodeAt(0)) % 17) * 0.37;
          const offset = clamp(o.distance * 0.2, 11, 26);
          const dx = Math.cos(a),
            up = Math.sign(center?.up ?? 0),
            dy = up ? -up * Math.abs(Math.sin(a)) : Math.sin(a);
          n.x = (center ? center.x / center.count : (ref?.x ?? 0)) + dx * offset;
          n.y = (center ? center.y / center.count : (ref?.y ?? 0)) + dy * offset;
          if (!reduced.matches) {
            n.vx = dx * 2.5;
            n.vy = dy * 2.5;
            n.birth = 0;
            n.growth = 0.05;
          }
        }
      }
      ranked = [...nodes].sort((a, b) => b.r - a.r);
      signature = sig;
      hover = hover && byKey.get(hover.key);
      if (!hover) cursor();
      cancelHold();
      drag = undefined;
      pointers.clear();
    }
    topics.set(data.topics ?? [], byKey);
    // A topic without dots pulls at nothing, and a first guess moves nothing.
    const groups = (data.topics ?? []).filter((c) => c.sorted && c.members.length);
    const together = JSON.stringify(groups.map((c) => [c.members, groups.map((d) => c.near[d.id])]));
    const regrouped = (crowded || "[]") !== together;
    crowded = together;
    if (changed || regrouped) {
      const index = new Map(nodes.map((n, i) => [n.key, i]));
      crowds = { members: groups.map((c) => c.members.map((key) => index.get(key)!)), near: groups.map((c) => groups.map((d) => c.near[d.id] ?? 0)) };
      if (initial) for (const [i, at] of startPlaces(crowds, nodes.length)) Object.assign(nodes[i], at);
    }
    if (forces || regrouped) {
      // New groups move much of the graph; less heat would leave strangers in them.
      const alpha = Math.max(initial || regrouped ? 1 : 0.3, layout.alpha());
      if (changed || regrouped) {
        place(workers && nodes.length >= WORKER_FROM);
        layout.start(nodes, springs, crowds, o, alpha, initial);
      } else layout.tune(o, alpha);
      if (initial) {
        if (!restoredZoom && w > 260) {
          // A large graph opens as a whole, except on a phone. A small one opens
          // at full size, unless some of it would be out of sight.
          if (nodes.length > 18 ? !matchMedia(narrowQuery).matches : o.rise && !clear()) fitAuto = true;
        }
        if (fitAuto) fit();
      }
    }
    const hues = new Map<string, string[]>();
    for (const { color, members } of data.topics ?? []) for (const key of members) hues.set(key, [...(hues.get(key) ?? []), color]);
    const matchers = o.groups.filter((g) => g.query.trim()).map((g) => ({ color: g.color, test: matcher(g.query) }));
    for (const item of data.items) {
      // Names, statements and sources can change without moving anything.
      const n = Object.assign(byKey.get(item.key)!, item);
      const grey = o.greys && n.known !== undefined ? o.greys[Math.round(n.known * 100)] : undefined;
      const theirs = hues.get(n.key);
      n.hue = theirs && hueOf(blended(theirs), o.theme ?? "dark");
      const own = n.hue && (o.greys ? n.known !== undefined && faded(n.hue, n.known, o.theme ?? "dark") : n.hue);
      n.color = matchers.find((g) => g.test(n))?.color ?? (own || grey);
      n.hollow = !!o.greys && !n.color;
    }
    const chronology = [...nodes].sort((a, b) => (a.time || Infinity) - (b.time || Infinity));
    chronology.forEach((n, i) => (n.rank = i));
    schedule();
  }
  /** Runs the physics here or in a worker, as the size of the graph asks. */
  function place(far: boolean) {
    if (far === remote) return;
    layout.dispose();
    remote = far;
    if (!far) {
      layout = pageLayout(moved);
      return;
    }
    // Without workers (say, a stricter content policy) lay out on the page.
    const failed = () => {
      const alpha = Math.max(0.3, layout.alpha());
      workers = false;
      place(false);
      layout.start(nodes, springs, crowds, opt, alpha, false);
      schedule();
    };
    try {
      const worker = new Worker(new URL("./graph-layout.worker.ts", import.meta.url), { name: "Graph layout" });
      layout = workerLayout(worker, moved, failed);
    } catch {
      workers = remote = false;
      layout = pageLayout(moved);
    }
  }
  function zoom(scale: number, ax: number, ay: number) {
    x = ax - ((ax - x) * scale) / z;
    y = ay - ((ay - y) * scale) / z;
    z = scale;
  }
  const radius = (n: Particle) => Math.max(0.65, n.r * opt.size * Math.sqrt(z)) * n.growth;
  const px = (n: Particle) => n.x * z + x,
    py = (n: Particle) => n.y * z + y;
  function hit(mx: number, my: number, touch = false) {
    let best = Infinity,
      candidate: Particle | undefined;
    for (const n of nodes) {
      if (!visible(n)) continue;
      const d = Math.hypot(mx - px(n), my - py(n));
      if (d <= (touch ? Math.max(21, radius(n) + 7) : Math.max(3, radius(n))) && d < best) {
        candidate = n;
        best = d;
      }
    }
    return candidate;
  }
  function draw(now: number) {
    frame = 0;
    const dt = framesSince(last, now);
    last = now;
    // Closed-form response of an underdamped spring. The radius overshoots
    // once and settles without depending on the display refresh rate.
    for (const n of nodes)
      if (n.birth !== undefined) {
        if (!n.birth) n.birth = now;
        const t = Math.max(0, (now - n.birth) / 1000);
        if (reduced.matches || t > 0.64) {
          n.birth = undefined;
          n.growth = 1;
          continue;
        }
        n.growth = Math.max(0.05, 1 - Math.exp(-10 * t) * (Math.cos(19 * t) + (10 / 19) * Math.sin(19 * t)));
        schedule();
      }
    if (layout.step()) request();
    if (!drag && coasts(vx, vy)) {
      const on = coast(vx, vy, dt);
      x += on.dx;
      y += on.dy;
      ({ vx, vy } = on);
      schedule();
    }
    if (zoomTarget !== z) {
      zoom(reduced.matches ? zoomTarget : easedZoom(z, zoomTarget, dt), anchorX, anchorY);
      schedule();
    }
    if (aim && layout.ready()) track(dt);
    if (lag) {
      const left = Math.pow(0.8, dt);
      lag = { x: lag.x * left, y: lag.y * left, z: lag.z * left };
      if (!fitAuto || Math.abs(lag.x) + Math.abs(lag.y) + Math.abs(lag.z) * w < 0.5) lag = undefined;
      if (fitAuto) fit();
    }
    // Ease at the same rate on 60 Hz and high-refresh displays. A moving
    // particle can leave a stationary pointer without firing pointerout.
    smoothing = reduced.matches ? 1 : 1 - Math.pow(0.9, dt);
    if (
      !drag &&
      hover &&
      cursorPoint &&
      Math.hypot(px(hover) - cursorPoint.x, py(hover) - cursorPoint.y) > radius(hover) + 2 * z
    )
      cursor();
    if (stale) {
      stale = false;
      paint();
    }
  }
  /** Eases the camera to its aim, at the zoom's pace, until the graph rests. */
  function track(dt: number) {
    const n = byKey.get(aim!.key);
    if (!n) return void (aim = undefined);
    // The middle, unless its name would reach under what floats at a side.
    const inner = free(160);
    const dx = (inner.left < inner.right ? clamp(w / 2, inner.left, inner.right) : (inner.left + inner.right) / 2) - px(n),
      dy = h / 2 - py(n);
    const near = Math.abs(dx) + Math.abs(dy) < 0.5;
    const f = near || aim!.now || reduced.matches ? 1 : share(dt);
    x += dx * f;
    y += dy * f;
    if (dx || dy) {
      fitAuto = false;
      schedule();
    }
    // Hold on for a moment, and while the graph still moves.
    if (!near || zoomTarget !== z || performance.now() < aim!.until) request();
    else if (!layout.active()) aim = undefined;
  }
  function paint() {
    const style = getComputedStyle(el);
    const token = (name: string) => style.getPropertyValue(name).trim();
    const text = token("--graph-text"),
      accent = token("--graph-accent"),
      ordinary = token("--graph-line"),
      fill = token("--graph-node"),
      surface = token("--graph-surface"),
      ring = `color-mix(in srgb, ${accent}, ${token("--graph-ink")} 25%)`;
    // The selected proposition stands out like a hovered one, until another is
    // hovered or a new search has its own to show.
    const chosen = matches && !picked ? undefined : byKey.get(id);
    const focus = drag?.node || hover || (chosen && visible(chosen) ? chosen : undefined);
    const matched = (n: Particle) => matches!.has(n.key);
    const nearby = new Set<Particle>();
    const scale = Math.sqrt(z);
    const blend = (from: string, to: string, f: number) =>
      f === 0 || from === to ? from : f === 1 ? to : `color-mix(in srgb, ${from}, ${to} ${Math.round(f * 100)}%)`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!layout.ready()) return;
    if (focus) nearby.add(focus);
    const spotlight = focus ? (n: Particle) => n === focus : matches ? matched : undefined;
    const place = (n: Particle) => ({ x: px(n), y: py(n), r: radius(n) });
    const fading = topics.any() && topics.paint(ctx, {
      z,
      at: place,
      dots: nodes.filter(visible).map((n) => {
        const name = nameAlpha(z) > 0.2 ? nameOf(n) : undefined;
        return { ...place(n), ...(name && { half: name.half * scale, tall: name.tall * scale }) };
      }),
      view: { w, h },
      shows: visible,
      lit: spotlight,
      smoothing,
      ink: token("--graph-ink"),
      surface,
    });
    if (fading) schedule();
    const arrowOpacity = opt.arrows ? 0.5 * clamp((z - 0.3) * 2, 0, 1) : 0;
    const arrowSize = 2 * Math.sqrt(opt.thickness);
    // Batch common line styles. Clip at circle boundaries rather than
    // allowing edge tint to bleed through dimmed nodes.
    ctx.lineWidth = opt.thickness;
    const batches = new Map<string, { path: Path2D; tips: Path2D; color?: string; along?: [from: string | undefined, ax: number, ay: number, bx: number, by: number]; alpha: number; hot: number }>();
    for (const e of edges) {
      const a = e.source,
        b = e.target;
      if (!visible(a) || !visible(b)) continue;
      const hot = !!focus && (focus === a || focus === b);
      if (hot) {
        nearby.add(a);
        nearby.add(b);
      }
      const state = tween(e, focus ? hot : !matches || (matched(a) && matched(b)), hot);
      const ax = px(a),
        ay = py(a),
        bx = px(b),
        by = py(b);
      if (Math.max(ax, bx) < 0 || Math.min(ax, bx) > w || Math.max(ay, by) < 0 || Math.min(ay, by) > h) continue;
      const length = Math.hypot(bx - ax, by - ay);
      const start = radius(a),
        end = radius(b);
      if (length <= start + end) continue;
      const dx = (bx - ax) / length,
        dy = (by - ay) / length;
      const x = bx - dx * end,
        y = by - dy * end;
      // Links of one colour are drawn at once; one between two colours by itself.
      const [from, color] = e.flat ? [] : [a.hue, b.hue];
      const key = Math.round(state.bright * 100) + " " + Math.round(state.hot * 100) + (color ?? "") + (from === color ? "" : " " + batches.size);
      let batch = batches.get(key);
      if (!batch) {
        batch = {
          path: new Path2D(),
          tips: new Path2D(),
          color,
          ...(from === color ? {} : { along: [from, ax + dx * start, ay + dy * start, x, y] as [string | undefined, number, number, number, number] }),
          alpha: state.bright,
          hot: state.hot,
        };
        batches.set(key, batch);
      }
      const { path, tips } = batch;
      path.moveTo(ax + dx * start, ay + dy * start);
      path.lineTo(x, y);
      if (arrowOpacity && length - start - end > 4 * arrowSize) {
        const u = x - dx,
          v = y - dy,
          l = arrowSize;
        tips.moveTo(u, v);
        tips.lineTo(u - l * (4 * dx - 2 * dy), v - l * (4 * dy + 2 * dx));
        tips.lineTo(u - 3 * l * dx, v - 3 * l * dy);
        tips.lineTo(u - l * (4 * dx + 2 * dy), v - l * (4 * dy - 2 * dx));
        tips.closePath();
      }
    }
    for (const b of [...batches.values()].sort((a, b) => a.hot - b.hot)) {
      const clear = LINE + (1 - LINE) * b.hot;
      if (b.along) {
        const [from, ...ends] = b.along;
        const fade = ctx.createLinearGradient(...ends);
        // The clearness is in the colours: plain links are drawn at full strength.
        const stop = (hue?: string) => blend(hue ? hue + Math.round(clear * 255).toString(16).padStart(2, "0") : ordinary, accent, b.hot);
        fade.addColorStop(0, stop(from));
        fade.addColorStop(1, stop(b.color));
        ctx.globalAlpha = b.alpha;
        ctx.strokeStyle = fade;
      } else {
        ctx.globalAlpha = b.alpha * (b.color ? clear : 1);
        ctx.strokeStyle = blend(b.color ?? ordinary, accent, b.hot);
      }
      ctx.stroke(b.path);
      if (arrowOpacity) {
        ctx.fillStyle = blend(b.color ?? text, accent, b.hot);
        ctx.globalAlpha = b.alpha * arrowOpacity * (1 + b.hot);
        ctx.fill(b.tips);
      }
    }
    const named: Particle[] = [];
    let side = 0,
      bottom = 0;
    const labelAlpha = nameAlpha(z);

    for (const n of ranked) {
      if (!visible(n)) continue;
      const u = px(n),
        v = py(n),
        r = radius(n);
      const state = tween(
        n,
        focus ? nearby.has(n) : !matches || matched(n),
        n === focus,
      );
      const selected = n === focus;
      // Cull labels independently of node circles, in graph coordinates.
      if (
        selected ||
        (labelAlpha * state.bright > 0.001 && u >= -300 * z && u <= w + 300 * z && v >= -200 * z && v <= h)
      )
        named.push(n);
      else offsets.delete(n);
      if (!selected && (u < -r || v < -r || u > w + r || v > h + r)) continue;
      const hollow = n.hollow && n.key !== id;
      const color = n.key === id ? accent : hollow ? surface : n.color || fill;
      ctx.fillStyle = blend(color, accent, state.hot);
      ctx.globalAlpha = Math.min(1, n.growth * 1.4) * state.bright;
      ctx.beginPath();
      ctx.arc(u, v, r, 0, Math.PI * 2);
      ctx.fill();
      if (hollow) {
        const width = Math.min(r * 0.6, Math.max(1, r * 0.2));
        ctx.strokeStyle = blend(n.hue ?? fill, accent, state.hot);
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(u, v, r - width / 2, 0, Math.PI * 2);
        ctx.stroke();
      }
      if (n === focus) {
        const width = Math.max(1, scale);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = ring;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(u, v, r + width * 0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (const n of named) {
      const selected = n === focus;
      const target = selected ? 15 : 0;
      let offset = offsets.get(n) ?? target;
      offset += (target - offset) * smoothing;
      if (Math.abs(offset - target) < 0.01) offset = target;
      else schedule();
      offsets.set(n, offset);
      const ratio = (selected ? Math.max(1, scale) : scale) / 2;
      const sprite = labels.sprite(n.label, textSize(n), text);
      const width = sprite.width * ratio;
      const top = py(n) + (n.r * opt.size + 5) * scale + offset;
      if (selected) {
        side = width / 2;
        bottom = top + sprite.height * ratio;
      }
      ctx.globalAlpha = selected ? 1 : labelAlpha * emphasis.get(n)!.bright;
      ctx.drawImage(
        sprite,
        px(n) - width / 2,
        top,
        width,
        sprite.height * ratio,
      );
    }
    ctx.globalAlpha = 1;
    const shown = focus && visible(focus) && !(drag?.moving && drag.node);
    stands(shown ? { key: focus.key, x: px(focus), y: py(focus), r: radius(focus), side, bottom, room } : undefined);
  }
  function point(e: MouseEvent) {
    const rect = el.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function cursor(n?: Particle) {
    hover = n;
    el.style.cursor = drag ? "grabbing" : n ? "pointer" : "grab";
    schedule();
  }
  function stopDrag() {
    cancelHold();
    if (drag?.node) {
      layout.release(drag.node);
    }
    drag = undefined;
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    const p = point(e);
    if (e.pointerType === "touch" || e.pointerType === "pen") e.preventDefault();
    pointers.set(e.pointerId, p);
    vx = vy = 0;
    zoomTarget = z;
    aim = undefined;
    if (pointers.size > 1) {
      stopDrag();
      cursor();
      return;
    }
    const touch = e.pointerType === "touch" || e.pointerType === "pen";
    // Radix supplies the mouse menu. A touch hold is handled here so a pinch
    // or minor hand tremor cannot start a second menu or activate a note.
    const node = hit(p.x, p.y, touch);
    const panOnly = !!(touch && node && Math.hypot(px(node) - p.x, py(node) - p.y) > Math.max(12, radius(node) + 4));
    cancelHold();
    if (touch)
      holdTimer = window.setTimeout(() => {
        if (pointers.size !== 1 || !drag || drag.moving || drag.pointer !== e.pointerId) return;
        stopDrag();
        cursor();
        heldPointer = e.pointerId;
        hold(node?.key);
      }, 510);
    drag = {
      pointer: e.pointerId,
      touch,
      panOnly,
      moving: false,
      originX: p.x,
      originY: p.y,
      node,
      ...p,
      time: e.timeStamp,
      vx: 0,
      vy: 0,
      d: 0,
      dx: node ? px(node) - p.x : 0,
      dy: node ? py(node) - p.y : 0,
    };
    cursor(node);
  }
  function move(e: PointerEvent) {
    const p = point(e);
    if (pointers.size > 2 && pointers.has(e.pointerId)) {
      pointers.set(e.pointerId, p);
      return;
    }
    if (pointers.size === 2 && pointers.has(e.pointerId)) {
      const old = pointers.get(e.pointerId)!,
        other = [...pointers.entries()].find(([k]) => k !== e.pointerId)![1];
      const scale =
        Math.hypot(p.x - other.x, p.y - other.y) / Math.max(1, Math.hypot(old.x - other.x, old.y - other.y));
      zoom(clamp(z * scale, 1 / 128, 8), (old.x + other.x) / 2, (old.y + other.y) / 2);
      x += (p.x - old.x) / 2;
      y += (p.y - old.y) / 2;
      zoomTarget = z;
      queueZoomSave();
      fitAuto = false;
      pointers.set(e.pointerId, p);
      schedule();
      return;
    }
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);
    if (!drag) {
      if (e.pointerType !== "touch") {
        cursorPoint = p;
        cursor(hit(p.x, p.y));
      }
      return;
    }
    if (drag.pointer !== e.pointerId) return;
    const movement = Math.hypot(p.x - drag.originX, p.y - drag.originY);
    if (!drag.moving) {
      if (movement < (drag.touch ? 7 : 4)) return;
      drag.moving = true;
      cancelHold();
      if (drag.panOnly) {
        drag.node = undefined;
        cursor();
      }
    }
    const dx = p.x - drag.x,
      dy = p.y - drag.y,
      ms = e.timeStamp - drag.time;
    drag.d += Math.hypot(dx, dy);
    drag.vx = speedOf(drag.vx, dx, ms);
    drag.vy = speedOf(drag.vy, dy, ms);
    drag.x = p.x;
    drag.y = p.y;
    drag.time = e.timeStamp;

    fitAuto = false;
    const n = drag.node;
    if (n) {
      layout.hold(n, (drag.x + drag.dx - x) / z, (drag.y + drag.dy - y) / z);
    } else {
      x += dx;
      y += dy;
    }
    schedule();
  }
  function up(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return;
    // Keep panning when a pinch ends with one finger still down. The surviving
    // finger can never open a link or impart momentum from the zoom gesture.
    if (pointers.size === 1 && e.pointerType === "touch") {
      const [pointer, p] = [...pointers][0];
      stopDrag();
      drag = {
        pointer,
        touch: true,
        originX: p.x,
        originY: p.y,
        moving: true,
        panOnly: true,
        ...p,
        time: e.timeStamp,
        vx: 0,
        vy: 0,
        dx: 0,
        dy: 0,
        d: 0,
      };
      return;
    }
    if (!drag || drag.pointer !== e.pointerId) return;
    const d = drag,
      n = d.node,
      release = e.type === "pointerup";
    stopDrag();
    if (d.moving && d.d >= SHORT && release && e.timeStamp - d.time < HELD_MS && !reduced.matches) {
      if (n) {
        const cap = d.touch ? Math.min(32, w * 0.065) : 36;
        const f = Math.min(1, cap / Math.max(1, Math.hypot(d.vx, d.vy)));
        layout.fling(n, (d.vx * f) / z, (d.vy * f) / z);
      } else {
        ({ vx, vy } = flick(d.vx, d.vy, d.touch, w, h));
      }
    }
    cursorPoint = !d.touch && release ? point(e) : undefined;
    cursor(cursorPoint ? hit(cursorPoint.x, cursorPoint.y) : undefined);
    if (release && !d.moving) activate(n?.key, e.button === 1 || e.ctrlKey || e.metaKey);
  }
  function leave() {
    cursorPoint = undefined;
    if (!drag) cursor();
  }
  function scale(factor: number, u: number, b: number) {
    fitAuto = false;
    aim = undefined;
    vx = vy = 0;
    zoomTarget = clamp(zoomTarget * factor, 1 / 128, 8);
    queueZoomSave();
    anchorX = u;
    anchorY = b;
    schedule();
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    if (drag) return;
    const p = point(e);
    const out = e.deltaY > 0;
    scale(1 / wheelZoom(e), out ? w / 2 : p.x, out ? h / 2 : p.y);
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const delta = e.shiftKey ? 115 : 38;
    if (e.key === "0") {
      lag = undefined;
      fit();
      return;
    }
    if (e.key === "+" || e.key === "=" || e.key === "-") {
      scale(Math.pow(e.shiftKey ? 1.55 : 1.2, e.key === "-" ? -1 : 1), w / 2, h / 2);
    } else if (e.key === "ArrowLeft") x += delta;
    else if (e.key === "ArrowRight") x -= delta;
    else if (e.key === "ArrowUp") y += delta;
    else if (e.key === "ArrowDown") y -= delta;
    else return;
    fitAuto = false;
    aim = undefined;
    vx = vy = 0;
    hover = undefined;
    e.preventDefault();
    schedule();
  }
  window.addEventListener("pointerdown", clearHeld, true);
  window.addEventListener("click", suppressRelease, true);
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("lostpointercapture", up);
  el.addEventListener("pointerleave", leave);
  el.addEventListener("wheel", wheel, { passive: false });
  el.addEventListener("keydown", key);
  document.fonts.addEventListener("loadingdone", lettered);
  // Persist only the zoom, independently for each graph. Fit is an explicit action.
  function saveZoom() {
    if ((fitAuto && !restoredZoom) || startingScale === zoomTarget) return;
    try {
      preferences.setItem(scaleKey, String(zoomTarget));
      startingScale = zoomTarget;
    } catch {}
  }
  let saveTimer = 0;
  function queueZoomSave() {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveZoom, 100);
  }
  window.addEventListener("pagehide", saveZoom);
  measure();
  return {
    update,
    fit() {
      lag = undefined;
      fit();
    },
    rearrange,
    hit,
    magnify(factor: number) {
      scale(factor, w / 2, h / 2);
    },
    has: (key: string) => byKey.has(key),
    /** Eases a node to the middle, close enough to read its name. */
    centre(key: string, now = false) {
      fitAuto = false;
      vx = vy = 0;
      aim = { key, now: now || reduced.matches, until: performance.now() + 400 };
      if (zoomTarget < 1) {
        zoomTarget = 1;
        anchorX = w / 2;
        anchorY = h / 2;
        if (aim.now) zoom(1, anchorX, anchorY);
      }
      schedule();
    },
    /** Fades everything but these propositions; null shows all alike. */
    match(keys: Set<string> | null) {
      matches = keys;
      picked = false;
      schedule();
    },
    show(count: number) {
      limit = count;
      schedule();
    },
    dispose() {
      window.clearTimeout(saveTimer);
      window.removeEventListener("pagehide", saveZoom);
      saveZoom();
      stopDrag();
      pointers.clear();
      ro.disconnect();
      theme.disconnect();
      layout.dispose();
      cancelAnimationFrame(frame);
      window.removeEventListener("pointerdown", clearHeld, true);
      window.removeEventListener("click", suppressRelease, true);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("lostpointercapture", up);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("keydown", key);
      document.fonts.removeEventListener("loadingdone", lettered);
    },
  };
}
