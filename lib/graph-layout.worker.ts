// Runs the graph's physics off the page. It ticks only when the page asks, so
// the motion keeps the page's pace; see graph-layout.ts.
import { physics, type Body, type FromWorker, type ToWorker } from "./graph-layout";

const scope = self as unknown as {
  addEventListener(type: "message", fn: (e: MessageEvent<ToWorker>) => void): void;
  postMessage(message: FromWorker, transfer: Transferable[]): void;
};
const p = physics<Body>();
let nodes: Body[] = [];
let run = 0;
let changes = 0;

scope.addEventListener("message", ({ data }) => {
  switch (data.type) {
    case "start": {
      const s = data.state;
      nodes = Array.from({ length: s.length / 4 }, (_, i) => ({
        x: s[i * 4],
        y: s[i * 4 + 1],
        vx: s[i * 4 + 2],
        vy: s[i * 4 + 3],
      }));
      const links = [];
      for (let i = 0; i < data.links.length; i += 3)
        links.push({ source: nodes[data.links[i]], target: nodes[data.links[i + 1]], flat: !!data.links[i + 2] });
      run = data.run;
      changes = 0;
      p.load(nodes, links);
      p.gather(data.crowds, data.settle ? Infinity : undefined);
      p.tune(data.forces, data.alpha);
      if (data.settle) p.settle();
      return post();
    }
    case "tune":
      changes++;
      return p.tune(data.forces, data.alpha);
    case "tick":
      if (p.active()) p.sim.tick();
      return post();
    case "hold":
      changes++;
      return p.hold(nodes[data.index], data.x, data.y);
    case "release":
      changes++;
      return p.release(nodes[data.index]);
    case "fling":
      changes++;
      Object.assign(nodes[data.index], { vx: data.vx, vy: data.vy });
  }
});

function post() {
  const state = new Float64Array(nodes.length * 4);
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    state[i * 4] = n.x!;
    state[i * 4 + 1] = n.y!;
    state[i * 4 + 2] = n.vx!;
    state[i * 4 + 3] = n.vy!;
  }
  scope.postMessage({ run, state, changes, alpha: p.sim.alpha(), active: p.active() }, [state.buffer]);
}
