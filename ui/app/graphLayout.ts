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

/** `junction` marks the dot where premises that hold together meet. */
export type Body = SimulationNodeDatum & { junction?: boolean };
/** What a junction joins, as places in the list of nodes. */
export type Joint = { junction: number; premises: number[]; conclusion: number };
export type Forces = { center: number; repel: number; link: number; distance: number };

// Sliders are logarithmic, so small strengths are easy to set.
export const forceValue = (position: number) => (100 ** position - 1) / 99;
export const forcePosition = (value: number) => Math.log10(1 + 99 * value) / 2;

export function physics<N extends Body>() {
  type Spring = SimulationLinkDatum<N>;
  const springs = forceLink<N, Spring>();
  const degreeStrength = springs.strength();
  const charge = forceManyBody<N>().distanceMin(30).theta(0.9),
    alignX = forceX<N>(),
    alignY = forceY<N>();
  // A junction rides along without pushing back: springs run straight from
  // premises to conclusions, and a radius of 0 only keeps it out from under
  // nodes. So nodes move just as they would if each premise had its own link.
  const collision = forceCollide<N>((n) => (n.junction ? 0 : 60)).strength(0.5);
  let nodes: N[] = [],
    joints: Joint[] = [];
  /** Draws each junction halfway from the middle of its premises to its conclusion. */
  function join() {
    for (const { junction, premises, conclusion } of joints) {
      const j = nodes[junction],
        to = nodes[conclusion];
      let x = 0,
        y = 0;
      for (const p of premises) {
        x += nodes[p].x! + nodes[p].vx!;
        y += nodes[p].y! + nodes[p].vy!;
      }
      x = (x / premises.length + to.x! + to.vx!) / 2;
      y = (y / premises.length + to.y! + to.vy!) / 2;
      j.vx! += (x - j.x! - j.vx!) * 0.5;
      j.vy! += (y - j.y! - j.vy!) * 0.5;
    }
  }
  const sim = forceSimulation<N>()
    .force("x", alignX)
    .force("y", alignY)
    .force("link", springs)
    .force("charge", charge)
    .force("join", join)
    .force("collide", collision)
    .velocityDecay(0.4)
    .alphaMin(0.001)
    .alphaDecay(1 - Math.pow(0.001, 1 / 300))
    .stop();
  return {
    sim,
    active: () => sim.alpha() > sim.alphaMin() || sim.alphaTarget() > 0,
    load(items: N[], links: Spring[], joined: Joint[]) {
      nodes = items;
      joints = joined;
      springs.links([]);
      sim.nodes(nodes);
      springs.links(links);
    },
    tune(o: Forces, alpha: number) {
      const repel = -Math.max(1, o.repel ** 3);
      charge.strength((n) => (n.junction ? 0 : repel));
      const link = forceValue(o.link);
      springs.distance(o.distance).strength((edge, index, links) => link * degreeStrength(edge, index, links));
      const gravity = forceValue(o.center);
      alignX.strength((n) => (n.junction ? 0 : gravity));
      alignY.strength((n) => (n.junction ? 0 : gravity));
      sim.alphaTarget(0).alpha(alpha);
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

type Links<N> = { source: N; target: N }[];
export interface Layout<N extends Body> {
  /** False until there are positions to draw. */
  ready(): boolean;
  active(): boolean;
  alpha(): number;
  start(nodes: N[], links: Links<N>, joints: Joint[], forces: Forces, alpha: number, settle: boolean): void;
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
    start(nodes, links, joints, forces, alpha, settle) {
      p.load(nodes, links, joints);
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
// each node; `changes` counts the messages other than ticks behind it.
export type ToWorker =
  | {
      type: "start";
      run: number;
      state: Float64Array;
      junctions: Uint8Array;
      links: Uint32Array;
      joints: Joint[];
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
    start(items, links, joints, forces, heat, settle) {
      nodes = items;
      index = new Map(nodes.map((n, i) => [n, i]));
      // Gives nodes without a position the same first one as on the page.
      forceSimulation(nodes).stop();
      const state = new Float64Array(nodes.length * 4);
      nodes.forEach((n, i) => state.set([n.x!, n.y!, n.vx!, n.vy!], i * 4));
      const ends = new Uint32Array(links.length * 2);
      links.forEach((l, i) => ends.set([index.get(l.source)!, index.get(l.target)!], i * 2));
      const junctions = Uint8Array.from(nodes, (n) => (n.junction ? 1 : 0));
      run++;
      changes = 0;
      held = last = undefined;
      alpha = heat;
      active = true;
      ready = !settle;
      waiting = 1;
      post({ type: "start", run, state, junctions, links: ends, joints, forces, alpha, settle }, [
        state.buffer,
        ends.buffer,
        junctions.buffer,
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
