// The graph's physics: one d3-force simulation, run on the page for ordinary
// graphs and in a worker for large ones. Both run exactly the code in
// physics(), one tick per frame, so a graph moves the same way in either.
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from "d3-force";

export type Body = SimulationNodeDatum;
export type Forces = { center: number; repel: number; link: number; distance: number; rise: number };
/** From a premise to its conclusion. The ends of a flat link belong at no particular height. */
type Link<N extends Body> = SimulationLinkDatum<N> & { flat?: boolean };

// Sliders are logarithmic, so small strengths are easy to set.
export const forceValue = (position: number) => (100 ** position - 1) / 99;
export const forcePosition = (value: number) => Math.log10(1 + 99 * value) / 2;

/**
 * How many steps each body is above its foundations, by the longest way up from
 * them. Bodies that rest on each other in a circle are all at one height, since
 * none of them comes first; `circle` tells which belong together.
 */
export function heights(count: number, links: [low: number, high: number][]) {
  const up: number[][] = Array.from({ length: count }, () => []);
  const down: number[][] = Array.from({ length: count }, () => []);
  for (const [low, high] of links) {
    up[low].push(high);
    down[high].push(low);
  }
  // Kosaraju's algorithm. First an order in which each body comes after all
  // that follows from it, circles aside.
  const order: number[] = [];
  const met = new Uint8Array(count);
  for (let root = 0; root < count; root++) {
    const path = [root];
    while (path.length) {
      const i = path.at(-1)!;
      if (!met[i]) {
        met[i] = 1;
        for (const j of up[i]) if (!met[j]) path.push(j);
        continue;
      }
      path.pop();
      if (met[i] === 1) order.push(i);
      met[i] = 2;
    }
  }
  // Then backwards, from the foundations up: whatever a body rests on already
  // has its height, or is in a circle with it.
  const height = new Array<number>(count).fill(0);
  const circle = new Array<number>(count).fill(-1);
  for (const root of order.reverse()) {
    if (circle[root] >= 0) continue;
    circle[root] = root;
    const members = [root];
    let steps = 0;
    for (const i of members)
      for (const j of down[i])
        if (circle[j] < 0) {
          circle[j] = root;
          members.push(j);
        } else if (circle[j] !== root) steps = Math.max(steps, height[j] + 1);
    for (const i of members) height[i] = steps;
  }
  return { height, circle };
}

/** Bodies that belong together, by their places in the list, and how alike each two of these groups are, from -1 to 1. */
export type Crowds = { members: number[][]; near: number[][] };
export const noCrowds: Crowds = { members: [], near: [] };
/** Room for so many bodies at the distance they keep. */
const crowdRadius = (count: number) => 75 * Math.sqrt(count);
/** Heights belong to the chains, so groups pull less up and down than across. */
const FLAT = 0.35;
/** How much faster a group makes a body in one step, at most, in a graph that is already on the screen. */
const CALM = 12;

/**
 * Draws the bodies of a group together, keeps groups apart by how alike they
 * are, and keeps others out of them. All of it only matters while a graph moves.
 */
function gathering<N extends Body>(nodes: N[], { members, near }: Crowds, calm: number) {
  const crowds = members.map((m) => ({ all: m.map((i) => nodes[i]), r: crowdRadius(m.length), x: 0, y: 0, tall: 1 }));
  const inside = members.map((m) => new Set(m));
  /** How far a group reaches from its middle in a direction: chains make it taller than wide. */
  const reach = ({ r, tall }: (typeof crowds)[number], dx: number, dy: number) => r / Math.hypot(dx * tall, dy / tall);
  // One in several groups is drawn to a place between them.
  const count = new Uint8Array(nodes.length);
  for (const m of members) for (const i of m) count[i]++;
  // The more belong to no group, the more stand in the way.
  const pull = 0.12 + (0.3 * count.filter((c) => !c).length) / nodes.length;
  const pairs = crowds.flatMap((a, i) =>
    crowds.slice(0, i).map((b, j) => {
      const shared = members[i].filter((k) => inside[j].has(k)).length / Math.min(members[i].length, members[j].length);
      return { a, b, far: (1 + 0.7 * (1 - near[i][j])) * (1 - shared) };
    }),
  );
  const before = new Float64Array(2 * nodes.length);
  return (alpha: number) => {
    nodes.forEach((n, i) => before.set([n.vx!, n.vy!], 2 * i));
    for (const c of crowds) {
      c.x = c.y = 0;
      for (const n of c.all) {
        c.x += n.x! / c.all.length;
        c.y += n.y! / c.all.length;
      }
      let across = 1,
        up = 1;
      for (const n of c.all) {
        across += (n.x! - c.x) ** 2;
        up += (n.y! - c.y) ** 2;
      }
      c.tall = Math.max(0.7, Math.min(1.5, (up / across) ** 0.25));
    }
    for (const { all, x, y } of crowds)
      for (const n of all) {
        const f = (pull * alpha) / count[n.index!];
        n.vx! += (x - n.x!) * f;
        n.vy! += (y - n.y!) * f * FLAT;
      }
    for (const { a, b, far } of pairs) {
      const dx = b.x - a.x || 1e-3,
        dy = b.y - a.y || 1e-3,
        d = Math.hypot(dx, dy),
        want = (reach(a, dx / d, dy / d) + reach(b, dx / d, dy / d)) * far;
      const f = ((d - want) / d) * (d < want ? 0.8 : 0.1) * FLAT * alpha;
      for (const n of a.all) {
        n.vx! += dx * f;
        n.vy! += dy * f * 0.4;
      }
      for (const n of b.all) {
        n.vx! -= dx * f;
        n.vy! -= dy * f * 0.4;
      }
    }
    crowds.forEach((c, k) => {
      for (const n of nodes) {
        const dx = n.x! - c.x || 1e-3,
          dy = n.y! - c.y || 1e-3,
          d = Math.hypot(dx, dy);
        if (d > 1.5 * c.r + 40 || inside[k].has(n.index!)) continue;
        const lack = reach(c, dx / d, dy / d) + 40 - d;
        if (lack <= 0) continue;
        const f = (lack / d) * (count[n.index!] ? 0.5 : 0.8) * alpha;
        n.vx! += dx * f;
        n.vy! += dy * f * 0.5;
      }
    });
    // However far it has to go, each glides there.
    nodes.forEach((n, i) => {
      const dx = n.vx! - before[2 * i],
        dy = n.vy! - before[2 * i + 1],
        slower = calm / Math.hypot(dx, dy);
      if (slower >= 1) return;
      n.vx = before[2 * i] + dx * slower;
      n.vy = before[2 * i + 1] + dy * slower;
    });
  };
}

/** The two directions in which the groups differ most: classical scaling, by power iteration. */
function spread(near: number[][]) {
  const n = near.length;
  const row = near.map((r) => r.reduce((a, b) => a + b, 0) / n);
  const all = row.reduce((a, b) => a + b, 0) / n;
  let m = near.map((r, i) => r.map((v, j) => v - row[i] - row[j] + all));
  return [0, 1].map((k) => {
    let v = near.map((_, i) => Math.sin(i * 2.4 + 1 + k)),
      size = 0;
    for (let t = 0; t < 200; t++) {
      const w = m.map((r) => r.reduce((s, x, j) => s + x * v[j], 0));
      size = Math.hypot(...w);
      if (size < 1e-9) return near.map(() => 0);
      v = w.map((x) => x / size);
    }
    m = m.map((r, i) => r.map((x, j) => x - size * v[i] * v[j]));
    return v.map((x) => x * Math.sqrt(size));
  });
}
/** Starting places for the first layout: groups that are alike side by side, each body with its first group. */
export function startPlaces({ members, near }: Crowds, count: number) {
  const [across, up] = spread(near.map((r, i) => r.map((v, j) => (i === j ? 1 : v))));
  const width = 120 * Math.sqrt(count);
  const places = new Map<number, { x: number; y: number }>();
  members.forEach((m, i) =>
    m.forEach((n, k) => {
      if (places.has(n)) return;
      // A spiral, as D3 begins with.
      const r = 40 * Math.sqrt(k + 0.5),
        a = k * 2.4;
      places.set(n, { x: across[i] * width + r * Math.cos(a), y: (up[i] * width) / 2 + r * Math.sin(a) });
    }),
  );
  return places;
}

/** How far a conclusion should at least be above its premise, in lengths of a link. */
const RISE = 0.6;

export function physics<N extends Body>() {
  const springs = forceLink<N, Link<N>>();
  const degreeStrength = springs.strength();
  const charge = forceManyBody<N>().distanceMin(30).theta(0.9),
    alignX = forceX<N>(),
    alignY = forceY<N>();
  const collision = forceCollide<N>(60).strength(0.5);
  let nodes: N[] = [];
  // The upward force has two halves. Each link pushes its ends apart until the
  // conclusion is high enough above the premise; and the centre pulls every
  // body to a height by its steps from the foundations, which brings those of
  // all chains to the bottom and keeps long chains from coiling up.
  let climbs: { low: N; high: N; strength: number; share: number }[] = [];
  let above: number[] = [];
  let push = 0,
    rise = 0;
  const climb = (alpha: number) => {
    for (const { low, high, strength, share } of climbs) {
      const lack = rise - (low.y! - high.y!);
      if (lack <= 0) continue;
      const f = lack * strength * push * alpha;
      high.vy! -= f * share;
      low.vy! += f * (1 - share);
    }
  };
  const sim = forceSimulation<N>()
    .force("x", alignX)
    .force("y", alignY)
    .force("link", springs)
    .force("charge", charge)
    .force("collide", collision)
    .velocityDecay(0.4)
    .alphaMin(0.001)
    .alphaDecay(1 - Math.pow(0.001, 1 / 300))
    .stop();
  return {
    sim,
    active: () => sim.alpha() > sim.alphaMin() || sim.alphaTarget() > 0,
    load(items: N[], links: Link<N>[]) {
      nodes = items;
      springs.links([]);
      sim.nodes(nodes);
      springs.links(links);
      const reasons = links
        .filter((l) => !l.flat)
        .map((l): [number, number] => [(l.source as N).index!, (l.target as N).index!]);
      const { height, circle } = heights(nodes.length, reasons);
      // Heights are from the average one, so the graph as a whole stays where
      // it is. What is in no chain has none.
      const linked = new Set(reasons.flat());
      let mean = 0;
      for (const i of linked) mean += height[i] / linked.size;
      above = height.map((h, i) => (linked.has(i) ? h - mean : 0));
      // Weighed as D3 weighs links, so that hubs neither shake nor fly off.
      const ends = reasons.filter(([low, high]) => circle[low] !== circle[high]);
      const count = new Uint32Array(nodes.length);
      for (const i of ends.flat()) count[i]++;
      climbs = ends.map(([low, high]) => ({
        low: nodes[low],
        high: nodes[high],
        strength: 1 / Math.min(count[low], count[high]),
        share: count[low] / (count[low] + count[high]),
      }));
    },
    tune(o: Forces, alpha: number) {
      const repel = -Math.max(1, o.repel ** 3);
      charge.strength(repel);
      const link = forceValue(o.link);
      springs.distance(o.distance).strength((edge, index, links) => link * degreeStrength(edge, index, links));
      const gravity = forceValue(o.center);
      alignX.strength(gravity);
      push = o.rise;
      rise = RISE * o.distance;
      // The heights come in late on the slider: much of them presses a wide
      // graph into rows.
      const step = rise * forceValue(o.rise);
      alignY.strength(gravity).y((_, i) => -above[i] * step);
      sim.force("rise", push ? climb : null);
      sim.alphaTarget(0).alpha(alpha);
    },
    /** After load. Without groups there is no such force, and nothing moves differently. `calm` limits how fast they come together. */
    gather(crowds: Crowds, calm = CALM) {
      sim.force("groups", crowds.members.length ? gathering(nodes, crowds, calm) : null);
    },
    /** Pre-settles the first frame only; later changes advance a tick per frame. */
    settle() {
      const deadline = performance.now() + 32;
      for (let i = 0; i < 100 && performance.now() < deadline; i++) sim.tick();
    },
    hold(n: N, x: number, y: number) {
      n.x = n.fx = x;
      n.y = n.fy = y;
      sim.alphaTarget(0.3).alpha(Math.max(0.3, sim.alpha()));
    },
    release(n: N) {
      n.fx = n.fy = null;
      sim.alphaTarget(0);
    },
  };
}

type Links<N> = { source: N; target: N; flat?: boolean }[];
export interface Layout<N extends Body> {
  /** False until there are positions to draw. */
  ready(): boolean;
  active(): boolean;
  alpha(): number;
  start(nodes: N[], links: Links<N>, crowds: Crowds, forces: Forces, alpha: number, settle: boolean): void;
  tune(forces: Forces, alpha: number): void;
  /** Called every frame. Returns whether to ask for another. */
  step(): boolean;
  hold(n: N, x: number, y: number): void;
  release(n: N): void;
  fling(n: N, vx: number, vy: number): void;
  dispose(): void;
}

export function pageLayout<N extends Body>(moved: () => void): Layout<N> {
  const p = physics<N>();
  return {
    ready: () => true,
    active: p.active,
    alpha: () => p.sim.alpha(),
    start(nodes, links, crowds, forces, alpha, settle) {
      p.load(nodes, links);
      p.gather(crowds, settle ? Infinity : undefined);
      p.tune(forces, alpha);
      if (settle) p.settle();
    },
    tune: p.tune,
    step() {
      if (!p.active()) return false;
      p.sim.tick();
      moved();
      return true;
    },
    hold: p.hold,
    release: p.release,
    fling(n, vx, vy) {
      n.vx = vx;
      n.vy = vy;
    },
    dispose: () => void p.sim.stop(),
  };
}

// Messages between the page and the worker. A state changes x, y, vx and vy for
// each node; `changes` counts the messages other than ticks behind it. A link is
// its two ends and whether it is flat.
export type ToWorker =
  | {
      type: "start";
      run: number;
      state: Float64Array;
      links: Uint32Array;
      crowds: Crowds;
      forces: Forces;
      alpha: number;
      settle: boolean;
    }
  | { type: "tune"; forces: Forces; alpha: number }
  | { type: "tick" }
  | { type: "hold"; index: number; x: number; y: number }
  | { type: "release"; index: number }
  | { type: "fling"; index: number; vx: number; vy: number };
export type FromWorker = { run: number; state: Float64Array; changes: number; alpha: number; active: boolean };

/** The same simulation in graphLayout.worker.ts. */
export function workerLayout<N extends Body>(worker: Worker, moved: () => void, failed: () => void): Layout<N> {
  let nodes: N[] = [];
  let index = new Map<N, number>();
  let run = 0,
    waiting = 0,
    changes = 0,
    alpha = 0;
  let ready = false,
    active = false;
  let held: N | undefined, last: N | undefined;
  const post = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer);
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if (data.run !== run) return;
    waiting--;
    const s = data.state;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      // The dragged node stays under the pointer, not where it was a tick ago.
      if (n === held || (n === last && data.changes < changes)) continue;
      n.x = s[i * 4];
      n.y = s[i * 4 + 1];
      n.vx = s[i * 4 + 2];
      n.vy = s[i * 4 + 3];
    }
    ready = true;
    if (data.changes === changes) active = data.active;
    alpha = data.alpha;
    moved();
  };
  worker.onerror = (e) => {
    e.preventDefault();
    failed();
  };
  return {
    ready: () => ready,
    active: () => active,
    alpha: () => alpha,
    start(items, links, crowds, forces, heat, settle) {
      nodes = items;
      index = new Map(nodes.map((n, i) => [n, i]));
      // Gives nodes without a position the same first one as on the page.
      forceSimulation(nodes).stop();
      const state = new Float64Array(nodes.length * 4);
      nodes.forEach((n, i) => state.set([n.x!, n.y!, n.vx!, n.vy!], i * 4));
      const ends = new Uint32Array(links.length * 3);
      links.forEach((l, i) => ends.set([index.get(l.source)!, index.get(l.target)!, Number(!!l.flat)], i * 3));
      run++;
      changes = 0;
      held = last = undefined;
      alpha = heat;
      active = true;
      ready = !settle;
      waiting = 1;
      post({ type: "start", run, state, links: ends, crowds, forces, alpha, settle }, [
        state.buffer,
        ends.buffer,
      ]);
    },
    tune(forces, heat) {
      alpha = heat;
      active = true;
      changes++;
      post({ type: "tune", forces, alpha });
    },
    step() {
      if (!active) return false;
      // One tick per frame at most, with one more queued when ticks are slow,
      // so the worker never waits for the page.
      if (waiting < 2) {
        waiting++;
        post({ type: "tick" });
      }
      return waiting < 2;
    },
    hold(n, x, y) {
      held = last = n;
      n.x = n.fx = x;
      n.y = n.fy = y;
      changes++;
      active = true;
      post({ type: "hold", index: index.get(n)!, x, y });
    },
    release(n) {
      if (held !== n) return;
      held = undefined;
      n.fx = n.fy = null;
      changes++;
      post({ type: "release", index: index.get(n)! });
    },
    fling(n, vx, vy) {
      last = n;
      changes++;
      post({ type: "fling", index: index.get(n)!, vx, vy });
    },
    dispose: () => worker.terminate(),
  };
}
