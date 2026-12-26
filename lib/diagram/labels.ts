// Where labels go: beside what they name, clear of each other, of points and of
// lines where that is possible, and inside the drawing. A label stays on the
// side it is on until another is clearly better, so it doesn't flicker while
// something moves.
export type Rect = { x: number; y: number; w: number; h: number };
export type Line = [number, number, number, number];
/** Words that were placed, with the size of their letters. */
export type Word = Rect & { text: string; size: number };
export type Wanted = {
  key: string;
  w: number;
  h: number;
  /** Centres to choose from, the best first. */
  spots: { x: number; y: number; cost?: number }[];
};
export const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
/** How much of a line is inside a box, in pixels. */
export function through([x1, y1, x2, y2]: Line, r: Rect) {
  let [from, to] = [0, 1];
  const [dx, dy] = [x2 - x1, y2 - y1];
  for (const [p, q] of [[-dx, x1 - r.x], [dx, r.x + r.w - x1], [-dy, y1 - r.y], [dy, r.y + r.h - y1]]) {
    if (!p) {
      if (q < 0) return 0;
      continue;
    }
    if (p < 0) from = Math.max(from, q / p);
    else to = Math.min(to, q / p);
    if (from >= to) return 0;
  }
  return (to - from) * Math.hypot(dx, dy);
}

export function placeLabels(wanted: Wanted[], lines: Line[], dots: { x: number; y: number; r: number }[], size: { width: number; height: number }, before: Map<string, number> = new Map(), /** Where something is already. */ occupied: Rect[] = []) {
  const taken: Rect[] = [...occupied];
  const out = new Map<string, { x: number; y: number; choice: number }>();
  for (const { key, w, h, spots } of wanted) {
    let best = { x: 0, y: 0, choice: -1 };
    let least = Infinity;
    spots.forEach((s, i) => {
      // Moved in from the edge before it counts as outside.
      const x = Math.min(size.width - w / 2 - 2, Math.max(w / 2 + 2, s.x));
      const y = Math.min(size.height - h / 2 - 2, Math.max(h / 2 + 2, s.y));
      const box = { x: x - w / 2, y: y - h / 2, w, h };
      let cost = (s.cost ?? 0) + i * 0.5 + 3 * (Math.abs(x - s.x) + Math.abs(y - s.y));
      for (const t of taken) cost += overlap(box, { x: t.x - 2, y: t.y - 1, w: t.w + 4, h: t.h + 2 }) * 2;
      for (const d of dots) cost += overlap(box, { x: d.x - d.r, y: d.y - d.r, w: 2 * d.r, h: 2 * d.r }) * 1.5;
      for (const l of lines) cost += through(l, box) * 1.2;
      if (before.get(key) === i) cost -= 10;
      if (cost < least) [best, least] = [{ x, y, choice: i }, cost];
    });
    if (best.choice < 0) continue;
    const box = { x: best.x - w / 2, y: best.y - h / 2, w, h };
    // On top of another neither can be read, so the less important one goes.
    if (taken.some((t) => overlap(box, t) > 0.3 * Math.min(w * h, t.w * t.h))) continue;
    taken.push(box);
    out.set(key, best);
  }
  return out;
}

/** The keys of labels that find no place, or only one a good way off or over another. */
export function crowdedLabels(wanted: Wanted[], lines: Line[], dots: { x: number; y: number; r: number }[], size: { width: number; height: number }) {
  const placed = placeLabels(wanted, lines, dots, size);
  const boxes = wanted.map(({ key, w, h }) => ({ key, w, h, x: (placed.get(key)?.x ?? 0) - w / 2, y: (placed.get(key)?.y ?? 0) - h / 2 }));
  return boxes.filter((b) => !placed.has(b.key) || boxes.some((o) => o.key !== b.key && placed.has(o.key) && overlap(b, o) > 0.12 * b.w * b.h)).map((b) => b.key);
}
