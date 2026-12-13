import { graphTrace } from "./ui/trace";
import { MapControls } from "./ui/Workspace";
import { preferences as scopedStorage } from "./account";
import {
  useId,
  useRef,
  useEffect,
  useState,
  useMemo,
  useDeferredValue,
} from "react";
import {
  forceX,
  forceY,
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCollide,
  type SimulationNodeDatum,
} from "d3-force";
import {
  List,
  Settings,
  Maximize,
  WandSparkles,
  Minus,
  RotateCcw,
  X,
  ChevronDown,
  Plus,
  Play,
  Pause,
  Square,
  ArrowUp,
} from "lucide-react";
import { Dialog, ContextMenu as Menu } from "radix-ui";
import { Vault, title, links, resolve, props, folder } from "./vault";
import "./graph.css";
import { attachmentType } from "./attachment.mjs";
import { runSearch } from "./search";

type Action = [string, () => void, string?];
type GraphProps = {
  v: Vault;
  id: string;
  open: (k: string) => void;
  follow?: (name: string, tag?: boolean) => void;
  pinAction?: Action;
  fileActions?: (key: string) => Action[];
  vaultKey?: string;
  local?: boolean;
  mini?: boolean;
  instanceId?: string;
  created?: Record<string, number>;
  attachments?: string[];
};
type Group = { query: string; color: string };
const forceValue = (position: number) => (100 ** position - 1) / 99;
const forcePosition = (value: number) => Math.log10(1 + 99 * value) / 2;
const defaults = {
  search: "",
  local: false,
  depth: 1,
  incoming: true,
  outgoing: true,
  neighbors: false,
  tags: false,
  attachments: false,
  existing: false,
  orphans: true,
  groups: [] as Group[],
  folders: false,
  size: 1,
  fade: 0,
  arrows: false,
  thickness: 1,
  center: forcePosition(0.2),
  repel: 10,
  link: 1,
  distance: 250,
};
type SettingsState = typeof defaults;
type Item = {
  depth?: number;
  key: string;
  kind: "note" | "missing" | "tag" | "attachment";
  tags: string[];
  time: number;
};
type Network = { error?: string; items: Item[]; edges: [string, string][] };
type Particle = SimulationNodeDatum &
  Item & {
    x: number;
    y: number;
    r: number;
    rank: number;
    birth?: number;
    growth: number;
    isolated: boolean;
    label: string;
    color?: string;
  };
type Edge = { source: Particle; target: Particle };
const palette = [
  "#e07b77",
  "#ecae68",
  "#a4c97c",
  "#62bbad",
  "#73a7e9",
  "#b49ae9",
  "#e695cb",
];
const clamp = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(max, n));
const metadata = (s: string) => {
  const front = s.startsWith("---") ? props(s) : {};
  const clean = s
    .replace(/^\s*(```|~~~)[^\n]*\n[\s\S]*?^\s*\1[^\n]*/gm, " ")
    .replace(/`[^`\n]+`|%%[\s\S]*?%%|<!--[\s\S]*?-->/g, " ");
  const tags = new Set<string>();
  const frontTags = front.tags ?? front.tag ?? [];
  for (const val of Array.isArray(frontTags)
    ? frontTags
    : String(frontTags).split(/[\s,]+/)) {
    if (typeof val === "string" && val.trim())
      tags.add("#" + val.trim().replace(/^#/, ""));
  }
  for (const m of clean.matchAll(/(?:^|[\s(])#([\p{L}\p{M}\d_/-]+)/gu)) {
    if (!/^\d+$/.test(m[1])) tags.add("#" + m[1]);
  }
  const linked = [...new Set(links(s))];
  const tagList = [...tags];
  // Only link, alias and tag changes affect graph topology. Body-only edits
  // still re-run active text filters without reheating the physics simulation.
  const aliases = front.aliases ?? front.alias;
  const signature = JSON.stringify([
    linked,
    tagList,
    (Array.isArray(aliases) ? aliases : [aliases]).filter(
      (a) => typeof a === "string",
    ),
  ]);
  return { s, tags: tagList, links: linked, signature };
};
type IndexCache = {
  notes: Map<string, ReturnType<typeof metadata>>;
  previous?: Network;
  names?: string[];
  created?: GraphProps["created"];
};
const noQuery: Vault = {};
function network(
  v: Vault,
  created: GraphProps["created"],
  cache: IndexCache,
): Network {
  const names = Object.keys(v);
  let invalid =
    !cache.names ||
    cache.names.length !== names.length ||
    cache.created !== created;
  for (const [i, key] of names.entries()) {
    if (cache.names?.[i] !== key) invalid = true;
    if (!/\.md$/i.test(key)) continue;
    const prev = cache.notes.get(key);
    if (prev?.s === v[key]) continue;
    const parsed = metadata(v[key]);
    if (prev?.signature !== parsed.signature) invalid = true;
    cache.notes.set(key, parsed);
  }
  if (!invalid && cache.previous) return cache.previous;
  cache.names = names;
  cache.created = created;
  const map = new Map<string, Item>(),
    edges: [string, string][] = [];
  for (const key of cache.notes.keys())
    if (!(key in v)) cache.notes.delete(key);
  for (const key of names) {
    const md = /\.md$/i.test(key);

    map.set(key, {
      key,
      kind: md ? "note" : "attachment",
      tags: cache.notes.get(key)?.tags || [],
      time: created?.[key] || 0,
    });
  }
  for (const [key, data] of cache.notes) {
    const item = map.get(key)!;
    const destinations = new Set<string>();
    for (const tag of data.tags) {
      const k = "tag:" + tag.toLowerCase();
      if (!map.has(k))
        map.set(k, { key: k, kind: "tag", tags: [tag], time: item.time });
      destinations.add(k);
    }
    for (let n of data.links) {
      n = n.split(/[|#]/)[0].trim().replace(/^<|>$/g, "");
      if (!n || /^[a-z]+:|^\/\//i.test(n)) continue;
      const resolved = resolve(v, n, key);
      if (resolved) {
        if (resolved !== key) destinations.add(resolved);
        continue;
      }
      try {
        n = decodeURIComponent(n);
      } catch {}
      const attachment = !!attachmentType(n) || /\.(svg|bmp)$/i.test(n);
      const k = (attachment ? "asset:" : "missing:") + n;
      if (!map.has(k))
        map.set(k, {
          key: k,
          kind: attachment ? "attachment" : "missing",
          tags: [],
          time: item.time,
        });
      destinations.add(k);
    }
    for (const target of destinations) edges.push([key, target]);
  }
  return (cache.previous = { items: [...map.values()], edges });
}
const display = (n: Item) =>
  n.kind === "tag" ? n.tags[0] : title(n.key.replace(/^(missing|asset):/, ""));
// Use the same query language as Search for graph filters and group colors.
function matcher(query: string, v: Vault) {
  if (!query.trim()) return { test: () => true, error: undefined };
  const { matches, error } = runSearch(v, query);
  const visible = new Set(matches.map((m) => m.path));
  return { test: (n: Item) => visible.has(n.key), error };
}
function filter(
  data: Network,
  o: SettingsState,
  v: Vault,
  root: string,
): Network {
  const { test, error } = matcher(o.search, v);
  const allowed = new Set<string>();
  for (const n of data.items) {
    if (
      (o.local && n.key === root) ||
      (n.kind === "tag"
        ? o.tags
        : n.kind === "attachment"
          ? o.attachments &&
            (!o.existing || !n.key.startsWith("asset:")) &&
            test(n)
          : n.kind === "missing"
            ? !o.existing && test(n)
            : test(n))
    )
      allowed.add(n.key);
  }
  let edges = data.edges.filter(([a, b]) => allowed.has(a) && allowed.has(b));
  // Visit each breadth-first layer once. A tag is a terminal destination,
  // not a bridge to every file that happens to carry the same tag.
  const levels = new Map<string, number>();
  if (o.local) {
    const adjacent = new Map<string, string[]>();
    function add(a: string, b: string) {
      if (a.startsWith("tag:")) return;
      if (!adjacent.has(a)) adjacent.set(a, []);
      adjacent.get(a)!.push(b);
    }
    for (const [a, b] of edges) {
      if (o.outgoing) add(a, b);
      if (o.incoming) add(b, a);
    }
    levels.set(root, 0);
    let frontier = [root];
    for (let depth = 1; depth <= o.depth && frontier.length; depth++) {
      const next: string[] = [];
      for (const k of frontier)
        for (const dst of adjacent.get(k) || [])
          if (!levels.has(dst)) {
            levels.set(dst, depth);
            next.push(dst);
          }
      frontier = next;
    }
    edges = edges.filter(([a, b]) => {
      const from = levels.get(a),
        to = levels.get(b);
      if (from === undefined || to === undefined) return false;
      // Without interlinks show only the directed links that discovered
      // a following layer. Reverse or same-level edges are independent.
      return (
        o.neighbors ||
        (o.outgoing && from + 1 === to) ||
        (o.incoming && !b.startsWith("tag:") && to + 1 === from)
      );
    });
  }
  const linked = new Set(edges.flat());
  const items = data.items.filter(
    (n) =>
      allowed.has(n.key) &&
      (linked.has(n.key) ||
        (o.orphans &&
          (o.local
            ? n.key === root
            : n.kind !== "tag" &&
              !n.key.startsWith("asset:") &&
              n.kind !== "missing"))),
  );
  return {
    error,
    items: o.local
      ? items.map((n) => ({ ...n, depth: levels.get(n.key) }))
      : items,
    edges,
  };
}
function loadSettings(key: string): SettingsState {
  try {
    const saved = JSON.parse(scopedStorage.getItem(key) || "{}");
    const result = { ...defaults };
    for (const k of Object.keys(defaults) as (keyof SettingsState)[]) {
      const val = saved[k];
      if (typeof defaults[k] === typeof val && typeof val !== "object")
        Object.assign(result, { [k]: val });
    }
    if (Array.isArray(saved.groups))
      result.groups = saved.groups.filter(
        (g: Group) =>
          typeof g?.query === "string" && /^#[\da-f]{6}$/i.test(g.color),
      );
    // Earlier previews stored raw strengths. Preserve customised forces,
    // while upgrading unchanged controls to the new defaults.
    if (saved.forceVersion === 2 && saved.center === forcePosition(0.1))
      result.center = defaults.center;
    if (!saved.forceVersion || saved.forceVersion < 2) {
      result.center =
        typeof saved.center === "number" && saved.center !== 1
          ? forcePosition(clamp(saved.center * 0.025, 0, 1))
          : defaults.center;
      result.repel =
        typeof saved.repel === "number" && saved.repel !== 110
          ? Math.cbrt(clamp(saved.repel, 0, 8000))
          : defaults.repel;
      result.link =
        typeof saved.link === "number" && saved.link !== 0.55
          ? forcePosition(clamp(saved.link, 0, 1))
          : defaults.link;
      if (result.distance === 68) result.distance = defaults.distance;
    }
    result.depth = clamp(result.depth, 1, 5);
    return result;
  } catch {
    return defaults;
  }
}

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
      if (i < 0 || measure.measureText(lines[i] + " " + word).width > 300)
        lines.push(word);
      else lines[i] += " " + word;
    }
    const sprite = document.createElement("canvas");
    const lineHeight = Math.ceil(size * 1.16);
    let width = 0;
    for (const line of lines)
      width = Math.max(width, measure.measureText(line).width);
    sprite.width = Math.min(8192, Math.ceil(width + 4) * 2);
    sprite.height = Math.min(8192, lines.length * lineHeight * 2);
    const ink = sprite.getContext("2d")!;
    ink.scale(2, 2);
    ink.textAlign = "center";
    ink.textBaseline = "middle";
    ink.font = font;
    ink.fillStyle = color;
    lines.forEach((line, i) =>
      ink.fillText(line, sprite.width / 4, (i + 0.5) * lineHeight),
    );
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
function engine(
  el: HTMLCanvasElement,
  storage: string,
  activate: (n: Item, tab: boolean) => void,
  hold: (n: Item | undefined) => void,
) {
  const ctx = el.getContext("2d")!,
    reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const springs = forceLink<Particle, Edge>().id((n) => n.key);
  const degreeStrength = springs.strength();
  const charge = forceManyBody<Particle>().distanceMin(30).theta(0.9),
    alignX = forceX<Particle>(),
    alignY = forceY<Particle>();
  const collision = forceCollide<Particle>(60).strength(0.5);
  const sim = forceSimulation<Particle>()
    .force("x", alignX)
    .force("y", alignY)
    .force("link", springs)
    .force("charge", charge)
    .force("collide", collision)
    .velocityDecay(0.4)
    .alphaMin(0.001)
    .alphaDecay(1 - Math.pow(0.001, 1 / 300))
    .stop();
  let nodes: Particle[] = [],
    edges: Edge[] = [],
    ranked: Particle[] = [],
    byKey = new Map<string, Particle>();
  let opt = defaults,
    id = "",
    signature = "",
    limit = Infinity;
  const scaleKey = storage + ":scale";
  const floating = !!el.closest(".mini-graph");
  let startingScale = 1,
    restoredZoom = false;
  try {
    const value = Number(scopedStorage.getItem(scaleKey));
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
    fitAuto = floating && !restoredZoom,
    zoomTarget = startingScale,
    anchorX = 0,
    anchorY = 0;
  let hover: Particle | undefined,
    cursorPoint: { x: number; y: number } | undefined;
  const emphasis = new WeakMap<
    Particle | Edge,
    { bright: number; hot: number }
  >();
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
    if (
      (e as PointerEvent).pointerId === heldPointer ||
      !(e instanceof PointerEvent)
    ) {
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
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const visible = (n: Particle) => n.rank < limit;
  function fit(smooth = false) {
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
      const targetZoom = clamp(
        Math.min((w - 66) / (right - left), (h - 92) / (bottom - top)),
        0.003,
        nodes.length < 14 ? 1.65 : 1.32,
      );
      z = smooth ? z + (targetZoom - z) * 0.16 : targetZoom;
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
    if (
      w === el.clientWidth &&
      h === el.clientHeight &&
      dpr === (window.devicePixelRatio || 1)
    )
      return;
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
  theme.observe(document.body, {
    attributes: true,
    attributeFilter: ["class", "style"],
  });
  function update(data: Network, o: SettingsState, active: string, v: Vault) {
    const sig = JSON.stringify([
      data.items.map((n) => [n.key, n.time, n.depth]),
      o.local ? o.depth : 0,
      data.edges,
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
      if (!initial && !floating) fitAuto = false;
      const previous = initial ? new Map<string, Particle>() : byKey;
      const degree = new Map<string, number>(),
        connected = new Set(data.edges.flat());
      for (const [a, b] of data.edges) {
        degree.set(a, (degree.get(a) ?? 0) + 1);
        degree.set(b, (degree.get(b) ?? 0) + 1);
      }
      nodes = data.items.map((item) => {
        const old = previous.get(item.key);
        const weight =
          item.depth === undefined
            ? (degree.get(item.key) ?? 0)
            : Math.max(0, 30 * (1 - item.depth / o.depth));
        const next: Particle = {
          ...item,
          x: old?.x ?? NaN,
          y: old?.y ?? NaN,
          vx: old?.vx ?? 0,
          vy: old?.vy ?? 0,
          growth: old?.growth ?? 1,
          birth: old?.birth,
          label: display(item),
          r: clamp(3 * Math.sqrt(weight + 1), 8, 30),
          rank: 0,
          isolated: !connected.has(item.key),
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
      const priorLinks = new Map(
        edges.map((e) => [e.source.key + "\0" + e.target.key, e]),
      );
      edges = data.edges.map(([a, b]) => {
        const link = { source: byKey.get(a)!, target: byKey.get(b)! };
        const old = priorLinks.get(a + "\0" + b);
        const state = old && emphasis.get(old);
        if (state) emphasis.set(link, state);
        return link;
      });
      // Seed additions next to the old neighbours that actually link to them,
      // instead of letting D3 put them on an unrelated phyllotaxis ring. Keep
      // the old particles' momentum, then let the link and charge forces
      // distribute the arrivals. A golden-angle offset separates siblings.
      if (previous.size) {
        const origin = new Map<
          Particle,
          { x: number; y: number; count: number }
        >();
        const anchor = (n: Particle, other: Particle) => {
          if (
            previous.has(n.key) &&
            (settingsChanged || !previous.get(n.key)?.isolated || n.isolated)
          )
            return;
          const ref = previous.get(other.key);
          if (!ref) return;
          const sum = origin.get(n) ?? { x: 0, y: 0, count: 0 };
          sum.x += ref.x;
          sum.y += ref.y;
          sum.count++;
          origin.set(n, sum);
        };
        for (const { source, target } of edges) {
          // If two orphans join, keep the linking note in place. Moving
          // both particles to one another's old locations swaps the pair.
          if (!previous.get(target.key)?.isolated || !previous.has(source.key))
            anchor(source, target);
          anchor(target, source);
        }
        let sequence = 0;
        for (const n of nodes) {
          const center = origin.get(n);
          if (!center && previous.has(n.key)) continue;
          const ref = previous.get(id);
          const a =
            sequence++ * 2.399963 +
            ((n.key.length * 31 + n.key.charCodeAt(0)) % 17) * 0.37;
          const offset = clamp(o.distance * 0.2, 11, 26);
          const dx = Math.cos(a),
            dy = Math.sin(a);
          n.x =
            (center ? center.x / center.count : (ref?.x ?? 0)) + dx * offset;
          n.y =
            (center ? center.y / center.count : (ref?.y ?? 0)) + dy * offset;
          if (!reduced.matches) {
            n.vx = dx * 2.5;
            n.vy = dy * 2.5;
            n.birth = 0;
            n.growth = 0.05;
          }
        }
      }
      springs.links([]);
      sim.nodes(nodes);
      springs.links(edges);
      ranked = [...nodes].sort((a, b) => b.r - a.r);
      signature = sig;
      hover = hover && byKey.get(hover.key);
      if (!hover) cursor();
      cancelHold();
      drag = undefined;
      pointers.clear();
    }
    if (forces) {
      charge.strength(-Math.max(1, o.repel ** 3));
      const link = forceValue(o.link);
      springs
        .distance(o.distance)
        .strength(
          (edge, index, links) => link * degreeStrength(edge, index, links),
        );
      const gravity = forceValue(o.center);
      alignX.strength(gravity);
      alignY.strength(gravity);
      sim.alphaTarget(0).alpha(Math.max(initial ? 1 : 0.3, sim.alpha()));
      if (initial) {
        // Pre-settle only the first frame. Live edits advance one tick per frame.
        const deadline = performance.now() + 32;
        for (let i = 0; i < 100 && performance.now() < deadline; i++)
          sim.tick();
        if (
          !restoredZoom &&
          !o.local &&
          w > 260 &&
          nodes.length > 18 &&
          !matchMedia(narrowQuery).matches
        )
          fitAuto = true;
        if (fitAuto) fit();
      }
    }
    const matchers = o.groups
      .filter((g) => g.query.trim())
      .map((g) => ({ color: g.color, test: matcher(g.query, v).test }));
    for (const n of nodes) {
      const tint = matchers.find((g) => g.test(n));
      n.color = tint?.color;
      if (!n.color && o.folders) {
        let hash = 0;
        for (const c of folder(n.key)) hash = (hash * 31 + c.charCodeAt(0)) | 0;
        n.color = palette[Math.abs(hash) % palette.length];
      }
    }
    const chronology = [...nodes].sort(
      (a, b) => (a.time || Infinity) - (b.time || Infinity),
    );
    chronology.forEach((n, i) => (n.rank = i));
    if (changed) trace.rebuild();
    schedule();
  }
  function zoom(scale: number, ax: number, ay: number) {
    x = ax - ((ax - x) * scale) / z;
    y = ay - ((ay - y) * scale) / z;
    z = scale;
  }
  const radius = (n: Particle) =>
    Math.max(0.65, n.r * opt.size * Math.sqrt(z)) * n.growth;
  const px = (n: Particle) => n.x * z + x,
    py = (n: Particle) => n.y * z + y;
  const trace = graphTrace(
    el,
    reduced,
    schedule,
    (key) => {
      const n = byKey.get(key);
      if (n && visible(n)) return { x: px(n), y: py(n), r: radius(n) };
    },
    () => edges.map((e) => [e.source.key, e.target.key]),
  );
  function hit(mx: number, my: number, touch = false) {
    let best = Infinity,
      candidate: Particle | undefined;
    for (const n of nodes) {
      if (!visible(n)) continue;
      const d = Math.hypot(mx - px(n), my - py(n));
      if (
        d <= (touch ? Math.max(21, radius(n) + 7) : Math.max(3, radius(n))) &&
        d < best
      ) {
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
        n.growth = Math.max(
          0.05,
          1 -
            Math.exp(-10 * t) *
              (Math.cos(19 * t) + (10 / 19) * Math.sin(19 * t)),
        );
        schedule();
      }
    if (sim.alpha() > sim.alphaMin() || sim.alphaTarget() > 0) {
      sim.tick();
      if (fitAuto) fit(floating && !reduced.matches);
      schedule();
    }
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
        reduced.matches ||
        Math.abs(z - zoomTarget) < 0.01 * Math.min(z, zoomTarget)
          ? zoomTarget
          : z + (zoomTarget - z) * (1 - Math.pow(0.85, dt));
      zoom(target, anchorX, anchorY);
      schedule();
    }
    // Ease at the same rate on 60 Hz and high-refresh displays. A moving
    // particle can leave a stationary pointer without firing pointerout.
    smoothing = reduced.matches ? 1 : 1 - Math.pow(0.9, dt);
    if (
      !drag &&
      hover &&
      cursorPoint &&
      Math.hypot(px(hover) - cursorPoint.x, py(hover) - cursorPoint.y) >
        radius(hover) + 2 * z
    )
      cursor();
    paint();
  }
  function paint() {
    const style = getComputedStyle(el);
    const token = (name: string) => style.getPropertyValue(name).trim();
    const dark = !document.body.classList.contains("light");
    const text =
      token("--graph-text") ||
      token("--text-normal") ||
      (dark ? "#dadada" : "#222");
    const accent =
      token("--graph-node-focused") ||
      token("--text-accent") ||
      token("--accent") ||
      "#a88bfa";
    const highlight =
      token("--graph-node-highlight") ||
      token("--graph-node-focused") ||
      token("--interactive-accent") ||
      accent;
    const tint =
      token("--graph-line-highlight") ||
      token("--interactive-accent") ||
      accent;
    const ordinary =
      token("--graph-line") ||
      token("--color-base-35") ||
      (dark ? "#3f3f3f" : "#ccc");
    const fill =
      token("--graph-node") ||
      token("--text-muted") ||
      (dark ? "#b3b3b3" : "#777");
    const missing =
      token("--graph-node-unresolved") || token("--text-faint") || "#999";
    const tag =
      token("--graph-node-tag") || token("--color-green") || "#44cf6e";
    const attachment =
      token("--graph-node-attachment") || token("--color-yellow") || "#e0de71";
    const focus = drag?.node || hover;
    const nearby = new Set<Particle>();
    const scale = Math.sqrt(z);
    const blend = (from: string, to: string, f: number) =>
      f === 0 || from === to
        ? from
        : f === 1
          ? to
          : `color-mix(in srgb, ${from}, ${to} ${Math.round(f * 100)}%)`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (focus) nearby.add(focus);
    const arrowOpacity = opt.arrows ? 0.5 * clamp((z - 0.3) * 2, 0, 1) : 0;
    const arrowSize = 2 * Math.sqrt(opt.thickness);
    // Batch common line styles. Clip at circle boundaries rather than
    // allowing edge tint to bleed through dimmed or unresolved nodes.
    ctx.lineWidth = opt.thickness;
    const batches = new Map<
      number,
      { path: Path2D; tips: Path2D; alpha: number; hot: number }
    >();
    for (const e of edges) {
      const a = e.source,
        b = e.target;
      if (!visible(a) || !visible(b)) continue;
      const hot = focus === a || focus === b;
      if (hot) {
        nearby.add(a);
        nearby.add(b);
      }
      const state = tween(e, !focus || hot, hot);
      const ax = px(a),
        ay = py(a),
        bx = px(b),
        by = py(b);
      if (
        Math.max(ax, bx) < 0 ||
        Math.min(ax, bx) > w ||
        Math.max(ay, by) < 0 ||
        Math.min(ay, by) > h
      )
        continue;
      const length = Math.hypot(bx - ax, by - ay);
      const start = radius(a),
        end = radius(b);
      if (length <= start + end) continue;
      const dx = (bx - ax) / length,
        dy = (by - ay) / length;
      const x = bx - dx * end,
        y = by - dy * end;
      const key =
        Math.round(state.bright * 100) * 101 + Math.round(state.hot * 100);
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
      ctx.globalAlpha = b.alpha;
      ctx.strokeStyle = blend(ordinary, tint, b.hot);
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
      const state = tween(n, !focus || nearby.has(n), n === focus);
      const selected = n === focus;
      // Cull labels independently of node circles, in graph coordinates.
      if (
        selected ||
        (labelAlpha * state.bright > 0.001 &&
          u >= -300 * z &&
          u <= w + 300 * z &&
          v >= -200 * z &&
          v <= h)
      )
        labels.push(n);
      else offsets.delete(n);
      if (!selected && (u < -r || v < -r || u > w + r || v > h + r)) continue;
      const color =
        opt.local && n.key === id
          ? accent
          : n.color ||
            (n.kind === "tag"
              ? tag
              : n.kind === "attachment"
                ? attachment
                : n.kind === "missing"
                  ? missing
                  : fill);
      if (opt.local && n.key === id && !focus && nodes.length > 18) {
        ctx.globalAlpha = state.bright;
        const halo = ctx.createRadialGradient(u, v, r, u, v, r * 4.5);
        halo.addColorStop(
          0,
          "color-mix(in srgb, " + accent + " 28%, transparent)",
        );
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
      ctx.fillStyle = blend(color, highlight, state.hot);
      ctx.globalAlpha =
        Math.min(1, n.growth * 1.4) *
        state.bright *
        (n.kind === "missing" && n !== focus && !n.color ? 0.5 : 1);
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
    trace.paint(ctx);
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
    const title = n ? (n.kind === "note" ? n.key : display(n)) : "";
    if (el.title !== title) el.title = title;
    schedule();
  }
  function stopDrag() {
    cancelHold();
    if (drag?.node) {
      drag.node.fx = drag.node.fy = null;
      sim.alphaTarget(0);
    }
    drag = undefined;
  }
  function down(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    const p = point(e);
    if (e.pointerType === "touch" || e.pointerType === "pen")
      e.preventDefault();
    pointers.set(e.pointerId, p);
    vx = vy = 0;
    zoomTarget = z;
    if (pointers.size > 1) {
      stopDrag();
      cursor();
      return;
    }
    const touch = e.pointerType === "touch" || e.pointerType === "pen";
    // Radix supplies the mouse menu. A touch hold is handled here so a pinch
    // or minor hand tremor cannot start a second menu or activate a note.
    const node = hit(p.x, p.y, touch);
    const panOnly = !!(
      touch &&
      node &&
      Math.hypot(px(node) - p.x, py(node) - p.y) >
        Math.max(12, radius(node) + 4)
    );
    cancelHold();
    if (touch)
      holdTimer = window.setTimeout(() => {
        if (
          pointers.size !== 1 ||
          !drag ||
          drag.moving ||
          drag.pointer !== e.pointerId
        )
          return;
        stopDrag();
        cursor();
        heldPointer = e.pointerId;
        hold(node);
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
        Math.hypot(p.x - other.x, p.y - other.y) /
        Math.max(1, Math.hypot(old.x - other.x, old.y - other.y));
      zoom(
        clamp(z * scale, 1 / 128, 8),
        (old.x + other.x) / 2,
        (old.y + other.y) / 2,
      );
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
      n.x = n.fx = (drag.x + drag.dx - x) / z;
      n.y = n.fy = (drag.y + drag.dy - y) / z;
      sim.alphaTarget(0.3).alpha(Math.max(0.3, sim.alpha()));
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
    if (
      d.moving &&
      d.d >= 4 &&
      release &&
      e.timeStamp - d.time < 85 &&
      !reduced.matches
    ) {
      // Keep a fast flick from coasting through the entire split pane.
      const cap = d.touch
        ? Math.min(32, w * 0.065)
        : n
          ? 36
          : Math.min(36, Math.min(w, h) * 0.027);
      const f = Math.min(1, cap / Math.max(1, Math.hypot(d.vx, d.vy)));
      if (n) {
        n.vx = (d.vx * f) / z;
        n.vy = (d.vy * f) / z;
      } else {
        vx = d.vx * f;
        vy = d.vy * f;
      }
    }
    cursorPoint = !d.touch && release ? point(e) : undefined;
    cursor(cursorPoint ? hit(cursorPoint.x, cursorPoint.y) : undefined);
    if (release && n && !d.moving)
      activate(n, e.button === 1 || e.ctrlKey || e.metaKey);
  }
  function leave() {
    cursorPoint = undefined;
    if (!drag) cursor();
  }
  function scale(factor: number, u: number, b: number) {
    fitAuto = false;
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
    const delta =
      e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 800 : 1);
    scale(
      1.5 ** (-delta / 120),
      delta > 0 ? w / 2 : p.x,
      delta > 0 ? h / 2 : p.y,
    );
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const delta = e.shiftKey ? 115 : 38;
    if (e.key === "0") {
      fit();
      return;
    }
    if (e.key === "+" || e.key === "=" || e.key === "-") {
      scale(
        Math.pow(e.shiftKey ? 1.55 : 1.2, e.key === "-" ? -1 : 1),
        w / 2,
        h / 2,
      );
    } else if (e.key === "ArrowLeft") x += delta;
    else if (e.key === "ArrowRight") x -= delta;
    else if (e.key === "ArrowUp") y += delta;
    else if (e.key === "ArrowDown") y -= delta;
    else return;
    fitAuto = false;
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
  window.addEventListener("slate:theme", schedule);
  document.fonts.addEventListener("loadingdone", schedule);
  // Persist only the zoom, independently for each graph. Fit is an explicit action.
  function saveZoom() {
    if (floating && fitAuto) {
      if (restoredZoom) {
        try { scopedStorage.removeItem(scaleKey); } catch {}
        restoredZoom = false;
        startingScale = 0;
      }
      return;
    }
    if ((fitAuto && !restoredZoom) || startingScale === zoomTarget) return;
    try {
      scopedStorage.setItem(scaleKey, String(zoomTarget));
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
    show(count: number) {
      limit = count;
      schedule();
    },
    dispose() {
      trace.dispose();
      window.clearTimeout(saveTimer);
      window.removeEventListener("pagehide", saveZoom);
      saveZoom();
      stopDrag();
      pointers.clear();
      ro.disconnect();
      theme.disconnect();
      sim.stop();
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
      window.removeEventListener("slate:theme", schedule);
      document.fonts.removeEventListener("loadingdone", schedule);
    },
  };
}

const narrowQuery =
  "(max-width:760px), (max-width:960px) and (max-height:520px)";

function useCompactGraph() {
  const [compact, change] = useState(() => matchMedia(narrowQuery).matches);
  useEffect(() => {
    const mq = matchMedia(narrowQuery);
    const update = () => change(mq.matches);
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return compact;
}
// The portal keeps action sheets above the app's tab strip and bottom navigation.
// Keep the grab affordance separate from the body so scrolling and slider drags
// never dismiss the sheet.
function MobileSheet({
  title,
  close,
  children,
  kind,
}: {
  title?: string;
  close: () => void;
  children: React.ReactNode;
  kind: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const offset = useRef<{ y: number; time: number; pointer: number } | null>(
    null,
  );
  useEffect(() => {
    const viewport = window.visualViewport;
    function place() {
      const el = box.current;
      if (!el || !viewport) return;
      el.style.setProperty("--graph-vh", viewport.height + "px");
      el.style.setProperty(
        "--graph-bottom",
        Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + "px",
      );
    }
    place();
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, []);
  function end(e: React.PointerEvent) {
    const drag = offset.current;
    if (!drag || drag.pointer !== e.pointerId) return;
    const dy = e.clientY - drag.y;
    offset.current = null;
    if (box.current) box.current.style.removeProperty("transform");
    if (
      e.type === "pointerup" &&
      (dy > 82 || (dy > 38 && dy / (e.timeStamp - drag.time) > 0.55))
    )
      close();
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="graph-scrim" />
        <Dialog.Content
          ref={box}
          className={"graph-sheet sheet-" + kind}
          aria-describedby={undefined}
          onKeyDown={(e) => e.stopPropagation()}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.target as HTMLElement).focus({ preventScroll: true });
          }}
        >
          <div
            className="graph-grip"
            aria-hidden="true"
            onPointerDown={(e) => {
              if (offset.current) return;
              offset.current = {
                y: e.clientY,
                time: e.timeStamp,
                pointer: e.pointerId,
              };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (box.current && offset.current?.pointer === e.pointerId)
                box.current.style.transform =
                  "translateY(" +
                  Math.max(0, e.clientY - offset.current.y) +
                  "px)";
            }}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
          />
          {title && (
            <div className="row graph-sheet-heading">
              <Dialog.Title>{title}</Dialog.Title>
              <i />
              <Dialog.Close
                aria-label={
                  kind === "settings"
                    ? "Close graph settings"
                    : "Close graph actions"
                }
              >
                <X />
              </Dialog.Close>
            </div>
          )}
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

// Offer the same filtered nodes without requiring a visual hit target.
function NodeNavigator({
  data,
  count,
  active,
  choose,
  compact = false,
}: {
  data: Network;
  count: number;
  active: string;
  choose: (n: Item, tab: boolean) => void;
  compact?: boolean;
}) {
  const [query, Query] = useState(""),
    [index, Index] = useState(0),
    [neighbors, Neighbors] = useState(false);
  const list = useId(),
    input = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => {
    const visible = [...data.items]
      .sort((a, b) => (a.time || Infinity) - (b.time || Infinity))
      .slice(0, count);
    const ids = new Set(visible.map((n) => n.key)),
      incoming = new Map<string, number>(),
      outgoing = new Map<string, number>(),
      near = new Set<string>();
    for (const [source, target] of data.edges) {
      if (!ids.has(source) || !ids.has(target)) continue;
      if (source === active) near.add(target);
      if (target === active) near.add(source);
      incoming.set(target, (incoming.get(target) || 0) + 1);
      outgoing.set(source, (outgoing.get(source) || 0) + 1);
    }
    const collator = new Intl.Collator(undefined, {
      numeric: true,
      sensitivity: "base",
    });
    return visible
      .map((n) => {
        const name = display(n),
          dir =
            n.kind === "tag"
              ? ""
              : folder(n.key.replace(/^(missing|asset):/, ""));
        const detail =
          n.kind === "tag"
            ? "Search tag"
            : n.kind === "missing"
              ? "Create note"
              : n.key.startsWith("asset:")
                ? "Open referring note"
                : n.kind === "attachment"
                  ? "Attachment"
                  : n.key === active
                    ? "Current note"
                    : "Note";
        const edges =
          (incoming.get(n.key) || 0) +
          " incoming, " +
          (outgoing.get(n.key) || 0) +
          " outgoing";
        return {
          n,
          name,
          dir,
          detail,
          edges,
          near: near.has(n.key),
          match: (dir + name).toLowerCase(),
        };
      })
      .sort((a, b) => collator.compare(a.name, b.name));
  }, [data, count, active]);
  const results = useMemo(
    () =>
      rows.filter(
        (r) =>
          (!neighbors || r.near) &&
          r.match.includes(query.trim().toLowerCase()),
      ),
    [rows, neighbors, query],
  );
  const selected = Math.max(0, Math.min(index, results.length - 1));
  // Render one window so opening a large graph does not create thousands of DOM nodes.
  const start = Math.max(0, Math.min(selected - 5, results.length - 10));
  useEffect(() => {
    document
      .getElementById(list + "-" + selected)
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, list, start]);
  return (
    <>
      <div className="row">
        <Dialog.Title>Graph nodes</Dialog.Title>
        <i />
        <Dialog.Close aria-label="Close node list">
          <X />
        </Dialog.Close>
      </div>
      <Dialog.Description>
        {compact
          ? "Tap a result to open it."
          : "Use ↑ and ↓ to select, Enter to open, Esc to close."}
      </Dialog.Description>
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label="Find graph nodes"
        placeholder="Find a note, path or tag…"
        aria-autocomplete="list"
        aria-expanded="true"
        aria-controls={list}
        aria-activedescendant={
          results.length ? list + "-" + selected : undefined
        }
        value={query}
        onChange={(e) => {
          Query(e.target.value);
          Index(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp")
            Index(
              clamp(
                selected + (e.key === "ArrowDown" ? 1 : -1),
                0,
                Math.max(0, results.length - 1),
              ),
            );
          else if (e.key === "PageDown" || e.key === "PageUp")
            Index(
              clamp(
                selected + (e.key === "PageDown" ? 10 : -10),
                0,
                Math.max(0, results.length - 1),
              ),
            );
          else if (e.key === "Enter" && results[selected])
            choose(results[selected].n, e.ctrlKey || e.metaKey);
          else return;
          e.preventDefault();
        }}
      />
      <div className="row graph-node-nav-meta">
        <label>
          <input
            type="checkbox"
            checked={neighbors}
            onChange={(e) => {
              Neighbors(e.target.checked);
              Index(0);
              if (!compact) input.current?.focus();
            }}
          />
          Linked to current note
        </label>
        <i />
        <span role="status">
          {results.length} {results.length === 1 ? "node" : "nodes"}
        </span>
      </div>
      <div id={list} role="listbox" aria-label="Graph results">
        {results.slice(start, start + 10).map((r, idx) => (
          <div
            key={r.n.key}
            role="option"
            id={list + "-" + (idx + start)}
            aria-selected={idx + start === selected}
            aria-setsize={results.length}
            aria-posinset={idx + start + 1}
            title={r.dir + r.name}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => choose(r.n, e.ctrlKey || e.metaKey)}
          >
            <div className="row">
              <strong>{r.name}</strong>
              <i />
              <small>{r.detail}</small>
            </div>
            <div className="row">
              <span>{r.dir}</span>
              <i />
              <small>{r.edges}</small>
            </div>
          </div>
        ))}
      </div>
      {!results.length && <p>No matching nodes</p>}
      {results.length > 10 && (
        <div className="row graph-node-pages">
          <button
            disabled={start === 0}
            onClick={() => {
              Index(Math.max(0, start - 5));
              if (!compact) input.current?.focus();
            }}
          >
            Previous
          </button>
          <i />
          {start + 1}–{start + 10}
          <i />
          <button
            disabled={start + 10 >= results.length}
            onClick={() => {
              Index(Math.min(results.length - 1, start + 15));
              if (!compact) input.current?.focus();
            }}
          >
            Next
          </button>
        </div>
      )}
    </>
  );
}

export default function Graph(props: GraphProps) {
  const key = JSON.stringify([props.vaultKey, !!props.local, props.instanceId]);
  return <GraphView key={key} {...props} />;
}
function GraphView({
  v,
  id,
  open,
  follow,
  pinAction,
  fileActions,
  created,
  attachments,
  vaultKey,
  local = false,
  mini = false,
  instanceId,
}: GraphProps) {
  const compact = useCompactGraph();
  const [held, Hold] = useState(false);
  const [browsing, Browse] = useState(false);
  function browse(visible: boolean) {
    if (visible) {
      P(false);
      PlayState(false);
    }
    Browse(visible);
  }
  // Scope belongs to the view, never to a filter or a process-wide event.
  // Override old snapshots where switching to local contaminated global.
  const storage = local
    ? "slate:localGraph:" +
      JSON.stringify([vaultKey || "default", instanceId || "local"])
    : "slate:graph:" + (vaultKey || "default");
  const [o, set] = useState(() => ({ ...loadSettings(storage), local })),
    [panel, P] = useState(false),
    [context, Context] = useState<Item>(),
    [playing, PlayState] = useState(false),
    [progress, Progress] = useState(1);
  const [sections, Expand] = useState<Record<string, boolean>>({
    Filters: true,
  });
  const canvas = useRef<HTMLCanvasElement>(null),
    api = useRef<ReturnType<typeof engine> | null>(null),
    cache = useRef<IndexCache>({ notes: new Map() });
  const activate = useRef<(n: Item, tab: boolean) => void>(() => {});
  activate.current = (n, tab) => {
    if (n.kind === "tag") {
      if (follow) follow(n.tags[0], true);
      else set((s) => ({ ...s, search: "tag:" + n.tags[0] }));
      return;
    }
    if (n.kind === "missing") {
      follow?.(n.key.slice(8));
      return;
    }
    if (n.key.startsWith("asset:")) {
      const source = all.edges.find(([, dst]) => dst === n.key)?.[0];
      if (source) open(source);
      return;
    }
    if (!Object.hasOwn(v, n.key) && !attachments?.includes(n.key)) return;
    if (tab && fileActions && Object.hasOwn(v, n.key)) {
      const action = fileActions(n.key).find(
        ([name]) => name === "Open in new tab",
      );
      if (action) {
        action[1]();
        return;
      }
    }
    open(n.key);
  };
  // Index attachment paths without reading binary contents into the graph.
  const searchable = useMemo(() => {
    if (!attachments?.length) return v;
    if (!o.attachments)
      return local && attachments.includes(id) ? { ...v, [id]: "" } : v;
    return { ...Object.fromEntries(attachments.map((k) => [k, ""])), ...v };
  }, [v, attachments, o.attachments, local, id]);
  // On large vaults a partially typed wikilink would otherwise resolve and
  // reheat thousands of springs on every keystroke. Coalesce the burst.
  const [snapshot, commitSnapshot] = useState(searchable);
  const coalesce = (cache.current.names?.length || 0) > 600;
  useEffect(() => {
    if (!coalesce) {
      commitSnapshot(searchable);
      return;
    }
    if (snapshot === searchable) return;
    const timer = window.setTimeout(() => commitSnapshot(searchable), 180);
    return () => clearTimeout(timer);
  }, [searchable, snapshot, coalesce]);
  const deferred = useDeferredValue(coalesce ? snapshot : searchable);
  const all = useMemo(
    () => network(deferred, created, cache.current),
    [deferred, created],
  );
  const root = o.local ? id : "";
  const queryVault =
    o.search.trim() || o.groups.some((g) => g.query.trim())
      ? deferred
      : noQuery;
  const data = useMemo(
    () => filter(all, o, queryVault, root),
    [
      all,
      o.search,
      o.local,
      o.depth,
      o.incoming,
      o.outgoing,
      o.neighbors,
      o.tags,
      o.attachments,
      o.existing,
      o.orphans,
      root,
      queryVault,
    ],
  );
  const count = Math.ceil(data.items.length * progress);
  useEffect(() => {
    const stage = (api.current = engine(
      canvas.current!,
      storage,
      (n, tab) => activate.current(n, tab),
      (n) => {
        Context(n);
        Hold(true);
        PlayState(false);
      },
    ));
    return () => stage.dispose();
  }, []);
  useEffect(() => {
    api.current?.update(data, o, id, queryVault);
  }, [data, o, id, queryVault, vaultKey, root]);
  useEffect(() => {
    api.current?.show(progress < 1 ? count : Infinity);
  }, [count, progress]);
  useEffect(() => {
    try {
      scopedStorage.setItem(storage, JSON.stringify({ ...o, forceVersion: 3 }));
    } catch {}
  }, [o, storage]);
  useEffect(() => {
    if (!playing) return;
    const duration = clamp(data.items.length * 135, 3000, 55000),
      start = performance.now() - progress * duration;
    const timer = window.setInterval(() => {
      const f = Math.min(1, (performance.now() - start) / duration);
      Progress(f);
      if (f === 1) PlayState(false);
    }, 50);
    return () => clearInterval(timer);
  }, [playing, data.items.length]);
  function patch(changes: Partial<SettingsState>) {
    set((s) => ({ ...s, ...changes }));
  }
  function toggle(name: string, k: keyof SettingsState) {
    return (
      <label>
        {name}
        <input
          type="checkbox"
          role="switch"
          checked={!!o[k]}
          onChange={(e) => patch({ [k]: e.target.checked })}
        />
      </label>
    );
  }
  function slider(
    name: string,
    k: keyof SettingsState,
    min: number,
    max: number,
    step: number | "any",
  ) {
    return (
      <label>
        <span>{name}</span>
        <input
          type="range"
          aria-label={name}
          title={String(o[k])}
          value={Number(o[k])}
          min={min}
          max={max}
          step={step}
          onChange={(e) => patch({ [k]: +e.target.value })}
          onDoubleClick={() => patch({ [k]: defaults[k] })}
        />
      </label>
    );
  }
  function section(label: string, content: React.ReactNode) {
    return (
      <section>
        <button
          className="graph-section"
          aria-expanded={!!sections[label]}
          onClick={() => Expand({ ...sections, [label]: !sections[label] })}
        >
          <ChevronDown />
          {label}
        </button>
        {sections[label] && <div className="graph-body">{content}</div>}
      </section>
    );
  }
  function animate() {
    if (progress === 1) Progress(0);
    PlayState(!playing);
    P(false);
  }
  function group(i: number, change: Partial<Group>) {
    patch({
      groups: o.groups.map((g, j) => (i === j ? { ...g, ...change } : g)),
    });
  }
  const actions: Action[] = context
    ? [
        [
          context.kind === "missing"
            ? "Create note"
            : context.kind === "tag"
              ? "Search tag"
              : context.key.startsWith("asset:")
                ? "Open referring note"
                : "Open",
          () => activate.current(context, false),
        ],
        ...(context.key in v && fileActions ? fileActions(context.key) : []),
      ]
    : [
        ...(pinAction ? [pinAction] : []),
        ["Browse graph nodes", () => browse(true)],
        ["Fit graph", () => api.current?.fit()],
        ["Graph settings", () => P(true)],
      ];
  const options = panel ? (
    <div
      className="panel graph-panel"
      onKeyDown={(e) => {
        if (e.key === "Escape") P(false);
      }}
    >
      {section(
        "Filters",
        <>
          <input
            type="text"
            aria-label="Search files"
            placeholder="Search files…"
            value={o.search}
            onChange={(e) => patch({ search: e.target.value })}
          />
          {o.local && (
            <>
              <div className="graph-depth">
                {slider("Depth", "depth", 1, 5, 1)}
                <output>{o.depth}</output>
              </div>
              {toggle("Incoming links", "incoming")}
              {toggle("Outgoing links", "outgoing")}
              {toggle("Neighbor links", "neighbors")}
            </>
          )}
          {toggle("Tags", "tags")}
          {toggle("Attachments", "attachments")}
          {toggle("Existing files only", "existing")}
          {toggle("Orphans", "orphans")}
        </>,
      )}
      {section(
        "Groups",
        <>
          {o.groups.map((g, i) => (
            <div className="row graph-rule" key={i}>
              <input
                type="text"
                aria-label={"Group " + (i + 1) + " search"}
                placeholder="Search files…"
                value={g.query}
                onChange={(e) => group(i, { query: e.target.value })}
              />
              <input
                type="color"
                aria-label={"Group " + (i + 1) + " color"}
                value={g.color}
                onChange={(e) => group(i, { color: e.target.value })}
              />
              {i > 0 && (
                <button
                  title="Move group up"
                  onClick={() => {
                    const gs = [...o.groups];
                    gs.splice(i, 1);
                    gs.splice(i - 1, 0, g);
                    patch({ groups: gs });
                  }}
                >
                  <ArrowUp />
                </button>
              )}
              <button
                title="Remove group"
                onClick={() =>
                  patch({ groups: o.groups.filter((_, j) => i !== j) })
                }
              >
                <X />
              </button>
            </div>
          ))}
          <button
            className="graph-action"
            onClick={() =>
              patch({
                groups: [
                  ...o.groups,
                  {
                    query: "",
                    color: palette[o.groups.length % palette.length],
                  },
                ],
              })
            }
          >
            <Plus />
            New group
          </button>
          {toggle("Colour by folder", "folders")}
        </>,
      )}
      {section(
        "Display",
        <>
          {toggle("Arrows", "arrows")}
          {slider("Text fade threshold", "fade", -3, 3, 0.1)}
          {slider("Node size", "size", 0.1, 5, "any")}
          {slider("Link thickness", "thickness", 0.1, 5, "any")}
          {!local && (
            <button
              className="graph-action"
              onClick={animate}
              disabled={!data.items.length}
            >
              {playing ? <Pause /> : <Play />}
              {playing ? "Pause" : "Animate"}
            </button>
          )}
        </>,
      )}
      {section(
        "Forces",
        <>
          {slider("Center force", "center", 0, 1, "any")}
          {slider("Repel force", "repel", 0, 20, "any")}
          {slider("Link force", "link", 0, 1, "any")}
          {slider("Link distance", "distance", 30, 500, 1)}
        </>,
      )}
      <div className="graph-top row">
        <button
          title="Restore default settings"
          aria-label="Restore default settings"
          onClick={() => {
            set({ ...defaults, local });
            PlayState(false);
            Progress(1);
          }}
        >
          <RotateCcw />
          {compact && "Restore default settings"}
        </button>
        {!compact && (
          <button aria-label="Close graph settings" onClick={() => P(false)}>
            <X />
          </button>
        )}
      </div>
    </div>
  ) : null;
  const choose = (item: Item, tab: boolean) => {
    browse(false);
    activate.current(item, tab);
  };
  return (
    <div
      className="graph"
      data-graph-type={local ? "local" : "global"}
      data-root={root}
    >
      <Menu.Root>
        <Menu.Trigger asChild>
          <canvas
            ref={canvas}
            data-graph-type={local ? "local" : "global"}
            data-root={root}
            data-nodes={count}
            data-links={data.edges.length}
            tabIndex={0}
            aria-label="Knowledge graph"
            aria-description="Press Enter to browse graph nodes. Use arrow keys to pan, plus or minus to zoom, and zero to fit."
            aria-keyshortcuts="Enter /"
            onKeyDown={(e) => {
              if (
                !e.ctrlKey &&
                !e.metaKey &&
                !e.altKey &&
                (e.key === "Enter" || e.key === "/")
              ) {
                e.preventDefault();
                e.stopPropagation();
                browse(true);
              }
            }}
            onContextMenuCapture={(e) => {
              if (
                (e.nativeEvent as PointerEvent).pointerType === "touch" ||
                held
              ) {
                e.preventDefault();
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              Context(api.current?.hit(e.clientX - r.left, e.clientY - r.top));
            }}
          />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content className="menu">
            {actions.map(([n, f]) => (
              <Menu.Item key={n} onSelect={() => setTimeout(f, 0)}>
                {n}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
      {!data.items.length && (
        <div className="graph-empty">
          {data.error ||
            (o.search
              ? "No matching files"
              : o.local
                ? root
                  ? "No connected notes"
                  : "Open a file to see its local graph"
                : "No files to display")}
        </div>
      )}
      {mini && !panel && (
        <div className="mini-tools">
          <button aria-label="Zoom out preview" onClick={() => api.current?.magnify(1 / 1.4)}><Minus /></button>
          <button aria-label="Zoom in preview" onClick={() => api.current?.magnify(1.4)}><Plus /></button>
          <button aria-label="Fit preview" onClick={() => api.current?.fit()}><Maximize /></button>
          <button aria-label="Graph settings" title="Local graph settings" onClick={() => P(true)}><Settings /></button>
        </div>
      )}
      {!mini && !compact && !browsing && !playing && !panel && (
        <MapControls
          zoom={(factor) => api.current?.magnify(factor)}
          fit={() => api.current?.fit()}
          browse={() => browse(true)}
          count={count}
          connections={data.edges.length}
        />
      )}
      {!mini && compact && (
        <div className="graph-zoom">
          <button
            aria-label="Zoom in graph"
            onClick={() => api.current?.magnify(1.4)}
          >
            <Plus />
          </button>
          <button
            aria-label="Zoom out graph"
            onClick={() => api.current?.magnify(1 / 1.4)}
          >
            <Minus />
          </button>
        </div>
      )}
      {!mini && (!panel || compact) && (
        <div
          className={compact ? "graphTools" : "graphTools graph-tools-desktop"}
        >
          <button
            title="Graph settings"
            aria-label="Graph settings"
            onClick={() => P(!panel)}
          >
            <Settings />
          </button>
          {compact ? (
            <>
              <button
                title="Fit graph"
                aria-label="Fit graph"
                onClick={() => api.current?.fit()}
              >
                <Maximize />
              </button>
              <button
                aria-label="Browse graph nodes"
                title="Browse graph nodes (Enter)"
                aria-haspopup="dialog"
                className="graph-node-toggle"
                onClick={() => browse(true)}
              >
                <List />
              </button>
            </>
          ) : (
            !local && (
              <button
                title="Start timelapse animation"
                aria-label="Start timelapse animation"
                onClick={animate}
              >
                <WandSparkles />
              </button>
            )
          )}
        </div>
      )}
      {compact ? (
        browsing && (
          <MobileSheet kind="nodes" close={() => browse(false)}>
            <div className="graph-node-nav">
              <NodeNavigator
                data={data}
                count={count}
                active={id}
                choose={choose}
                compact
              />
            </div>
          </MobileSheet>
        )
      ) : (
        <Dialog.Root open={browsing} onOpenChange={browse}>
          <Dialog.Content
            className="graph-node-nav"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              (e.target as HTMLElement)
                .querySelector<HTMLInputElement>("input[role=combobox]")
                ?.focus();
            }}
            onCloseAutoFocus={(e) => {
              e.preventDefault();
              canvas.current?.focus({ preventScroll: true });
            }}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <NodeNavigator
              data={data}
              count={count}
              active={id}
              choose={choose}
            />
          </Dialog.Content>
        </Dialog.Root>
      )}
      {(playing || progress < 1) && (
        <div className="graph-player row">
          <button
            aria-label={playing ? "Pause animation" : "Resume animation"}
            onClick={animate}
          >
            {playing ? <Pause /> : <Play />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={progress}
            aria-label="Graph timeline"
            onChange={(e) => {
              PlayState(false);
              Progress(+e.target.value);
            }}
          />
          <span>
            {count} / {data.items.length}
          </span>
          <button
            aria-label="Stop animation"
            onClick={() => {
              PlayState(false);
              Progress(1);
            }}
          >
            <Square />
          </button>
        </div>
      )}
      {panel &&
        (compact ? (
          <MobileSheet
            title="Graph settings"
            kind="settings"
            close={() => P(false)}
          >
            {options}
          </MobileSheet>
        ) : (
          options
        ))}
      {held && (
        <MobileSheet
          title={context ? display(context) : "Graph view"}
          kind="actions"
          close={() => Hold(false)}
        >
          <div className="graph-actions-body">
            {context && context.kind === "note" && <p>{context.key}</p>}
            {actions.map(([n, f]) => (
              <button
                type="button"
                key={n}
                onClick={() => {
                  Hold(false);
                  setTimeout(f, 0);
                }}
              >
                {n}
              </button>
            ))}
          </div>
        </MobileSheet>
      )}
    </div>
  );
}
