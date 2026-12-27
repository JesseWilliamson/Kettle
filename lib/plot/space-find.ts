// What is at a place on the screen, and where the labels of rows go.
import type { Shown } from "./space";
import type { Box } from "./solids";
import { moved, placeIn, seen, sight, type Eye, type V3, type Written } from "./space-view";

/** How near the pointer has to be to a point and to a curve, in pixels. */
const NEAR = { point: 14, curve: 9 };
const inside = (p: V3) => p.every((v) => Math.abs(v) <= 1.0001);
const into = ({ box }: Shown, to: Box) => {
  const { scale, shift } = moved(box, to);
  return (at: Float32Array, i: number) => [at[3 * i] * scale[0] + shift[0], at[3 * i + 1] * scale[1] + shift[1], at[3 * i + 2] * scale[2] + shift[2]] as V3;
};

/** The nearest thing there: a point before a curve before a surface, unless a surface hides it. */
export function find(eye: Eye, box: Box, things: readonly Shown[], x: number, y: number, clear: boolean) {
  const { from, to } = sight(eye, x, y);
  type Hit = { row: string; p: V3; near: number };
  let surface: Hit | undefined;
  for (const { row, built, box: made } of things) {
    if (built.as !== "mesh") continue;
    const { at, index } = built.mesh;
    // The line of sight in the box it was made for, where its corners are.
    const { scale, shift } = moved(made, box);
    const [ox, oy, oz] = from.map((v, k) => (v - shift[k]) / scale[k]);
    const [dx, dy, dz] = to.map((v, k) => v / scale[k]);
    // Written out, since this runs for every triangle each time the pointer moves.
    for (let i = 0; i < index.length; i += 3) {
      const a = 3 * index[i];
      const b = 3 * index[i + 1];
      const c = 3 * index[i + 2];
      const ux = at[b] - at[a];
      const uy = at[b + 1] - at[a + 1];
      const uz = at[b + 2] - at[a + 2];
      const vx = at[c] - at[a];
      const vy = at[c + 1] - at[a + 1];
      const vz = at[c + 2] - at[a + 2];
      const px = dy * vz - dz * vy;
      const py = dz * vx - dx * vz;
      const pz = dx * vy - dy * vx;
      const det = ux * px + uy * py + uz * pz;
      if (!det) continue;
      const tx = ox - at[a];
      const ty = oy - at[a + 1];
      const tz = oz - at[a + 2];
      const u = (tx * px + ty * py + tz * pz) / det;
      if (u < 0 || u > 1) continue;
      const qx = ty * uz - tz * uy;
      const qy = tz * ux - tx * uz;
      const qz = tx * uy - ty * ux;
      const v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const t = (vx * qx + vy * qy + vz * qz) / det;
      if (!(t > 0) || (surface && t >= surface.near)) continue;
      const p = from.map((o, k) => o + to[k] * t) as V3;
      if (inside(p) && inside([ox + dx * t, oy + dy * t, oz + dz * t])) surface = { row, p, near: t };
    }
  }
  let best: (Hit & { off: number; point: boolean }) | undefined;
  const front = surface ? seen(eye, surface.p).near : -Infinity;
  const offer = (row: string, p: V3, reach: number, point: boolean) => {
    const first = point ? -100 : 0;
    if (!inside(p)) return;
    const s = seen(eye, p);
    const off = Math.hypot(s.x - x, s.y - y);
    if (off > reach || (!clear && s.near < front - 0.06)) return;
    if (!best || off + first < best.off) best = { row, p, near: s.near, off: off + first, point };
  };
  for (const thing of things) {
    const { built, row } = thing;
    const place = into(thing, box);
    if (built.as === "points") for (let i = 0; i < built.at.length / 3; i++) offer(row, place(built.at, i), NEAR.point, true);
    if (built.as !== "trail") continue;
    const { at, starts } = built.trail;
    for (let i = 0; i < starts.length; i++)
      for (let k = starts[i]; k + 1 < (starts[i + 1] ?? at.length / 3); k++) {
        const [a, b] = [place(at, k), place(at, k + 1)];
        const [p, q] = [seen(eye, a), seen(eye, b)];
        const [ux, uy] = [q.x - p.x, q.y - p.y];
        const size = ux * ux + uy * uy;
        const t = size ? Math.min(1, Math.max(0, ((x - p.x) * ux + (y - p.y) * uy) / size)) : 0;
        if (Math.hypot(p.x + ux * t - x, p.y + uy * t - y) > NEAR.curve) continue;
        offer(row, a.map((v, n) => v + (b[n] - v) * t) as V3, NEAR.curve + 1, false);
      }
  }
  const hit = best ?? surface;
  if (!hit) return;
  const [px, py, pz] = placeIn(box, hit.p);
  return { row: hit.row, x: px, y: py, z: pz, point: best?.point ?? false };
}

/** Where to write what rows are called: beside each point, along the middle of a curve, over the top of a surface. */
export function labels(eye: Eye, box: Box, things: readonly Shown[], width: (text: string) => number, taken: readonly Written[], clear = false) {
  // Of a point behind a surface the name isn't seen either. Looking takes a moment, so not for a whole crowd of them.
  const surfaces = things.filter((t) => t.built.as === "mesh");
  let looks = clear || !surfaces.length ? 0 : 24;
  const made: (Written & { color: string })[] = [];
  for (const thing of things) {
    const { look, words, built } = thing;
    if (!words?.length) continue;
    const place = into(thing, box);
    const at: V3[] = [];
    if (built.as === "points") for (let i = 0; i < Math.min(200, built.at.length / 3); i++) at.push(place(built.at, i));
    else {
      const all = built.as === "trail" ? built.trail.at : built.mesh.at;
      const there = Array.from({ length: all.length / 3 }, (_, i) => place(all, i)).filter(inside);
      // Always the same place of it, however it is turned.
      if (there.length) at.push(built.as === "trail" ? there[there.length >> 1] : there.reduce((a, b) => (b[2] > a[2] + 1e-6 ? b : a)));
    }
    const h = 15;
    for (const [i, p] of at.entries()) {
      const text = (typeof words === "string" ? words : (words[i] ?? "")).trim();
      if (!text || !inside(p)) continue;
      const w = width(text);
      const { x, y } = seen(eye, p);
      if (built.as === "points" && looks-- > 0 && !find(eye, box, [thing, ...surfaces], x, y, false)?.point) continue;
      const beside = [[0, -1], [1, 0], [-1, 0], [0, 1]].map(([a, b]) => ({ text, w, h, name: true, color: look.color, x: x + a * (w / 2 + 10), y: y + b * (h / 2 + 8) }));
      const free = beside.find((t) => t.x - w / 2 > 2 && t.x + w / 2 < eye.w - 2 && [...taken, ...made].every((o) => Math.abs(o.x - t.x) >= (o.w + w) / 2 + 4 || Math.abs(o.y - t.y) >= (o.h + h) / 2));
      if (free) made.push(free);
    }
  }
  return made;
}
