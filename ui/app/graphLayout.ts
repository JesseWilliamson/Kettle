// Force layout for the knowledge graph, shared by the page and the layout
// worker. Large graphs are laid out in a worker so the page stays responsive
// while thousands of propositions settle; small ones settle on the page.
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type Force,
  type SimulationNodeDatum,
} from "d3-force";

export type LayoutNode = SimulationNodeDatum & { r: number; group: number; junction: boolean; degree: number };
type LinkKind = "arrow" | "premise" | "joint";
export type LayoutLink<N> = { source: N | number; target: N | number; kind: LinkKind };
export type LayoutOptions = {
  anchors: { x: number; y: number }[];
  cluster: boolean;
  /** Spacing multiplier: small graphs spread out so labels have room. */
  spread: number;
  alpha: number;
};

/** Graphs with more propositions than this trade some polish for speed. */
export const LARGE = 1500;

/** Runs a force only every few ticks: collisions are costly and change slowly. */
function every<N extends LayoutNode>(force: Force<N, undefined>, ticks: number): Force<N, undefined> {
  let count = 0;
  const f = (alpha: number) => {
    if (count++ % ticks === 0) force(alpha);
  };
  f.initialize = (nodes: N[], random: () => number) => force.initialize?.(nodes, random);
  return f;
}

export function simulate<N extends LayoutNode>(nodes: N[], links: LayoutLink<N>[], o: LayoutOptions) {
  const large = nodes.reduce((n, p) => n + (p.junction ? 0 : 1), 0) > LARGE;
  const { spread, cluster, anchors } = o;
  const anchor = (p: N) => (cluster && !p.junction ? anchors[p.group] || anchors[0] || { x: 0, y: 0 } : { x: 0, y: 0 });
  const pull = (p: N) => (p.junction ? 0.005 : (cluster ? 0.09 : 0.035) / (spread * spread));
  const collide = forceCollide<N>((p) => (p.junction ? 0 : p.r + 3 + 16 * (spread - 1))).strength(0.7);
  // d3's usual link strength, but when grouping, links between sources barely
  // pull: each source stays a compact cluster, its cross-links drawn as long
  // lines, instead of its linked propositions being dragged into spokes.
  const node = (end: N | number) => (typeof end === "number" ? nodes[end] : end);
  const count = new Map<N, number>();
  for (const l of links)
    for (const end of [node(l.source), node(l.target)]) count.set(end, (count.get(end) || 0) + 1);
  const strength = (l: LayoutLink<N>) => {
    const a = node(l.source),
      b = node(l.target);
    const base = 1 / Math.min(count.get(a) || 1, count.get(b) || 1);
    return cluster && a.group !== b.group ? base * 0.01 : base;
  };
  return forceSimulation<N>(nodes)
    .velocityDecay(0.42)
    .alphaMin(0.004)
    .alphaDecay(1 - Math.pow(0.004, 1 / (large ? 200 : 260)))
    .force(
      "link",
      forceLink<N, LayoutLink<N>>(links)
        .distance((l) => (l.kind === "arrow" ? 50 : l.kind === "premise" ? 26 : 32) * spread)
        .strength(strength)
        .iterations(large ? 1 : 2),
    )
    .force(
      "charge",
      forceManyBody<N>()
        .strength((p) => (p.junction ? -6 : -(34 + 5 * Math.sqrt(p.degree)) * spread * spread))
        .theta(large ? 1.2 : 0.9)
        .distanceMax(large ? 260 : 420 * spread),
    )
    .force("collide", large ? every(collide, 2) : collide)
    .force("x", forceX<N>((p) => anchor(p).x).strength(pull))
    .force("y", forceY<N>((p) => anchor(p).y).strength(pull))
    .alpha(o.alpha)
    .stop();
}

// Messages between the page and the layout worker.
export type ToWorker =
  | {
      type: "start";
      generation: number;
      nodes: { r: number; group: number; junction: boolean; degree: number; x: number; y: number }[];
      links: { source: number; target: number; kind: LinkKind }[];
      options: LayoutOptions;
    }
  | { type: "pin"; index: number; x: number; y: number }
  | { type: "unpin"; index: number }
  | { type: "stop" };
export type FromWorker = { type: "positions"; generation: number; positions: Float32Array; alpha: number; running: boolean };
