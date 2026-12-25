// The graph's canvas: drawing, camera, pointer and keyboard. Motion comes from
// graph-layout.ts.
//
// A chain with one premise is a link from the premise to its conclusion. The
// premises of a longer chain meet in a junction dot, and one link runs on from
// it, so premises that only hold together read as one argument. Everywhere
// else a junction acts as part of the lines it joins.
import { preferences } from "./account";
import { defaults, matcher, palette, type GraphItem, type GraphSettings, type Network } from "./graph-data";
import { pageLayout, workerLayout, type Joint, type Layout } from "./graph-layout";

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
  junction?: boolean;
  /** For a junction: the premises and conclusion of its chain. */
  members?: Particle[];
};
type Edge = { source: Particle; target: Particle; junction?: Particle };
const scaleKey = "fillament:graph:scale";
/** From this many nodes, the physics runs in a worker. */
const WORKER_FROM = 1000;
export const narrowQuery = "(max-width:760px), (max-width:960px) and (max-height:520px)";
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

// Rasterize once at 2x. Keeping the same texture through a zoom preserves
// wrapping and eliminates jitter from measuring fractional font sizes.
function labelBuffer() {
  const measure = document.createElement("canvas").getContext("2d")!;
  const cache = new Map<string, HTMLCanvasElement>();
  let pixels = 0;
  const limit = 6 * 1024 * 1024;
  return (title: string, size: number, color: string) => {
    const key = JSON.stringify([title, size, color]);
    const existing = cache.get(key);
    if (existing) {
      cache.delete(key);
      cache.set(key, existing);
      return existing;
    }
    const font =
      size +
      'px ui-sans-serif,-apple-system,BlinkMacSystemFont,system-ui,"Segoe UI",Roboto,Inter,"Apple Color Emoji","Segoe UI Emoji","Segoe UI Symbol","Microsoft YaHei Light",sans-serif';
    measure.font = font;
    const lines: string[] = [];
    for (const word of title.split(" ")) {
      const i = lines.length - 1;
      if (i < 0 || measure.measureText(lines[i] + " " + word).width > 300) lines.push(word);
      else lines[i] += " " + word;
    }
    const sprite = document.createElement("canvas");
    const lineHeight = Math.ceil(size * 1.16);
    let width = 0;
    for (const line of lines) width = Math.max(width, measure.measureText(line).width);
    sprite.width = Math.min(8192, Math.ceil(width + 4) * 2);
    sprite.height = Math.min(8192, lines.length * lineHeight * 2);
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
  };
}
export type GraphEngine = ReturnType<typeof graphEngine>;
export function graphEngine(
  el: HTMLCanvasElement,
  /** A click or tap: on a node, or on the background. */
  activate: (key: string | undefined, tab: boolean) => void,
  /** A long touch. */
  hold: (key: string | undefined) => void,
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
  let springs: { source: Particle; target: Particle }[] = [],
    joints: Joint[] = [];
  let opt: GraphSettings = defaults,
    id = "",
    signature = "",
    limit = Infinity,
    matches: Set<string> | null = null;
  // What the camera is easing towards: a node to centre, or to bring out from
  // under a panel. Any other move of the camera drops it.
  let aim: { key: string; centre: boolean; now: boolean; until: number } | undefined;
  let inset = { right: 0, bottom: 0 };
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
    zoomTarget = startingScale,
    anchorX = 0,
    anchorY = 0;
  let hover: Particle | undefined, cursorPoint: { x: number; y: number } | undefined;
  const emphasis = new WeakMap<Particle | Edge, { bright: number; hot: number }>();
  const getLabel = labelBuffer();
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
  function fit() {
    aim = undefined;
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
    if (!nodes.length) {
      x = w / 2;
      y = h / 2;
      z = 1;
    } else {
      z = clamp(Math.min((w - 66) / (right - left), (h - 92) / (bottom - top)), 0.003, nodes.length < 14 ? 1.65 : 1.32);
      x = w / 2 - ((left + right) * z) / 2;
      y = h / 2 - ((top + bottom) * z) / 2;
    }
    zoomTarget = z;
    vx = vy = 0;
    fitAuto = true;
    queueZoomSave();
    schedule();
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
  function update(data: Network, o: GraphSettings, active: string) {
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
      o.size !== opt.size;
    opt = o;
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
      const joint = data.chains.filter((c) => c.premises.length > 1);
      nodes = [
        ...data.items,
        ...joint.map((c) => ({
          key: c.id,
          junction: true,
          label: "",
          title: "",
          time: 0,
          source: 0,
          text: "",
          sourceText: "",
        })),
      ].map((item) => {
        const old = previous.get(item.key);
        const next: Particle = {
          ...item,
          x: old?.x ?? NaN,
          y: old?.y ?? NaN,
          vx: old?.vx ?? 0,
          vy: old?.vy ?? 0,
          growth: old?.growth ?? 1,
          birth: old?.birth,
          r: "junction" in item ? 3.5 : clamp(3 * Math.sqrt((degree.get(item.key) ?? 0) + 1), 8, 30),
          rank: 0,
          isolated: !("junction" in item) && !degree.has(item.key),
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
      joints = [];
      // Pairs for seeding arrivals, seeing straight through junctions.
      const pairs: [Particle, Particle][] = [];
      const at = new Map(nodes.map((n, i) => [n.key, i]));
      const connect = (source: Particle, target: Particle, junction?: Particle) => {
        const link: Edge = { source, target, junction };
        const old = priorLinks.get(source.key + "\0" + target.key);
        const state = old && emphasis.get(old);
        if (state) emphasis.set(link, state);
        edges.push(link);
        pairs.push([source, target]);
      };
      for (const c of data.chains) {
        const from = c.premises.map((p) => byKey.get(p)!),
          to = byKey.get(c.conclusion)!;
        if (from.length === 1) {
          connect(from[0], to);
          springs.push({ source: from[0], target: to });
          continue;
        }
        const junction = byKey.get(c.id)!;
        junction.members = [...from, to];
        joints.push({
          junction: at.get(c.id)!,
          premises: c.premises.map((p) => at.get(p)!),
          conclusion: at.get(c.conclusion)!,
        });
        for (const p of from) {
          connect(p, junction, junction);
          pairs.push([p, to]);
          springs.push({ source: p, target: to });
        }
        connect(junction, to, junction);
      }
      // Seed additions next to the old neighbours that actually link to them,
      // instead of letting D3 put them on an unrelated phyllotaxis ring. Keep
      // the old particles' momentum, then let the link and charge forces
      // distribute the arrivals. A golden-angle offset separates siblings.
      if (previous.size) {
        const origin = new Map<Particle, { x: number; y: number; count: number }>();
        const anchor = (n: Particle, other: Particle) => {
          if (previous.has(n.key) && (settingsChanged || !previous.get(n.key)?.isolated || n.isolated)) return;
          const ref = previous.get(other.key);
          if (!ref) return;
          const sum = origin.get(n) ?? { x: 0, y: 0, count: 0 };
          sum.x += ref.x;
          sum.y += ref.y;
          sum.count++;
          origin.set(n, sum);
        };
        for (const [source, target] of pairs) {
          // If two orphans join, keep the premise in place. Moving
          // both particles to one another's old locations swaps the pair.
          if (!previous.get(target.key)?.isolated || !previous.has(source.key)) anchor(source, target);
          anchor(target, source);
        }
        // Arrivals that only link to other arrivals start beside those.
        for (let grew = true; grew; ) {
          grew = false;
          for (const pair of pairs)
            for (const [n, other] of [pair, [pair[1], pair[0]]]) {
              const near = origin.get(other);
              if (!near || origin.has(n) || previous.has(n.key)) continue;
              origin.set(n, { ...near });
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
            dy = Math.sin(a);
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
    if (forces) {
      const alpha = Math.max(initial ? 1 : 0.3, layout.alpha());
      if (changed) {
        place(workers && nodes.length >= WORKER_FROM);
        layout.start(nodes, springs, joints, o, alpha, initial);
      } else layout.tune(o, alpha);
      if (initial) {
        if (!restoredZoom && w > 260 && nodes.length > 18 && !matchMedia(narrowQuery).matches) fitAuto = true;
        if (fitAuto) fit();
      }
    }
    const matchers = o.groups.filter((g) => g.query.trim()).map((g) => ({ color: g.color, test: matcher(g.query) }));
    const sources = new Set(data.items.map((n) => n.source));
    for (const item of data.items) {
      // Names, statements and sources can change without moving anything.
      const n = Object.assign(byKey.get(item.key)!, item);
      const tint = matchers.find((g) => g.test(n));
      n.color = tint?.color;
      if (!n.color && o.sources && sources.size > 1) n.color = palette[n.source];
    }
    const chronology = nodes.filter((n) => !n.junction).sort((a, b) => (a.time || Infinity) - (b.time || Infinity));
    chronology.forEach((n, i) => (n.rank = i));
    for (const n of nodes) if (n.members) n.rank = Math.max(...n.members.map((m) => m.rank));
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
      layout.start(nodes, springs, joints, opt, alpha, false);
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
      if (n.junction || !visible(n)) continue;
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
    const dt = clamp((now - last) / 16.667, 0.2, 3);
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
    if (!drag && Math.abs(vx) + Math.abs(vy) > 0.12) {
      const decay = Math.pow(0.888, dt);
      x += (vx * (1 - decay)) / 0.112;
      y += (vy * (1 - decay)) / 0.112;
      vx *= decay;
      vy *= decay;
      schedule();
    }
    if (zoomTarget !== z) {
      const target =
        reduced.matches || Math.abs(z - zoomTarget) < 0.01 * Math.min(z, zoomTarget)
          ? zoomTarget
          : z + (zoomTarget - z) * (1 - Math.pow(0.85, dt));
      zoom(target, anchorX, anchorY);
      schedule();
    }
    if (aim && layout.ready()) track(dt);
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
    const right = w - inset.right,
      bottom = h - inset.bottom;
    const dx =
        (aim!.centre ? right / 2 : clamp(px(n), Math.min(48, right / 2), Math.max(right - 48, right / 2))) - px(n),
      dy =
        (aim!.centre ? bottom / 2 : clamp(py(n), Math.min(48, bottom / 2), Math.max(bottom - 48, bottom / 2))) - py(n);
    const near = Math.abs(dx) + Math.abs(dy) < 0.5;
    const f = near || aim!.now || reduced.matches ? 1 : 1 - Math.pow(0.85, dt);
    x += dx * f;
    y += dy * f;
    if (dx || dy) {
      fitAuto = false;
      schedule();
    }
    // Hold on for a moment: a panel may only now be opening beside the canvas.
    if (!near || zoomTarget !== z || performance.now() < aim!.until) request();
    else if (!aim!.centre || !layout.active()) aim = undefined;
  }
  function paint() {
    const style = getComputedStyle(el);
    const token = (name: string) => style.getPropertyValue(name).trim();
    const text = token("--graph-text"),
      accent = token("--graph-accent"),
      ordinary = token("--graph-line"),
      fill = token("--graph-node"),
      faint = token("--graph-junction");
    const focus = drag?.node || hover;
    const matched = (n: Particle): boolean => (n.members ? n.members.every(matched) : matches!.has(n.key));
    const nearby = new Set<Particle>();
    const scale = Math.sqrt(z);
    const blend = (from: string, to: string, f: number) =>
      f === 0 || from === to ? from : f === 1 ? to : `color-mix(in srgb, ${from}, ${to} ${Math.round(f * 100)}%)`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (!layout.ready()) return;
    if (focus) nearby.add(focus);
    const arrowOpacity = opt.arrows ? 0.5 * clamp((z - 0.3) * 2, 0, 1) : 0;
    const arrowSize = 2 * Math.sqrt(opt.thickness);
    // Batch common line styles. Clip at circle boundaries rather than
    // allowing edge tint to bleed through dimmed nodes.
    ctx.lineWidth = opt.thickness;
    const batches = new Map<number, { path: Path2D; tips: Path2D; alpha: number; hot: number }>();
    for (const e of edges) {
      const a = e.source,
        b = e.target;
      if (!visible(a) || !visible(b)) continue;
      // Premises that hold together light up as one argument.
      const hot = !!focus && (focus === a || focus === b || !!e.junction?.members!.includes(focus));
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
      const key = Math.round(state.bright * 100) * 101 + Math.round(state.hot * 100);
      let batch = batches.get(key);
      if (!batch) {
        batch = {
          path: new Path2D(),
          tips: new Path2D(),
          alpha: state.bright,
          hot: state.hot,
        };
        batches.set(key, batch);
      }
      const { path, tips } = batch;
      path.moveTo(ax + dx * start, ay + dy * start);
      path.lineTo(x, y);
      if (arrowOpacity && !b.junction && length - start - end > 4 * arrowSize) {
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
      ctx.globalAlpha = b.alpha;
      ctx.strokeStyle = blend(ordinary, accent, b.hot);
      ctx.stroke(b.path);
      if (arrowOpacity) {
        ctx.fillStyle = text;
        ctx.globalAlpha = b.alpha * arrowOpacity;
        ctx.fill(b.tips);
      }
    }
    const labels: Particle[] = [];
    const labelAlpha = clamp(Math.log2(z) + 1 - opt.fade, 0, 1);

    for (const n of ranked) {
      if (!visible(n)) continue;
      const u = px(n),
        v = py(n),
        r = radius(n);
      const state = tween(
        n,
        focus ? nearby.has(n) : !matches || matched(n),
        n === focus || (!!n.junction && nearby.has(n)),
      );
      const selected = n === focus;
      // Cull labels independently of node circles, in graph coordinates.
      if (n.junction) {
        if (u < -r || v < -r || u > w + r || v > h + r) continue;
      } else if (
        selected ||
        (labelAlpha * state.bright > 0.001 && u >= -300 * z && u <= w + 300 * z && v >= -200 * z && v <= h)
      )
        labels.push(n);
      else offsets.delete(n);
      if (!selected && (u < -r || v < -r || u > w + r || v > h + r)) continue;
      const color = n.key === id ? accent : n.color || (n.junction ? faint : fill);
      if (n.key === id && !focus) {
        ctx.globalAlpha = state.bright;
        const halo = ctx.createRadialGradient(u, v, r, u, v, r * 4.5);
        halo.addColorStop(0, "color-mix(in srgb, " + accent + " 28%, transparent)");
        halo.addColorStop(1, "transparent");
        ctx.fillStyle = halo;
        ctx.fillRect(u - r * 4.5, v - r * 4.5, r * 9, r * 9);
        ctx.globalAlpha = state.bright * 0.62;
        ctx.strokeStyle = accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(u, v, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = blend(color, accent, state.hot);
      ctx.globalAlpha = Math.min(1, n.growth * 1.4) * state.bright * (n.junction && !state.hot ? 0.5 : 1);
      ctx.beginPath();
      ctx.arc(u, v, r, 0, Math.PI * 2);
      ctx.fill();
      if (n === focus) {
        const width = Math.max(1, scale);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = accent;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.arc(u, v, r + width * 0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    for (const n of labels) {
      const selected = n === focus;
      const target = selected ? 15 : 0;
      let offset = offsets.get(n) ?? target;
      offset += (target - offset) * smoothing;
      if (Math.abs(offset - target) < 0.01) offset = target;
      else schedule();
      offsets.set(n, offset);
      const ratio = (selected ? Math.max(1, scale) : scale) / 2;
      const sprite = getLabel(n.label, 14 + (n.r * opt.size) / 4, text);
      const width = sprite.width * ratio;
      ctx.globalAlpha = selected ? 1 : labelAlpha * emphasis.get(n)!.bright;
      ctx.drawImage(
        sprite,
        px(n) - width / 2,
        py(n) + (n.r * opt.size + 5) * scale + offset,
        width,
        sprite.height * ratio,
      );
    }
    ctx.globalAlpha = 1;
  }
  function point(e: MouseEvent) {
    const rect = el.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }
  function cursor(n?: Particle) {
    hover = n;
    el.style.cursor = drag ? "grabbing" : n ? "pointer" : "grab";
    const title = n?.title ?? "";
    if (el.title !== title) el.title = title;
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
      dt = Math.max(e.timeStamp - drag.time, 5);
    drag.d += Math.hypot(dx, dy);
    drag.vx = 0.4 * drag.vx + (0.6 * dx * 16.67) / dt;
    drag.vy = 0.4 * drag.vy + (0.6 * dy * 16.67) / dt;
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
    if (d.moving && d.d >= 4 && release && e.timeStamp - d.time < 85 && !reduced.matches) {
      // Keep a fast flick from coasting through the entire split pane.
      const cap = d.touch ? Math.min(32, w * 0.065) : n ? 36 : Math.min(36, Math.min(w, h) * 0.027);
      const f = Math.min(1, cap / Math.max(1, Math.hypot(d.vx, d.vy)));
      if (n) {
        layout.fling(n, (d.vx * f) / z, (d.vy * f) / z);
      } else {
        vx = d.vx * f;
        vy = d.vy * f;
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
    const delta = e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
    scale(1.5 ** (-delta / 120), delta > 0 ? w / 2 : p.x, delta > 0 ? h / 2 : p.y);
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const delta = e.shiftKey ? 115 : 38;
    if (e.key === "0") {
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
  document.fonts.addEventListener("loadingdone", schedule);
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
    fit,
    hit,
    magnify(factor: number) {
      scale(factor, w / 2, h / 2);
    },
    has: (key: string) => byKey.has(key),
    /** Eases a node to the middle, close enough to read its name. */
    centre(key: string, now = false) {
      fitAuto = false;
      vx = vy = 0;
      aim = { key, centre: true, now: now || reduced.matches, until: performance.now() + 400 };
      if (zoomTarget < 1) {
        zoomTarget = 1;
        anchorX = (w - inset.right) / 2;
        anchorY = (h - inset.bottom) / 2;
        if (aim.now) zoom(1, anchorX, anchorY);
      }
      schedule();
    },
    /** Pans only as far as it takes to bring a node into the open. */
    reveal(key: string) {
      aim = { key, centre: false, now: false, until: performance.now() + 400 };
      schedule();
    },
    /** How much of the canvas panels cover. */
    cover(right: number, bottom: number) {
      inset = { right, bottom };
    },
    /** Fades everything but these propositions; null shows all alike. */
    match(keys: Set<string> | null) {
      matches = keys;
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
      document.fonts.removeEventListener("loadingdone", schedule);
    },
  };
}
