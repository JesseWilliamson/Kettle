// Canvas renderer and force layout for the knowledge graph.
//
// Propositions are circles. A chain with one premise is an arrow from the
// premise to its conclusion. A chain with several premises draws each premise
// into a small junction dot, then one arrow from the junction to the
// conclusion, so jointly needed premises read as one argument.
//
// Built for thousands of nodes: large graphs are laid out in a worker and
// small ones within a per-frame time budget, frames are only drawn when
// something changes, edges and nodes are batched into a few paths, edges are
// drawn as hairlines when zoomed out, and labels are culled to the viewport
// and kept from overlapping.
import type { Simulation, SimulationNodeDatum } from "d3-force";
import { simulate, type FromWorker, type LayoutOptions, type ToWorker } from "./graphLayout";
import LayoutWorker from "./graphLayout.worker?worker&inline";

export type GraphInput = {
  nodes: { id: string; name: string; group: number }[];
  chains: { id: string; premises: string[]; conclusion: string }[];
  /** Group labels by index, largest first. */
  groups: string[];
};
type Particle = SimulationNodeDatum & {
  id: string;
  junction: boolean;
  name: string;
  group: number;
  degree: number;
  r: number;
  x: number;
  y: number;
};
type Link = { source: Particle; target: Particle; kind: "arrow" | "premise" | "joint"; chain: string };
type Camera = { x: number; y: number; z: number };

const palettes = {
  dark: ["#6cb2ff", "#f0a35e", "#7fcf8e", "#ec84b0", "#b59bf7", "#5ccfc5", "#e3cc66", "#f08a76", "#9db4d0"],
  light: ["#1f6fd1", "#c26512", "#2a8a41", "#c23d78", "#7451d4", "#12857b", "#957800", "#c9472f", "#4d6585"],
};
const other = { dark: "#8a8a8a", light: "#8c8c8c" };
export const groupColor = (group: number, theme: "dark" | "light") =>
  group < palettes[theme].length ? palettes[theme][group] : other[theme];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
// Where each proposition was last drawn, so the layout doesn't start over
// every time the graph view opens.
const remembered = new Map<string, { x: number; y: number; vx?: number; vy?: number }>();
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const golden = Math.PI * (3 - Math.sqrt(5));
/** On-screen radius: grows more slowly than the zoom so close-ups stay light. */
const screenRadius = (p: { junction: boolean; r: number }, z: number) =>
  p.junction ? Math.max(1.4, p.r * Math.min(1, z * 1.4)) : Math.max(1.6, p.r * Math.pow(z, 0.8));
const truncate = (s: string) => (s.length > 34 ? s.slice(0, 32).trimEnd() + "…" : s);
/** From this many propositions the layout runs in a worker. */
const WORKER_FROM = 600;

export class GraphEngine {
  private ctx: CanvasRenderingContext2D;
  /** The layout when it runs on the page; large graphs use the worker. */
  private sim: Simulation<Particle, undefined> | undefined;
  private worker: Worker | undefined;
  private generation = 0;
  private layoutOptions: LayoutOptions | undefined;
  private index = new Map<Particle, number>();
  private alpha = 0;
  private running = false;
  /** Positions changed since the last frame. */
  private moved = false;
  /** Something other than the layout changed, so the next frame must draw. */
  private dirty = true;
  private particles: Particle[] = [];
  private nodes: Particle[] = [];
  /** Propositions, best connected first, for placing labels. */
  private ranked: Particle[] = [];
  private byId = new Map<string, Particle>();
  private links: Link[] = [];
  private anchors: { x: number; y: number }[] = [];
  private groups: string[] = [];
  private signature = "";
  private cluster = true;
  private selected: Particle | undefined;
  private hover: Particle | undefined;
  private lit = new Set<Particle>();
  private litLinks = new Set<Link>();
  private matches: Set<string> | null = null;
  private cam: Camera = { x: 0, y: 0, z: 1 };
  private flight: { from: Camera; to: Camera; start: number; ms: number } | undefined;
  private autoFit = true;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private inset = { right: 0, bottom: 0 };
  private frame = 0;
  private theme: "dark" | "light" = "dark";
  private colors = { label: "#ddd", muted: "#999", edge: "#555", accent: "#339cff", bg: "#1c1c1c", ring: "#fff" };
  private widths = new Map<string, number>();
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture:
    | { kind: "pan" | "node"; id: number; startX: number; startY: number; moved: boolean; node?: Particle }
    | { kind: "pinch"; distance: number; z: number; cx: number; cy: number }
    | undefined;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)");
  private observers: { disconnect(): void }[] = [];
  private cleanup: (() => void)[] = [];
  /** Set when the layout is still arranging, for a status line. */
  settling = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private events: {
      select: (id: string | null) => void;
      open?: (id: string) => void;
      settle?: (settling: boolean) => void;
    },
  ) {
    this.ctx = canvas.getContext("2d")!;
    this.readTheme();
    const resize = new ResizeObserver(() => this.measure());
    resize.observe(canvas);
    const theme = new MutationObserver(() => {
      this.readTheme();
      this.request();
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "style"] });
    this.observers.push(resize, theme);
    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      options?: AddEventListenerOptions,
    ) => {
      canvas.addEventListener(type, fn as EventListener, options);
      this.cleanup.push(() => canvas.removeEventListener(type, fn as EventListener));
    };
    on("pointerdown", (e) => this.down(e));
    on("pointermove", (e) => this.move(e));
    on("pointerup", (e) => this.up(e));
    on("pointercancel", (e) => this.up(e, true));
    on("pointerleave", () => {
      if (!this.pointers.size && this.hover) {
        this.hover = undefined;
        this.request();
      }
    });
    on("wheel", (e) => this.wheel(e), { passive: false });
    on("dblclick", (e) => {
      const hit = this.hit(this.point(e), false);
      if (hit) this.focus(hit.id, true);
    });
    on("keydown", (e) => this.key(e));
    this.measure();
  }

  destroy() {
    for (const p of this.particles) if (!isNaN(p.x)) remembered.set(p.id, { x: p.x, y: p.y });
    cancelAnimationFrame(this.frame);
    this.observers.forEach((o) => o.disconnect());
    this.cleanup.forEach((c) => c());
    this.sim?.stop();
    this.worker?.terminate();
  }

  // Data --------------------------------------------------------------------
  setData(input: GraphInput, cluster: boolean) {
    const signature =
      input.nodes.map((n) => n.id + ":" + n.group).join() + "|" + input.chains.map((c) => c.id).join() + "|" + cluster;
    for (const n of input.nodes) {
      const p = this.byId.get(n.id);
      if (p) p.name = n.name;
    }
    this.groups = input.groups;
    if (signature === this.signature) return this.request();
    const initial = !this.signature;
    const clusterChanged = cluster !== this.cluster;
    this.signature = signature;
    this.cluster = cluster;
    const old = this.byId;
    const degree = new Map<string, number>();
    for (const c of input.chains)
      for (const id of [...c.premises, c.conclusion]) degree.set(id, (degree.get(id) || 0) + 1);
    // Small graphs spread out so every label has room; large ones stay compact.
    const spread = clamp(1.9 - Math.log10(Math.max(input.nodes.length, 1)) * 0.45, 1, 1.7);
    // Group anchors on a sunflower spiral, larger groups nearer the middle.
    const counts = new Map<number, number>();
    for (const n of input.nodes) counts.set(n.group, (counts.get(n.group) || 0) + 1);
    const spacing = 26 * spread;
    this.anchors = [];
    let ring = 0;
    for (let g = 0; g < Math.max(1, input.groups.length); g++) {
      const size = Math.sqrt(counts.get(g) || 1) * spacing;
      ring += g === 0 ? 0 : size * 1.25;
      const angle = g * golden;
      const radius = g === 0 ? 0 : Math.sqrt(g) * Math.max(ring / Math.sqrt(g), size * 2.1);
      this.anchors.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }
    this.byId = new Map();
    this.nodes = input.nodes.map((n) => {
      const prev = old.get(n.id) ?? (initial ? remembered.get(n.id) : undefined);
      const d = degree.get(n.id) || 0;
      const p: Particle = {
        id: n.id,
        junction: false,
        name: n.name,
        group: n.group,
        degree: d,
        r: 4 + Math.min(9, Math.sqrt(d) * 1.7),
        x: prev?.x ?? NaN,
        y: prev?.y ?? NaN,
        vx: prev?.vx,
        vy: prev?.vy,
      };
      this.byId.set(n.id, p);
      return p;
    });
    this.links = [];
    const junctions: Particle[] = [];
    for (const c of input.chains) {
      const to = this.byId.get(c.conclusion);
      const from = c.premises.map((id) => this.byId.get(id)).filter((p): p is Particle => !!p && p !== to);
      if (!to || !from.length) continue;
      if (from.length === 1) {
        this.links.push({ source: from[0], target: to, kind: "arrow", chain: c.id });
        continue;
      }
      const id = "j:" + c.id;
      const prev = old.get(id) ?? (initial ? remembered.get(id) : undefined);
      const j: Particle = {
        id,
        junction: true,
        name: "",
        group: to.group,
        degree: from.length + 1,
        r: 2.2,
        x: prev?.x ?? NaN,
        y: prev?.y ?? NaN,
      };
      this.byId.set(id, j);
      junctions.push(j);
      for (const p of from) this.links.push({ source: p, target: j, kind: "premise", chain: c.id });
      this.links.push({ source: j, target: to, kind: "joint", chain: c.id });
    }
    // New nodes start near a placed neighbour or their group's anchor.
    const neighbours = new Map<Particle, Particle[]>();
    const link = (a: Particle, b: Particle) => {
      const list = neighbours.get(a);
      if (list) list.push(b);
      else neighbours.set(a, [b]);
    };
    for (const l of this.links) {
      link(l.source, l.target);
      link(l.target, l.source);
    }
    let seeded = 0;
    let placed = 0;
    for (const p of [...this.nodes, ...junctions]) {
      if (!isNaN(p.x) && !clusterChanged) {
        placed++;
        continue;
      }
      const near = neighbours.get(p)?.find((q) => !isNaN(q.x) && q !== p);
      const jitter = () => (Math.random() - 0.5) * 30;
      if (near && !clusterChanged) {
        p.x = near.x + jitter();
        p.y = near.y + jitter();
      } else {
        const a = this.cluster ? this.anchors[p.group] || this.anchors[0] : { x: 0, y: 0 };
        const k = seeded++;
        const radius = Math.sqrt(k + 0.5) * (this.cluster ? 9 : 14) * spread;
        p.x = a.x + Math.cos(k * golden) * radius + jitter() * 0.1;
        p.y = a.y + Math.sin(k * golden) * radius + jitter() * 0.1;
      }
    }
    this.particles = [...this.nodes, ...junctions];
    this.ranked = [...this.nodes].sort((a, b) => b.degree - a.degree);
    // Reopening the view with every position known only needs a gentle settle.
    const known = initial && placed === this.particles.length && this.particles.length > 0;
    this.layout({
      anchors: this.anchors,
      cluster: this.cluster,
      spread,
      alpha: known ? 0.05 : initial || clusterChanged ? 1 : 0.35,
    });
    if (initial || clusterChanged) this.autoFit = true;
    if (known) this.cam = this.fitted();
    if (this.selected) this.select(this.byId.get(this.selected.id), false);
    this.setSettling(true);
    this.request();
  }

  // Layout ------------------------------------------------------------------
  private layout(options: LayoutOptions) {
    this.sim?.stop();
    this.sim = undefined;
    this.layoutOptions = options;
    this.alpha = options.alpha;
    this.running = true;
    if (this.nodes.length >= WORKER_FROM && this.startWorker(options)) return;
    this.generation++;
    this.post({ type: "stop" });
    this.sim = simulate(this.particles, this.links, options);
  }
  private startWorker(options: LayoutOptions) {
    if (!this.worker)
      try {
        this.worker = new LayoutWorker({ name: "Graph layout" });
        this.worker.onmessage = (e: MessageEvent<FromWorker>) => this.positions(e.data);
        // Without workers (say, a stricter content policy) lay out on the page.
        this.worker.onerror = (e) => {
          e.preventDefault();
          this.worker?.terminate();
          this.worker = undefined;
          this.generation++;
          if (this.layoutOptions && this.running && !this.sim)
            this.sim = simulate(this.particles, this.links, { ...this.layoutOptions, alpha: Math.max(this.alpha, 0.3) });
          this.request();
        };
      } catch {
        this.worker = undefined;
        return false;
      }
    this.index = new Map(this.particles.map((p, i) => [p, i]));
    const message: ToWorker = {
      type: "start",
      generation: ++this.generation,
      nodes: this.particles.map(({ r, group, junction, degree, x, y }) => ({ r, group, junction, degree, x, y })),
      links: this.links.map((l) => ({ source: this.index.get(l.source)!, target: this.index.get(l.target)!, kind: l.kind })),
      options,
    };
    this.worker.postMessage(message);
    return true;
  }
  private positions(m: FromWorker) {
    if (m.generation !== this.generation) return;
    const ps = this.particles;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      // A dragged proposition stays under the pointer.
      if (p.fx != null) continue;
      p.x = m.positions[i * 2];
      p.y = m.positions[i * 2 + 1];
    }
    this.alpha = m.alpha;
    this.running = m.running;
    this.moved = true;
    this.request(true);
  }
  private pin(p: Particle, x: number, y: number) {
    p.fx = p.x = x;
    p.fy = p.y = y;
    this.running = true;
    if (this.sim) {
      if (this.sim.alphaTarget() === 0) this.sim.alphaTarget(0.15);
    } else this.post({ type: "pin", index: this.index.get(p) ?? -1, x, y });
  }
  private unpin(p: Particle) {
    p.fx = p.fy = null;
    if (this.sim) this.sim.alphaTarget(0);
    else this.post({ type: "unpin", index: this.index.get(p) ?? -1 });
  }
  private post(message: ToWorker) {
    this.worker?.postMessage(message);
  }

  setMatches(ids: Set<string> | null) {
    this.matches = ids;
    this.request();
  }
  /** Highlights a proposition and the chains it takes part in. */
  setSelected(id: string | null) {
    this.select(id ? this.byId.get(id) : undefined, false);
  }
  private select(p: Particle | undefined, notify = true) {
    this.selected = p && !p.junction ? p : undefined;
    this.lit = new Set();
    this.litLinks = new Set();
    if (this.selected) {
      const chains = new Set(
        this.links.filter((l) => l.source === this.selected || l.target === this.selected).map((l) => l.chain),
      );
      for (const l of this.links)
        if (chains.has(l.chain)) {
          this.litLinks.add(l);
          this.lit.add(l.source);
          this.lit.add(l.target);
        }
      this.lit.add(this.selected);
    }
    if (notify) this.events.select(this.selected?.id ?? null);
    this.request();
  }
  has(id: string) {
    return this.byId.has(id);
  }
  /** Leaves room for panels drawn over the canvas when centring. */
  setInset(inset: { right: number; bottom: number }) {
    this.inset = inset;
  }

  // Camera ------------------------------------------------------------------
  private view() {
    return { w: this.w - this.inset.right, h: this.h - this.inset.bottom };
  }
  private bounds() {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const p of this.nodes) {
      x0 = Math.min(x0, p.x - p.r);
      y0 = Math.min(y0, p.y - p.r);
      x1 = Math.max(x1, p.x + p.r);
      y1 = Math.max(y1, p.y + p.r);
    }
    return { x0, y0, x1, y1 };
  }
  private fitted(): Camera {
    const { w, h } = this.view();
    if (!this.nodes.length) return { x: w / 2, y: h / 2, z: 1 };
    const b = this.bounds();
    const pad = Math.min(72, w * 0.08);
    let z = clamp(Math.min((w - pad * 2) / (b.x1 - b.x0 || 1), (h - pad * 2) / (b.y1 - b.y0 || 1)), 0.03, 2.2);
    let cx = ((b.x0 + b.x1) / 2) * z,
      cy = ((b.y0 + b.y1) / 2) * z;
    // Names show from a zoom of 0.55 and don't scale: leave room for the
    // outermost ones too, so none is cut off at the edge of a phone.
    if (z >= 0.55 && this.nodes.length <= 400)
      for (let i = 0; i < 6; i++) {
        let x0 = Infinity,
          x1 = -Infinity,
          y0 = Infinity,
          y1 = -Infinity;
        for (const p of this.nodes) {
          const r = screenRadius(p, z),
            half = Math.max(r, this.nameWidth(p) / 2 + 2);
          x0 = Math.min(x0, p.x * z - half);
          x1 = Math.max(x1, p.x * z + half);
          y0 = Math.min(y0, p.y * z - r);
          y1 = Math.max(y1, p.y * z + r + 20);
        }
        cx = (x0 + x1) / 2;
        cy = (y0 + y1) / 2;
        const f = Math.min((w - pad * 2) / (x1 - x0 || 1), (h - pad * 2) / (y1 - y0 || 1));
        if (f >= 0.98 || z <= 0.55) break;
        z = Math.max(0.55, z * f);
      }
    return { x: w / 2 - cx, y: h / 2 - cy, z };
  }
  /** A proposition's name as drawn at a typical size, for fitting. */
  private nameWidth(p: Particle) {
    const text = truncate(p.name);
    let width = this.widths.get("fit" + text);
    if (width === undefined) {
      this.ctx.font = "500 12.5px 'Inter Variable', Inter, system-ui, sans-serif";
      width = this.ctx.measureText(text).width;
      this.widths.set("fit" + text, width);
    }
    return width;
  }
  fit(animate = true) {
    this.autoFit = true;
    this.fly(this.fitted(), animate ? 420 : 0);
  }
  zoomBy(factor: number) {
    const { w, h } = this.view();
    this.autoFit = false;
    const z = clamp(this.cam.z * factor, 0.03, 8);
    const to = { z, x: w / 2 - ((w / 2 - this.cam.x) / this.cam.z) * z, y: h / 2 - ((h / 2 - this.cam.y) / this.cam.z) * z };
    this.fly(to, 220);
  }
  /** Moves a proposition into view, zooming in enough to read it. */
  focus(id: string, closer = false) {
    const p = this.byId.get(id);
    if (!p || isNaN(p.x)) return false;
    const { w, h } = this.view();
    this.autoFit = false;
    const z = clamp(Math.max(this.cam.z, closer ? 1.6 : 1.05), 0.03, 8);
    this.fly({ z, x: w / 2 - p.x * z, y: h / 2 - p.y * z }, 520);
    return true;
  }
  /** Pans just enough to bring a proposition out from under a panel. */
  reveal(id: string) {
    const p = this.byId.get(id);
    if (!p || isNaN(p.x)) return;
    const { w, h } = this.view();
    const x = p.x * this.cam.z + this.cam.x,
      y = p.y * this.cam.z + this.cam.y;
    const pad = 48;
    const dx = x < pad ? pad - x : x > w - pad ? w - pad - x : 0,
      dy = y < pad ? pad - y : y > h - pad ? h - pad - y : 0;
    if (dx || dy) {
      this.autoFit = false;
      this.fly({ ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy }, 320);
    }
  }
  private fly(to: Camera, ms: number) {
    if (!ms || this.reduced.matches) {
      this.flight = undefined;
      this.cam = to;
    } else this.flight = { from: { ...this.cam }, to, start: performance.now(), ms };
    this.request();
  }

  // Frame loop --------------------------------------------------------------
  /** Asks for a frame; `layout` marks one that only the layout needs. */
  private request(layout = false) {
    if (!layout) this.dirty = true;
    if (!this.frame) this.frame = requestAnimationFrame((t) => this.tick(t));
  }
  private setSettling(value: boolean) {
    if (this.settling === value) return;
    this.settling = value;
    this.events.settle?.(value);
  }
  private tick(now: number) {
    this.frame = 0;
    let again = false;
    const sim = this.sim;
    if (sim && (sim.alpha() > sim.alphaMin() || sim.alphaTarget() > 0)) {
      const start = performance.now();
      const budget = this.reduced.matches ? 14 : 9;
      let ticks = 0;
      do {
        sim.tick();
        ticks++;
      } while (
        ticks < (this.nodes.length < 400 ? 2 : 40) &&
        performance.now() - start < budget &&
        sim.alpha() > sim.alphaMin()
      );
      this.alpha = sim.alpha();
      this.moved = true;
      again = true;
    } else if (sim) this.running = false;
    if (this.moved) {
      this.moved = false;
      if (this.autoFit && !this.flight) this.cam = this.fitted();
    }
    this.setSettling(this.running);
    if (this.flight) {
      const t = clamp((now - this.flight.start) / this.flight.ms, 0, 1);
      const k = ease(t);
      const { from, to } = this.flight;
      // Zoom in log space so the motion feels even.
      const z = Math.exp(Math.log(from.z) + (Math.log(to.z) - Math.log(from.z)) * k);
      const s = (z - from.z) / (to.z - from.z || 1);
      const f = from.z === to.z ? k : s;
      this.cam = { z, x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f };
      if (t >= 1) {
        this.cam = to;
        this.flight = undefined;
      } else again = true;
      this.dirty = true;
    }
    // With reduced motion, show the layout once it has mostly settled.
    if (this.dirty || !this.reduced.matches || this.alpha < 0.06 || !this.running) {
      this.dirty = false;
      this.draw();
    }
    if (again) this.request(!this.flight);
  }

  private readTheme() {
    const style = getComputedStyle(this.canvas);
    const v = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
    this.theme = document.documentElement.dataset.theme === "light" ? "light" : "dark";
    this.colors = {
      label: v("--g-label", "#dcdcdc"),
      muted: v("--g-muted", "#9a9a9a"),
      edge: v("--g-edge", "#5a5a5a"),
      accent: v("--accent", "#339cff"),
      bg: v("--g-bg", "#1c1c1c"),
      ring: v("--g-ring", "#ffffff"),
    };
  }
  private measure() {
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight,
      dpr = Math.min(2.5, devicePixelRatio || 1);
    if (!w || !h || (w === this.w && h === this.h && dpr === this.dpr)) return;
    const first = this.w === 1;
    this.cam.x += (w - this.w) / 2;
    this.cam.y += (h - this.h) / 2;
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    if (this.autoFit || first) this.cam = this.fitted();
    // Resizing clears the bitmap: repaint now rather than show a blank frame.
    this.draw();
  }

  private draw() {
    const { ctx, cam, colors } = this;
    const { x: tx, y: ty, z } = cam;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (!this.nodes.length) return;
    const margin = 40;
    const x0 = (-margin - tx) / z,
      y0 = (-margin - ty) / z,
      x1 = (this.w + margin - tx) / z,
      y1 = (this.h + margin - ty) / z;
    const inView = (p: Particle) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
    const focus = this.selected || this.hover;
    const dimming = !!this.selected || !!this.matches;
    const radius = (p: Particle) => screenRadius(p, z);
    const arrows = z > 0.3;
    const head = clamp(5 * Math.sqrt(z), 3, 7);

    // Edges: one path for ordinary edges, one for highlighted ones.
    const plain = new Path2D(),
      plainHeads = new Path2D(),
      bright = new Path2D(),
      brightHeads = new Path2D();
    const hoverLinks = new Set<Link>();
    if (this.hover && this.hover !== this.selected)
      for (const l of this.links) if (l.source === this.hover || l.target === this.hover) hoverLinks.add(l);
    let edges = 0;
    for (const l of this.links) {
      const a = l.source,
        b = l.target;
      if (Math.max(a.x, b.x) < x0 || Math.min(a.x, b.x) > x1 || Math.max(a.y, b.y) < y0 || Math.min(a.y, b.y) > y1)
        continue;
      const ax = a.x * z + tx,
        ay = a.y * z + ty,
        bx = b.x * z + tx,
        by = b.y * z + ty;
      const len = Math.hypot(bx - ax, by - ay);
      const ra = radius(a) + (a.junction ? 0 : 1.5),
        rb = radius(b) + (b.junction ? 0 : 1.5);
      if (len <= ra + rb) continue;
      const dx = (bx - ax) / len,
        dy = (by - ay) / len;
      const lit = this.litLinks.has(l) || hoverLinks.has(l);
      const path = lit ? bright : plain;
      edges++;
      const sx = ax + dx * ra,
        sy = ay + dy * ra,
        ex = bx - dx * rb,
        ey = by - dy * rb;
      path.moveTo(sx, sy);
      const tipped = l.kind !== "premise" && (arrows || lit) && len - ra - rb > head * 2;
      if (tipped) {
        path.lineTo(ex - dx * head * 0.8, ey - dy * head * 0.8);
        const tips = lit ? brightHeads : plainHeads;
        tips.moveTo(ex, ey);
        tips.lineTo(ex - dx * head * 1.6 - dy * head * 0.75, ey - dy * head * 1.6 + dx * head * 0.75);
        tips.lineTo(ex - dx * head * 1.6 + dy * head * 0.75, ey - dy * head * 1.6 - dx * head * 0.75);
        tips.closePath();
      } else path.lineTo(ex, ey);
    }
    ctx.lineCap = "round";
    // Strokes of at most one device pixel take the renderer's fast path, which
    // matters with thousands of edges in view; thicken them as you zoom in.
    const device = clamp(z, 0.6, 1.3) * this.dpr;
    const thin = edges > 3000 ? 1 : 1 + (device - 1) * clamp((z - 0.6) / 0.4, 0, 1);
    ctx.lineWidth = Math.min(device, thin) / this.dpr;
    ctx.strokeStyle = colors.edge;
    ctx.fillStyle = colors.edge;
    ctx.globalAlpha = dimming ? 0.22 : 0.9;
    ctx.stroke(plain);
    ctx.fill(plainHeads);
    ctx.globalAlpha = 1;
    ctx.lineWidth = clamp(1.6 * Math.sqrt(z), 1.2, 2.2);
    ctx.strokeStyle = colors.accent;
    ctx.fillStyle = colors.accent;
    ctx.stroke(bright);
    ctx.fill(brightHeads);

    // Junctions and propositions, batched by colour and emphasis.
    const batches = new Map<string, Path2D>();
    const add = (key: string, p: Particle) => {
      let path = batches.get(key);
      if (!path) batches.set(key, (path = new Path2D()));
      const x = p.x * z + tx,
        y = p.y * z + ty,
        r = radius(p);
      path.moveTo(x + r, y);
      path.arc(x, y, r, 0, Math.PI * 2);
    };
    const strong = (p: Particle) =>
      this.selected ? this.lit.has(p) : this.matches ? this.matches.has(p.id) || p === this.hover : true;
    for (const p of this.particles) {
      if (!inView(p) || (p.junction && !arrows && !this.lit.has(p))) continue;
      const on = strong(p) || (p.junction && !this.selected && !this.matches);
      const color = p.junction ? (this.litLinks.size && this.lit.has(p) ? colors.accent : colors.edge) : groupColor(p.group, this.theme);
      add((on ? "1" : "0") + color, p);
    }
    for (const [key, path] of [...batches].sort((a, b) => a[0].localeCompare(b[0]))) {
      ctx.globalAlpha = key[0] === "1" ? 1 : 0.18;
      ctx.fillStyle = key.slice(1);
      ctx.fill(path);
    }
    ctx.globalAlpha = 1;
    if (focus && inView(focus)) {
      const x = focus.x * z + tx,
        y = focus.y * z + ty,
        r = radius(focus);
      ctx.lineWidth = 2;
      ctx.strokeStyle = focus === this.selected ? colors.ring : colors.label;
      ctx.beginPath();
      ctx.arc(x, y, r + 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Labels never overlap: a grid of the screen space already taken.
    const cell = 48;
    const taken = new Map<number, { x0: number; y0: number; x1: number; y1: number }[]>();
    const fits = (b: { x0: number; y0: number; x1: number; y1: number }) => {
      for (let gx = Math.floor(b.x0 / cell); gx <= Math.floor(b.x1 / cell); gx++)
        for (let gy = Math.floor(b.y0 / cell); gy <= Math.floor(b.y1 / cell); gy++)
          for (const o of taken.get(gx * 100003 + gy) || [])
            if (b.x0 < o.x1 && b.x1 > o.x0 && b.y0 < o.y1 && b.y1 > o.y0) return false;
      return true;
    };
    const claim = (b: { x0: number; y0: number; x1: number; y1: number }) => {
      for (let gx = Math.floor(b.x0 / cell); gx <= Math.floor(b.x1 / cell); gx++)
        for (let gy = Math.floor(b.y0 / cell); gy <= Math.floor(b.y1 / cell); gy++) {
          const k = gx * 100003 + gy;
          const list = taken.get(k);
          if (list) list.push(b);
          else taken.set(k, [b]);
        }
    };
    const textWidth = (key: string, text: string) => {
      let width = this.widths.get(key);
      if (width === undefined) {
        width = ctx.measureText(text).width;
        if (this.widths.size > 20000) this.widths.clear();
        this.widths.set(key, width);
      }
      return width;
    };

    // Group names above each cluster's core when zoomed out, largest first.
    if (this.cluster && this.groups.length > 1 && z < 1.4) {
      const sums = this.groups.map(() => ({ x: 0, y: 0, n: 0, d: 0 }));
      for (const p of this.nodes) {
        const s = sums[p.group];
        if (!s) continue;
        s.x += p.x;
        s.y += p.y;
        s.n++;
      }
      for (const p of this.nodes) {
        const s = sums[p.group];
        if (s?.n) s.d += Math.hypot(p.x - s.x / s.n, p.y - s.y / s.n);
      }
      ctx.font = "600 13px 'Inter Variable', Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.globalAlpha = dimming ? 0.35 : clamp(1.6 - z, 0.45, 0.85);
      sums.forEach((s, g) => {
        if (s.n < 3) return;
        // Mean distance from the centre is about two thirds of a disc's
        // radius, and stray propositions barely move it.
        const x = (s.x / s.n) * z + tx,
          y = (s.y / s.n - (s.d / s.n) * 1.45) * z + ty - 6;
        if (x < -100 || x > this.w + 100 || y < -20 || y > this.h + 40) return;
        const text = truncate(this.groups[g]);
        const width = textWidth("group" + text, text);
        const box = { x0: x - width / 2 - 4, y0: y - 17, x1: x + width / 2 + 4, y1: y + 2 };
        if (!fits(box)) return;
        claim(box);
        ctx.fillStyle = groupColor(g, this.theme);
        ctx.fillText(text, x, y);
      });
      ctx.globalAlpha = 1;
    }

    // Labels: most important first, skipping any that would overlap.
    const size = clamp(11 + Math.log2(Math.max(z, 0.5)) * 1.5, 11, 14);
    ctx.font = "500 " + size + "px 'Inter Variable', Inter, system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    const show = z >= 0.55;
    const priority: Particle[] = [];
    if (this.selected) priority.push(this.selected);
    if (this.hover && this.hover !== this.selected) priority.push(this.hover);
    if (this.selected) for (const p of this.lit) if (!p.junction && p !== this.selected) priority.push(p);
    if (this.matches) for (const id of this.matches) {
      const p = this.byId.get(id);
      if (p && priority.length < 60) priority.push(p);
    }
    const rest = show ? this.ranked.filter(inView) : [];
    // Propositions are obstacles too, so labels don't cover them.
    if (rest.length < 4000)
      for (const p of rest) {
        const x = p.x * z + tx,
          y = p.y * z + ty,
          r = radius(p);
        claim({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });
      }
    const seen = new Set<Particle>();
    let drawn = 0;
    ctx.lineJoin = "round";
    ctx.lineWidth = 3;
    ctx.strokeStyle = colors.bg;
    for (const p of [...priority, ...rest]) {
      if (seen.has(p) || drawn > 350) continue;
      seen.add(p);
      if (!inView(p)) continue;
      const important = p === this.selected || p === this.hover || this.lit.has(p) || !!this.matches?.has(p.id);
      const text = truncate(p.name);
      const key = size + text;
      const width = textWidth(key, text);
      const x = p.x * z + tx,
        cy = p.y * z + ty,
        r = radius(p);
      // Below the proposition if there's room, else above, right or left.
      const below = { x0: x - width / 2 - 3, y0: cy + r + 3, x1: x + width / 2 + 3, y1: cy + r + 6 + size };
      const above = { x0: below.x0, y0: cy - r - 6 - size, x1: below.x1, y1: cy - r - 3 };
      const right = { x0: x + r + 3, y0: cy - size / 2 - 1.5, x1: x + r + 9 + width, y1: cy + size / 2 + 1.5 };
      const left = { x0: x - r - 9 - width, y0: right.y0, x1: x - r - 3, y1: right.y1 };
      const sides = [right.x1 <= this.w ? right : null, left.x0 >= 0 ? left : null];
      const box =
        [below, above, ...sides].find((b) => b && fits(b)) ?? (p === this.selected || p === this.hover ? below : null);
      if (!box) continue;
      claim(box);
      drawn++;
      ctx.globalAlpha = dimming && !important ? 0.3 : important || !show ? 1 : clamp((z - 0.55) * 4, 0, 1);
      ctx.fillStyle = important || !dimming ? colors.label : colors.muted;
      ctx.strokeText(text, box.x0 + 3, box.y0 + 1.5);
      ctx.fillText(text, box.x0 + 3, box.y0 + 1.5);
    }
    ctx.globalAlpha = 1;
  }

  // Input -------------------------------------------------------------------
  private point(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  private hit(pt: { x: number; y: number }, touch: boolean) {
    const { x: tx, y: ty, z } = this.cam;
    let best: Particle | undefined,
      bestD = Infinity;
    for (const p of this.nodes) {
      const r = screenRadius(p, z);
      const d = Math.hypot(p.x * z + tx - pt.x, p.y * z + ty - pt.y);
      if (d <= r + (touch ? 12 : 5) && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    return best;
  }
  private world(pt: { x: number; y: number }) {
    return { x: (pt.x - this.cam.x) / this.cam.z, y: (pt.y - this.cam.y) / this.cam.z };
  }
  private down(e: PointerEvent) {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    this.canvas.setPointerCapture(e.pointerId);
    const pt = this.point(e);
    this.pointers.set(e.pointerId, pt);
    this.flight = undefined;
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.release();
      this.gesture = {
        kind: "pinch",
        distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        z: this.cam.z,
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
      };
      return;
    }
    const node = this.hit(pt, e.pointerType !== "mouse");
    this.gesture = { kind: node ? "node" : "pan", id: e.pointerId, startX: pt.x, startY: pt.y, moved: false, node };
  }
  private move(e: PointerEvent) {
    const pt = this.point(e);
    const prev = this.pointers.get(e.pointerId);
    if (!prev) {
      if (e.pointerType === "mouse") {
        const hover = this.hit(pt, false);
        if (hover !== this.hover) {
          this.hover = hover;
          this.canvas.style.cursor = hover ? "pointer" : "grab";
          this.request();
        }
      }
      return;
    }
    this.pointers.set(e.pointerId, pt);
    const g = this.gesture;
    if (!g) return;
    if (g.kind === "pinch") {
      const [a, b] = [...this.pointers.values()];
      if (!a || !b) return;
      const z = clamp((g.z * Math.hypot(a.x - b.x, a.y - b.y)) / g.distance, 0.03, 8);
      const cx = (a.x + b.x) / 2,
        cy = (a.y + b.y) / 2;
      const w = this.world({ x: g.cx, y: g.cy });
      this.cam = { z, x: cx - w.x * z, y: cy - w.y * z };
      g.cx = cx;
      g.cy = cy;
      g.z = z;
      g.distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      this.autoFit = false;
      this.request();
      return;
    }
    if (!g.moved && Math.hypot(pt.x - g.startX, pt.y - g.startY) < (e.pointerType === "mouse" ? 3 : 8)) return;
    g.moved = true;
    this.autoFit = false;
    if (g.kind === "node" && g.node) {
      const w = this.world(pt);
      this.pin(g.node, w.x, w.y);
      this.canvas.style.cursor = "grabbing";
    } else {
      this.cam = { ...this.cam, x: this.cam.x + pt.x - prev.x, y: this.cam.y + pt.y - prev.y };
      this.canvas.style.cursor = "grabbing";
    }
    this.request();
  }
  private release() {
    const g = this.gesture;
    if (g?.kind === "node" && g.node) this.unpin(g.node);
  }
  private up(e: PointerEvent, cancelled = false) {
    const g = this.gesture;
    this.pointers.delete(e.pointerId);
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (!g) return;
    if (g.kind === "pinch") {
      if (this.pointers.size === 0) this.gesture = undefined;
      return;
    }
    if (g.id !== e.pointerId) return;
    this.release();
    this.gesture = undefined;
    this.canvas.style.cursor = this.hover ? "pointer" : "grab";
    if (cancelled || g.moved) return;
    this.select(g.node);
  }
  private wheel(e: WheelEvent) {
    e.preventDefault();
    const pt = this.point(e);
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
    const factor = Math.exp(-delta * (e.ctrlKey ? 0.01 : 0.0016));
    const z = clamp(this.cam.z * factor, 0.03, 8);
    const w = this.world(pt);
    this.flight = undefined;
    this.autoFit = false;
    this.cam = { z, x: pt.x - w.x * z, y: pt.y - w.y * z };
    this.request();
  }
  private key(e: KeyboardEvent) {
    const step = 60;
    const pan = (dx: number, dy: number) => {
      this.autoFit = false;
      this.fly({ ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy }, 120);
    };
    if (e.key === "+" || e.key === "=") this.zoomBy(1.3);
    else if (e.key === "-" || e.key === "_") this.zoomBy(1 / 1.3);
    else if (e.key === "0") this.fit();
    else if (e.key === "ArrowLeft") pan(step, 0);
    else if (e.key === "ArrowRight") pan(-step, 0);
    else if (e.key === "ArrowUp") pan(0, step);
    else if (e.key === "ArrowDown") pan(0, -step);
    else if (e.key === "Escape" && this.selected) this.select(undefined);
    else return;
    e.preventDefault();
  }
}
