import { expect, test } from "vitest";
import { heights, physics, type Body, type Forces } from "./graph-layout";
import { defaults } from "./graph-data";

/** "A > B" is a link from A up to B; "A + B > C" needs both. "A - B" is a flat one, as a note's. */
function graph(text: string, loose = 0) {
  const parts = text.split(",").map((t) => t.trim());
  const names = [...new Set(parts.flatMap((p) => p.split(/ [>+-] /)))];
  const at = new Map(names.map((n, i) => [n, i]));
  const links = parts.flatMap((p) => {
    const [from, to] = p.split(/ [>-] /);
    return from.split(" + ").map((f) => ({ from: at.get(f)!, to: at.get(to)!, flat: p.includes(" - ") }));
  });
  return { names, links, count: names.length + loose };
}
type Graph = Pick<ReturnType<typeof graph>, "links" | "count">;
function lay({ links, count }: Graph, forces: Partial<Forces> = {}, ticks = 304) {
  const bodies = Array.from({ length: count }, (): Body => ({}));
  const p = physics<Body>();
  p.load(bodies, links.map((l) => ({ source: bodies[l.from], target: bodies[l.to], flat: l.flat })));
  p.tune({ ...defaults, ...forces }, 1);
  const run = (n: number) => {
    for (let i = 0; i < n; i++) p.sim.tick();
  };
  run(ticks);
  return { bodies, run, p };
}
/** The part of the links that point up, by how much their ends differ in height. */
const upward = ({ links }: Graph, bodies: Body[], by = 0) =>
  links.filter((l) => !l.flat && bodies[l.from].y! - bodies[l.to].y! > by).length / links.filter((l) => !l.flat).length;
const mean = (all: number[]) => all.reduce((s, n) => s + n, 0) / all.length;
const speed = (bodies: Body[]) => Math.max(...bodies.map((b) => Math.hypot(b.vx!, b.vy!)));
/** Subjects of 24 ideas with one to three premises among the last few, and ideas that nothing rests on. */
function subjects(count: number, seed = 7): Graph {
  let s = seed;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const links: Graph["links"] = [];
  for (let first = 0; first < count; first += 24) {
    const used: number[] = [];
    for (let to = first; to < Math.min(count, first + 24); to++) {
      if (rand() < 0.3) continue;
      if (used.length > 1 && rand() > 0.2)
        for (const back of new Set([1, 2, 3].slice(0, 1 + Math.floor(rand() ** 2 * 3)).map(() => Math.floor(rand() * Math.min(6, used.length)))))
          links.push({ from: used[used.length - 1 - back], to, flat: false });
      used.push(to);
    }
  }
  return { links, count };
}

const height = (text: string) => {
  const { names, links, count } = graph(text);
  const all = heights(count, links.map((l) => [l.from, l.to]));
  return Object.fromEntries(names.map((n, i) => [n, all.height[i]]));
};

test("heights count the steps from the foundations, by the longest way", () => {
  expect(height("A > B, B > C, C > D")).toEqual({ A: 0, B: 1, C: 2, D: 3 });
  // Above the highest of its premises, not just above one of them.
  expect(height("A > B, B + New > C, A > C")).toEqual({ A: 0, B: 1, New: 0, C: 2 });
  // Each argument starts from its own foundations.
  expect(height("A > B, B > C, X > Y")).toEqual({ A: 0, B: 1, C: 2, X: 0, Y: 1 });
});

test("what rests on itself in a circle is all at one height", () => {
  expect(height("Under > A, A > B, B > C, C > A, B > Over")).toEqual({ Under: 0, A: 1, B: 1, C: 1, Over: 2 });
  expect(height("A > B, B > A, B > X, X > Y, Y > X, Y > Top")).toEqual({ A: 0, B: 0, X: 1, Y: 1, Top: 2 });
  expect(height("A > A, A > B")).toEqual({ A: 0, B: 1 });
  const { circle } = heights(4, [[0, 1], [1, 2], [2, 1], [2, 3]]);
  expect(circle[1]).toBe(circle[2]);
  expect(new Set(circle).size).toBe(3);
});

test("a chain of any length has its heights", () => {
  const { height } = heights(50_000, Array.from({ length: 49_999 }, (_, i) => [i, i + 1]));
  expect(height.at(-1)).toBe(49_999);
});

test("chains run upwards, and foundations come to lie at the bottom", () => {
  const g = subjects(120);
  const off = lay(g, { rise: 0 }).bodies;
  const on = lay(g).bodies;
  expect(upward(g, off), "without the force, up is as good as down").toBeLessThan(0.65);
  expect(upward(g, on)).toBeGreaterThan(0.96);
  expect(upward(g, on, 60), "and clearly so").toBeGreaterThan(0.85);
  // Not only within an argument: the more steps up, the higher in the picture.
  const { height } = heights(g.count, g.links.map((l) => [l.from, l.to]));
  const linked = [...new Set(g.links.flatMap((l) => [l.from, l.to]))];
  const levels = (bodies: Body[]) =>
    [0, 1, 2, 3].map((steps) => mean(linked.filter((i) => Math.min(3, height[i]) === steps).map((i) => -bodies[i].y!)));
  const [lowest, , , highest] = levels(on);
  expect(levels(on)).toEqual(levels(on).sort((a, b) => a - b));
  expect(highest - lowest).toBeGreaterThan(400);
});

test("a stronger setting lifts higher, a weak one only leans", () => {
  const g = subjects(120);
  const share = [0.1, 0.3, 0.75].map((rise) => upward(g, lay(g, { rise }).bodies));
  expect(share).toEqual([...share].sort((a, b) => a - b));
  expect(share[0]).toBeLessThan(0.85);
  const tall = [0.3, 0.75, 1].map((rise) => {
    const y = lay(g, { rise }).bodies.map((b) => b.y!);
    return Math.max(...y) - Math.min(...y);
  });
  expect(tall).toEqual([...tall].sort((a, b) => a - b));
});

test("a long chain climbs all the way", () => {
  const steps = graph(Array.from({ length: 14 }, (_, i) => i + " > " + (i + 1)).join(", "), 10);
  expect(upward(steps, lay(steps, { rise: 0 }).bodies)).toBeLessThan(0.8);
  expect(upward(steps, lay(steps).bodies, 20)).toBe(1);
});

test("all premises of a joint chain are below its conclusion, also when that is a premise itself", () => {
  const g = graph("A + B + C > D, D + E > F, A > F");
  expect(upward(g, lay(g).bodies, 60)).toBe(1);
});

test("a circle comes to rest, however long it is kept warm", () => {
  const g = graph("A > B, B > C, C > D, D > E, E > A, X > Y, Y > X, Under > A, C > Over, Over > X");
  const { bodies, run, p } = lay(g, { rise: 1 });
  p.sim.alphaTarget(0.3).alpha(0.3);
  run(1500);
  const was = bodies.map((b) => ({ x: b.x!, y: b.y! }));
  run(500);
  expect(speed(bodies)).toBeLessThan(0.5);
  bodies.forEach((b, i) => expect(Math.hypot(b.x! - was[i].x, b.y! - was[i].y), "it neither turns nor drifts").toBeLessThan(2));
  expect(Math.abs(mean(bodies.map((b) => b.y!)))).toBeLessThan(80);
  // What leads into and out of a circle still points up.
  const [under, over] = [g.names.indexOf("Under"), g.names.indexOf("Over")];
  expect(bodies[under].y!).toBeGreaterThan(bodies[g.names.indexOf("A")].y!);
  expect(bodies[over].y!).toBeLessThan(bodies[g.names.indexOf("C")].y!);
});

test("it moves neither what a note holds nor what is in no chain", () => {
  const g = graph("Note - A, Note - B, Note - C, Other - C", 12);
  expect(lay(g, { rise: 1 }).bodies).toEqual(lay(g, { rise: 0 }).bodies);
});

test("a change of strength moves the graph, but never flings it", () => {
  const g = subjects(120);
  const pace = (from: Partial<Forces>, to: Partial<Forces>) => {
    const { bodies, run, p } = lay(g, from);
    p.tune({ ...defaults, ...to }, 0.3);
    let top = 0;
    for (let i = 0; i < 60; i++) {
      const was = bodies.map((b) => [b.x!, b.y!]);
      run(1);
      bodies.forEach((b, k) => (top = Math.max(top, Math.hypot(b.x! - was[k][0], b.y! - was[k][1]))));
    }
    return top;
  };
  // No faster than the sliders beside it.
  expect(pace({ rise: 0 }, { rise: 0.75 })).toBeLessThan(pace({ rise: 0 }, { rise: 0, center: 1 }));
  expect(pace({ rise: 0.75 }, { rise: 0.8 })).toBeLessThan(15);
});

test("switched off, it leaves nothing behind", () => {
  const g = subjects(48);
  const { bodies, run, p } = lay(g, { rise: 1 });
  p.tune({ ...defaults, rise: 0 }, 1);
  const same = bodies.map((b): Body => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy }));
  const fresh = physics<Body>();
  fresh.load(same, g.links.map((l) => ({ source: same[l.from], target: same[l.to], flat: true })));
  fresh.tune({ ...defaults, rise: 0 }, 1);
  run(50);
  for (let i = 0; i < 50; i++) fresh.sim.tick();
  expect(same.map((b) => [b.x, b.y])).toEqual(bodies.map((b) => [b.x, b.y]));
});
