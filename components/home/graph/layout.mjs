// Works out where the ideas of the home page's graph go and writes graph.json and keys.json:
//   node components/home/graph/layout.mjs
// What an idea rests on is always below it. Fields are side by side, their
// foundations together at the bottom, and the lit chain runs down the middle.
import { readFileSync, writeFileSync } from "node:fs";
import { forceCollide, forceLink, forceManyBody, forceSimulation } from "d3-force";

const at = (name) => new URL(name, import.meta.url);
/** The size of the plane, in its own units. */
const [W, H] = [1600, 1000];
/** The chain that is lit, from the top down. */
const chain = "gd descent ftc mvt rolle evt bw lub cuts rat int nat empty".split(" ");

const fields = [];
const ideas = new Map();
for (const line of readFileSync(at("ideas.txt"), "utf8").split("\n")) {
  if (!line || line.startsWith("//")) continue;
  if (line.startsWith("# ")) {
    fields.push(line.slice(2));
    continue;
  }
  const [key, rest] = line.split(/: (.*)/s);
  const cut = rest.lastIndexOf(" < ");
  if (ideas.has(key)) throw Error(key + " is there twice");
  ideas.set(key, { key, name: cut < 0 ? rest : rest.slice(0, cut), needs: cut < 0 ? [] : rest.slice(cut + 3).split(" "), field: fields.length - 1, over: [] });
}
const nodes = [...ideas.values()];
for (const n of nodes) {
  n.needs = n.needs.map((key) => ideas.get(key) ?? fail(`${n.key} rests on ${key}, which isn't there`));
  for (const d of n.needs) d.over.push(n);
}
function fail(message) {
  throw Error(message);
}
/** How many steps it is above what rests on nothing. */
const climbing = new Set();
function level(n) {
  if (n.level !== undefined) return n.level;
  if (climbing.has(n)) fail(n.key + " rests on itself");
  climbing.add(n);
  return (n.level = n.needs.length ? 1 + Math.max(...n.needs.map(level)) : 0);
}
nodes.forEach(level);
chain.forEach((key, i) => i && (ideas.get(chain[i - 1]).needs.includes(ideas.get(key)) || fail(`${chain[i - 1]} doesn't rest on ${key}`)));

// Height: the chain's links are equally long, and the rest goes by its level between them.
const top = 0.075 * H,
  bottom = 0.965 * H;
const step = (bottom - top) / (chain.length - 1);
const stops = chain.map((key, i) => [ideas.get(key).level, top + i * step]).reverse();
function height(level) {
  const i = stops.findIndex(([l]) => l >= level);
  if (i < 0) return stops.at(-1)[1] - (level - stops.at(-1)[0]) * 7;
  if (!i) return stops[0][1];
  const [[a, ya], [b, yb]] = [stops[i - 1], stops[i]];
  return ya + ((yb - ya) * (level - a)) / (b - a);
}
const middle = 0.575 * W;
/** The chain leans a little, as a stem does. */
const lean = (y) => middle + 62 * Math.sin(((bottom - y) / (bottom - top)) * 2.5) * 0.9 + 14 * Math.sin(((bottom - y) / (bottom - top)) * 7);

// Side by side, each field as wide as it has ideas. They open like a fan from the bottom.
const beside = ["Discrete mathematics", "Number theory", "Algebra", "Linear algebra", "Geometry and topology", "Analysis", "Optimisation and learning", "Probability and statistics"];
const counts = beside.map((name) => nodes.filter((n) => fields[n.field] === name).length);
const all = counts.reduce((a, b) => a + b);
const spans = new Map();
let before = 0;
beside.forEach((name, i) => {
  spans.set(fields.indexOf(name), [before / all, (before + counts[i]) / all]);
  before += counts[i];
});
const smooth = (t) => t * t * (3 - 2 * t);
/** How wide the fan is open at a height, from 0 to 1. */
const open = (y) => 0.16 + 0.84 * smooth(Math.min(1, Math.max(0, (bottom + 40 - y) / (0.62 * H))));
const across = (u, y) => {
  const wide = u * W;
  return middle + (wide - middle) * open(y);
};
const span = (n) => spans.get(n.field) ?? [0.25, 0.85];

let seed = 5;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
for (const n of nodes) {
  n.goal = height(n.level) + (random() - 0.5) * 44;
  // The empty set stands alone at the bottom.
  n.floor = bottom - 34 - 30 * random();
  n.goal = Math.min(n.goal, n.floor - 50 * random());
  const [a, b] = span(n);
  n.u = a + (b - a) * random();
}
// Neighbours stand near each other before anything is pushed apart.
for (let round = 0; round < 60; round++)
  for (const n of nodes) {
    const near = [...n.needs, ...n.over];
    let sum = 0,
      weight = 0;
    for (const m of near) {
      const w = (m.field === n.field ? 1 : 0.25) / Math.sqrt(m.needs.length + m.over.length);
      sum += m.u * w;
      weight += w;
    }
    const [a, b] = span(n);
    if (weight) n.u += 0.4 * (Math.min(b, Math.max(a, sum / weight)) - n.u);
  }
// Within a field, by rank, so that it fills its room.
for (const [i] of fields.entries()) {
  const mine = nodes.filter((n) => n.field === i).sort((a, b) => a.u - b.u);
  const [a, b] = span(mine[0]);
  mine.forEach((n, k) => (n.u = 0.35 * n.u + 0.65 * (a + ((b - a) * (k + 0.5)) / mine.length)));
}
for (const n of nodes) {
  n.y = n.goal;
  n.x = across(n.u, n.y);
}
chain.forEach((key, i) => {
  const n = ideas.get(key);
  n.fy = n.y = top + i * step;
  n.fx = n.x = lean(n.y);
  n.lit = i;
});
const size = (n) => 1.5 + 0.62 * Math.sqrt(n.over.length);
const links = nodes.flatMap((n) => n.needs.map((d) => ({ source: n, target: d })));

/** Keeps to its height, its field, below what rests on it and clear of the chain. */
function keep(alpha) {
  for (const n of nodes) {
    if (n.lit !== undefined) continue;
    n.vy += (n.goal - n.y) * 0.16 * alpha;
    if (n.y > n.floor) n.vy -= (n.y - n.floor) * 0.3;
    // The page has words in the corner at the bottom right.
    if (n.y > 0.5 * H && n.x > 0.72 * W) n.vx -= (n.x - 0.72 * W) * 0.3;
    const [a, b] = span(n);
    const [left, right] = [across(a, n.y), across(b, n.y)];
    if (n.x < left) n.vx += (left - n.x) * 0.08 * alpha;
    if (n.x > right) n.vx += (right - n.x) * 0.08 * alpha;
    n.vx += (across(n.u, n.y) - n.x) * 0.02 * alpha;
  }
  for (const { source: n, target: d } of links) {
    const gap = 9 - (d.y - n.y);
    if (gap <= 0) continue;
    if (n.lit === undefined) n.vy -= gap * 0.3;
    if (d.lit === undefined) d.vy += gap * 0.3;
  }
  // The names of the chain stand on its right, and nothing is under them.
  for (const n of nodes) {
    if (n.lit !== undefined) continue;
    const from = n.x - lean(n.y);
    if (Math.abs(from) < 11) n.vx += (from < 0 ? -11 - from : 11 - from) * 0.4;
    const name = names.find((m) => Math.abs(n.y - m.y) < 13 && n.x > m.x - 4 && n.x < m.x + m.wide);
    if (name) n.vy += (13 - Math.abs(n.y - name.y)) * (n.y < name.y ? -0.4 : 0.4);
  }
}
const names = chain.map((key) => ideas.get(key)).map(({ x, y, name }) => ({ x, y, wide: 26 + name.length * 8.6 }));
const simulation = forceSimulation(nodes)
  .randomSource(random)
  .force("link", forceLink(links).distance(26).strength((l) => (l.source.field === l.target.field ? 0.16 : 0.012) / Math.sqrt(Math.min(l.source.needs.length + l.source.over.length, l.target.needs.length + l.target.over.length))))
  .force("push", forceManyBody().strength(-30).distanceMax(220))
  .force("room", forceCollide((n) => size(n) + 7.5).strength(0.7).iterations(2))
  .force("keep", keep)
  .velocityDecay(0.45)
  .alphaDecay(0.008)
  .stop();
for (let i = 0; i < 900; i++) simulation.tick();
// Nothing is lower than the empty set, and nothing stands below what it rests on.
for (let round = 0; round < 200; round++) {
  for (const n of nodes) if (n.lit === undefined) n.y = Math.min(n.y, n.floor);
  for (const { source: n, target: d } of links) {
    const gap = 5 - (d.y - n.y);
    if (gap <= 0) continue;
    if (n.lit === undefined) n.y -= d.lit === undefined ? gap / 2 : gap;
    if (d.lit === undefined) d.y += n.lit === undefined ? gap / 2 : gap;
  }
}
const wrong = links.filter(({ source, target }) => target.y <= source.y).length;
const index = new Map(nodes.map((n, i) => [n, i]));
const round = (v) => Math.round(v * 10) / 10;
const box = { left: Math.min(...nodes.map((n) => n.x)), right: Math.max(...nodes.map((n) => n.x)), top: Math.min(...nodes.map((n) => n.y)), bottom: Math.max(...nodes.map((n) => n.y)) };
const out = {
  fields,
  chain: chain.map((key) => index.get(ideas.get(key))),
  // Name, field, place, and the numbers of what it rests on.
  ideas: nodes.map((n) => [n.name, n.field, round(n.x - box.left), round(n.y - box.top), n.needs.map((d) => index.get(d))]),
  size: [Math.ceil(box.right - box.left), Math.ceil(box.bottom - box.top)],
};
writeFileSync(at("graph.json"), JSON.stringify(out).replaceAll("],[", "],\n[") + "\n");
writeFileSync(at("keys.json"), JSON.stringify(nodes.map((n) => n.key)) + "\n");
console.log(`${nodes.length} ideas, ${links.length} links, ${wrong} upside down, ${out.size.join(" × ")}`);
