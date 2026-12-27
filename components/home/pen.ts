// Draws a sketch as a hand would, one mark after another. The marks are painted
// by the app's own hand (lib/sketch/paint.ts), and shown as far as the pen is.
import type { Mark, Picture } from "@/lib/schema/sketch";
import { widthOf } from "@/lib/sketch/font";
import { paint } from "@/lib/sketch/paint";

/** Pixels of the picture a second. */
const SPEED = 900;
const PAUSE_MS = 40;
/** How far arrowheads and a loose hand reach past the points of a mark. */
const EDGE = 32;

type Box = { x: number; y: number; w: number; h: number };
const pairs = (points: number[]) => Array.from({ length: points.length / 2 }, (_, i) => [points[2 * i], points[2 * i + 1]] as const);
function boxOf(mark: Mark): Box {
  if (mark.type === "rect" || mark.type === "ellipse") return mark;
  if (mark.type === "path") {
    const [xs, ys] = [pairs(mark.points).map(([x]) => x), pairs(mark.points).map(([, y]) => y)];
    const [x, y] = [Math.min(...xs), Math.min(...ys)];
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }
  const w = mark.type === "text" ? widthOf(mark.text, mark.size) : (mark.w * mark.size) / 1000;
  return { x: mark.x - w / 2, y: mark.y - mark.size, w, h: mark.size * 2 };
}
const moved = (mark: Mark, x: number, y: number): Mark =>
  mark.type === "path" ? { ...mark, points: mark.points.map((n, i) => n - (i % 2 ? y : x)) } : { ...mark, x: mark.x - x, y: mark.y - y };

/** The way the pen goes, or nothing for words, which appear from left to right. */
function wayOf(mark: Mark): (readonly [number, number])[] | undefined {
  if (mark.type === "path") {
    const way = pairs(mark.points);
    return mark.close ? [...way, way[0]] : way;
  }
  if (mark.type !== "rect" && mark.type !== "ellipse") return;
  const { x, y, w, h } = mark;
  if (mark.type === "rect") return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]];
  return Array.from({ length: 49 }, (_, i) => {
    const a = (i / 48 - 0.3) * 2 * Math.PI;
    return [x + (w / 2) * (1 + Math.cos(a)), y + (h / 2) * (1 + Math.sin(a))] as const;
  });
}

type Stroke = { image: HTMLCanvasElement; x: number; y: number; box: Box; way?: ReturnType<typeof wayOf>; lengths: number[]; ms: number; filled: boolean };

/** Paints every mark on a canvas just large enough for it. `sharp` is pixels per unit. */
const strokes = (picture: Picture, sharp: number, ink: Record<string, string>): Promise<Stroke[]> =>
  Promise.all(
    picture.marks.map(async (mark) => {
      const box = boxOf(mark);
      const [x, y] = [Math.floor((box.x - EDGE) * sharp), Math.floor((box.y - EDGE) * sharp)];
      const image = await paint({ w: box.w + 2 * EDGE, h: box.h + 2 * EDGE, marks: [moved(mark, x / sharp, y / sharp)] }, sharp, ink);
      const way = wayOf(mark);
      const lengths = way ? way.slice(1).map(([ax, ay], i) => Math.hypot(ax - way[i][0], ay - way[i][1])) : [box.w * 1.6];
      const ms = Math.max(140, Math.min(1100, (lengths.reduce((a, b) => a + b, 0) / SPEED) * 1000));
      return { image, x, y, box, way, lengths, ms, filled: "fill" in mark && !!mark.fill };
    }),
  );

/** Leaves of a stroke's picture what the pen has been over. */
function cover(pen: CanvasRenderingContext2D, { x, y, box, way, lengths, filled }: Stroke, sharp: number, done: number) {
  pen.setTransform(sharp, 0, 0, sharp, -x, -y);
  if (!way) return pen.fillRect(box.x - EDGE, box.y - EDGE, EDGE + (box.w + EDGE) * done, box.h + 2 * EDGE);
  let left = lengths.reduce((a, b) => a + b, 0) * done;
  // Wide enough for a loose hand; but the colour inside comes later.
  pen.lineWidth = filled ? 13 : 26;
  pen.lineCap = pen.lineJoin = "round";
  pen.beginPath();
  pen.moveTo(...way[0]);
  for (let i = 0; i < lengths.length && left > 0; i++) {
    const part = Math.min(1, left / (lengths[i] || 1));
    pen.lineTo(way[i][0] + (way[i + 1][0] - way[i][0]) * part, way[i][1] + (way[i + 1][1] - way[i][1]) * part);
    left -= lengths[i];
  }
  pen.stroke();
}

/** Draws on `el`, at once or as a pen would. Resolves when it is finished; `live` says whether to go on. */
export async function drawOn(el: HTMLCanvasElement, picture: Picture, sharp: number, ink: Record<string, string>, atOnce: boolean, live: () => boolean) {
  const all = await strokes(picture, sharp, ink);
  if (!live()) return;
  const [width, height] = [Math.round(picture.w * sharp), Math.round(picture.h * sharp)];
  const page = document.createElement("canvas");
  const part = document.createElement("canvas");
  el.width = page.width = width;
  el.height = page.height = height;
  // What is finished stays on `page`; only the stroke in hand is worked out anew.
  const [show, keep, now] = [el, page, part].map((c) => c.getContext("2d")!);
  const finish = ({ image, x, y }: Stroke) => keep.drawImage(image, x, y);
  const copy = () => {
    show.clearRect(0, 0, width, height);
    show.drawImage(page, 0, 0);
  };
  if (atOnce) {
    all.forEach(finish);
    return copy();
  }
  let began = performance.now();
  for (const stroke of all) {
    const { image, x, y, ms, filled } = stroke;
    part.width = image.width;
    part.height = image.height;
    for (let t = 0; t < ms; ) {
      t = (await new Promise<number>(requestAnimationFrame)) - began;
      if (!live()) return;
      const done = Math.max(0, Math.min(1, t / ms));
      now.setTransform(1, 0, 0, 1, 0, 0);
      now.globalCompositeOperation = "source-over";
      now.clearRect(0, 0, part.width, part.height);
      now.drawImage(image, 0, 0);
      now.globalCompositeOperation = "destination-in";
      cover(now, stroke, sharp, done * (2 - done));
      copy();
      // Colour runs in once most of the edge is there.
      if (filled) {
        show.globalAlpha = Math.max(0, done * 2 - 1) ** 2;
        show.drawImage(image, x, y);
        show.globalAlpha = 1;
      }
      show.drawImage(part, x, y);
    }
    finish(stroke);
    began += ms + PAUSE_MS;
  }
  copy();
}
