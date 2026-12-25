// Lays out large graphs off the page: ticks the simulation as fast as it can
// and posts positions after each slice, so panning and zooming stay smooth
// while thousands of propositions settle.
import { simulate, type FromWorker, type LayoutNode, type ToWorker } from "./graphLayout";

const scope = self as unknown as {
  addEventListener(type: "message", fn: (e: MessageEvent<ToWorker>) => void): void;
  postMessage(message: FromWorker, transfer: Transferable[]): void;
};
let sim: ReturnType<typeof simulate<LayoutNode>> | undefined;
let nodes: LayoutNode[] = [];
let generation = 0;
let timer = 0;

scope.addEventListener("message", ({ data }) => {
  if (data.type === "start") {
    sim?.stop();
    generation = data.generation;
    nodes = data.nodes.map((n) => ({ ...n }));
    sim = simulate(nodes, data.links, data.options);
    schedule();
  } else if (data.type === "pin") {
    const n = nodes[data.index];
    if (!n || !sim) return;
    n.fx = data.x;
    n.fy = data.y;
    if (sim.alphaTarget() === 0) sim.alphaTarget(0.15);
    schedule();
  } else if (data.type === "unpin") {
    const n = nodes[data.index];
    if (n) n.fx = n.fy = null;
    sim?.alphaTarget(0);
  } else {
    sim = undefined;
    clearTimeout(timer);
    timer = 0;
  }
});

const schedule = () => {
  if (!timer) timer = setTimeout(step, 0) as unknown as number;
};

function step() {
  timer = 0;
  if (!sim) return;
  // Short slices keep pins from a dragged proposition responsive.
  const start = performance.now();
  do sim.tick();
  while (performance.now() - start < 12 && sim.alpha() > sim.alphaMin());
  const positions = new Float32Array(nodes.length * 2);
  for (let i = 0; i < nodes.length; i++) {
    positions[i * 2] = nodes[i].x!;
    positions[i * 2 + 1] = nodes[i].y!;
  }
  const running = sim.alpha() > sim.alphaMin() || sim.alphaTarget() > 0;
  scope.postMessage({ type: "positions", generation, positions, alpha: sim.alpha(), running }, [positions.buffer]);
  if (running) schedule();
}
