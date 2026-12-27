// Handwriting drawn by program: symbols as strokes, for the whiteboard's tests.
import type { Mark } from "@/lib/draw/pads";

type Point = [number, number];
/** In a box 0.6 wide and 1 high, y downwards. */
const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number): Point[] => Array.from({ length: 15 }, (_, i) => {
  const a = ((from + ((to - from) * i) / 14) * Math.PI) / 180;
  return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)];
});
export const STROKES: Record<string, Point[][]> = {
  "0": [arc(0.3, 0.5, 0.26, 0.48, -90, 270)],
  "1": [[[0.12, 0.25], [0.32, 0.02], [0.32, 1]]],
  "2": [[...arc(0.3, 0.27, 0.25, 0.26, 190, 370), [0.05, 0.98], [0.6, 0.97]]],
  "3": [[...arc(0.28, 0.26, 0.24, 0.25, 200, 440), ...arc(0.28, 0.74, 0.27, 0.25, -80, 160)]],
  "4": [[[0.4, 0.02], [0.03, 0.66], [0.6, 0.66]], [[0.42, 0.35], [0.42, 1]]],
  "5": [[[0.12, 0.04], [0.09, 0.45], ...arc(0.28, 0.68, 0.27, 0.29, -120, 150)], [[0.12, 0.04], [0.55, 0.03]]],
  "6": [[[0.46, 0.02], [0.16, 0.4], ...arc(0.3, 0.72, 0.24, 0.27, 200, 560)]],
  "7": [[[0.05, 0.05], [0.56, 0.03], [0.22, 1]]],
  "8": [[...arc(0.3, 0.26, 0.2, 0.24, 90, 450), ...arc(0.3, 0.75, 0.25, 0.25, -90, 270)]],
  "9": [[...arc(0.28, 0.28, 0.23, 0.26, 0, 360), [0.5, 0.35], [0.42, 1]]],
  "+": [[[0.05, 0.55], [0.55, 0.55]], [[0.3, 0.3], [0.3, 0.8]]],
  "-": [[[0.05, 0.55], [0.55, 0.54]]],
  "=": [[[0.05, 0.45], [0.55, 0.44]], [[0.05, 0.65], [0.55, 0.65]]],
  x: [[[0.08, 0.42], [0.52, 1]], [[0.52, 0.42], [0.06, 1]]],
  y: [[[0.08, 0.42], [0.3, 0.8]], [[0.54, 0.42], [0.16, 1.3]]],
  θ: [arc(0.3, 0.5, 0.22, 0.48, -90, 270), [[0.1, 0.5], [0.5, 0.5]]],
  s: [[...arc(0.3, 0.57, 0.18, 0.15, -20, -220), ...arc(0.3, 0.85, 0.2, 0.15, -60, 170)]],
  i: [[[0.3, 0.45], [0.3, 1]], [[0.3, 0.2], [0.31, 0.23]]],
  n: [[[0.1, 0.45], [0.1, 1]], [[0.1, 0.62], ...arc(0.3, 0.62, 0.19, 0.18, 200, 360), [0.5, 1]]],
};

let ids = 0;
export const stroke = (points: Point[], more: object = {}) => {
  const [[x, y]] = points;
  const own = points.map(([a, b]) => [a - x, b - y]);
  const reach = (k: 0 | 1) => Math.max(...own.map((p) => p[k])) - Math.min(...own.map((p) => p[k]));
  return { id: "ink" + ++ids, type: "freedraw", x, y, width: reach(0), height: reach(1), points: own, pressures: [], simulatePressure: true, strokeColor: "$ink", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], seed: ids, version: 1, versionNonce: ids, isDeleted: false, ...more } as unknown as Mark;
};
/** A line of symbols. A space leaves a gap. */
export function handwritten(text: string, x: number, y: number, high = 40, more: object = {}): Mark[] {
  let at = x;
  return [...text].flatMap((c) => {
    const strokes = (STROKES[c] ?? []).map((points) => stroke(points.map(([a, b]): Point => [at + a * high, y + b * high]), more));
    at += high * (c === " " ? 0.4 : 0.85);
    return strokes;
  });
}
export const shape = (type: string, x: number, y: number, width: number, height: number, more: object = {}) => ({ id: type + ++ids, type, x, y, width, height, strokeColor: "$ink", backgroundColor: "transparent", ...more }) as unknown as Mark;
