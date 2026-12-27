// Lays words out as a cloud: each as near to the middle as it fits, the widest
// first, along a flat spiral. The same words always give the same cloud.
export type Box = { w: number; h: number };
export type Placed = { x: number; y: number };
const GAP_X = 14;
const GAP_Y = 2;

export function pack(boxes: Box[], widest: number): { at: Placed[]; w: number; h: number } {
  const at: Placed[] = Array(boxes.length);
  const taken: (Placed & Box)[] = [];
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[b].h - boxes[a].h || boxes[b].w - boxes[a].w || a - b);
  const area = boxes.reduce((n, b) => n + (b.w + GAP_X) * (b.h + GAP_Y), 0);
  // Wider than tall, as words are, but never wider than there is room for.
  const flat = Math.min(1, widest / 2 / Math.sqrt(area)) * 1.5;
  for (const i of order) {
    const { w, h } = boxes[i];
    for (let step = 0; ; step++) {
      const turn = step * 0.35;
      const x = Math.cos(turn) * turn * 2.2 * flat - w / 2;
      const y = Math.sin(turn) * turn * 2.2 - h / 2;
      // Within the width, whatever it costs in height.
      if (w <= widest && (x < -widest / 2 || x + w > widest / 2)) continue;
      if (taken.some((t) => x < t.x + t.w + GAP_X && t.x < x + w + GAP_X && y < t.y + t.h + GAP_Y && t.y < y + h + GAP_Y)) continue;
      taken.push({ x, y, w, h });
      at[i] = { x, y };
      break;
    }
  }
  const left = Math.min(0, ...taken.map((t) => t.x));
  const top = Math.min(0, ...taken.map((t) => t.y));
  return {
    at: at.map(({ x, y }) => ({ x: x - left, y: y - top })),
    w: Math.max(0, ...taken.map((t) => t.x + t.w)) - left,
    h: Math.max(0, ...taken.map((t) => t.y + t.h)) - top,
  };
}
