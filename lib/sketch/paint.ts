// Paints a sketch with the drawing pad's engine: Excalidraw's hand and font, in
// the colours of the page. Only the engine's export is loaded, not its editor.
import { exportToCanvas } from "@excalidraw/excalidraw/scene/export";
import { FONT_FAMILY } from "@excalidraw/excalidraw/constants";
import { mix, SHADES } from "@/lib/draw/palette";
import { style, type Style } from "@/lib/figures/style";
import type { Mark, Picture } from "@/lib/schema/sketch";
import { alone } from "@/lib/maths/lines";
import { widthOf } from "./font";

type Elements = Parameters<typeof exportToCanvas>[0];
const LINE_HEIGHT = 1.25;

/** The hand's chance comes from what is drawn, so the same sketch is always the same picture. */
function seedOf(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 1) + 1;
}

/** What covers lines, and dots, are solid whatever the hand fills with. */
const solid = (mark: { color: string; fill?: string }) => !mark.fill || mark.fill === "$surface" || mark.fill === mark.color;

function element(mark: Mark, i: number, hand: Style["hand"]) {
  const base = {
    id: "mark" + i, angle: 0, opacity: 100, groupIds: [], frameId: null, index: null, boundElements: null, link: null, locked: false, isDeleted: false,
    version: 1, versionNonce: 1, updated: 1, seed: seedOf(i + JSON.stringify(mark)),
    strokeColor: mark.color, backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: hand.wobble, roundness: null,
    ...(hand.twice ? {} : { once: true }), ...(hand.head === 1 ? {} : { headScale: hand.head }),
  };
  const words = { ...base, type: "text", angle: ("turn" in mark && mark.turn ? mark.turn : 0) * (Math.PI / 180), fontFamily: FONT_FAMILY.Excalifont, textAlign: "center", verticalAlign: "middle", containerId: null, autoResize: true, lineHeight: LINE_HEIGHT };
  if (mark.type === "maths") {
    const { type: _, x, y, size, turn: _turn, color: _color, ...formula } = mark;
    const [width, height] = [(mark.w * size) / 1000, ((mark.up + mark.down) * size) / 1000];
    return { ...words, x: x - width / 2, y: y - height / 2, width, height, text: "$", originalText: "$", fontSize: size, typeset: alone(formula) };
  }
  if (mark.type === "text") {
    const [width, height] = [widthOf(mark.text, mark.size), mark.size * LINE_HEIGHT];
    return {
      ...words, x: mark.x - width / 2, y: mark.y - height / 2, width, height, text: mark.text, originalText: mark.text, fontSize: mark.size,
    };
  }
  const look = { ...base, strokeWidth: (mark.width ?? 2) * hand.weight, fillStyle: solid(mark) ? "solid" : hand.fill, strokeStyle: mark.dash ?? "solid", backgroundColor: mark.fill ?? "transparent" };
  if (mark.type !== "path") {
    const { x, y, w: width, h: height } = mark;
    return { ...look, type: mark.type === "rect" ? "rectangle" : "ellipse", x, y, width, height, roundness: mark.type === "rect" && mark.round ? { type: 3 } : null };
  }
  const all = Array.from({ length: mark.points.length / 2 }, (_, k) => [mark.points[2 * k], mark.points[2 * k + 1]]);
  if (mark.close) all.push(all[0]);
  const [[x, y]] = all;
  const points = all.map(([a, b]) => [a - x, b - y]);
  const reach = (k: 0 | 1) => Math.max(...points.map((p) => p[k])) - Math.min(...points.map((p) => p[k]));
  const [startArrowhead, endArrowhead] = mark.ends ?? [null, null];
  return {
    ...look, type: mark.ends ? "arrow" : "line", x, y, width: reach(0), height: reach(1), points,
    roundness: mark.curve ? { type: 2 } : null, lastCommittedPoint: null, startBinding: null, endBinding: null, startArrowhead, endArrowhead, ...(mark.ends ? { elbowed: false } : {}),
  };
}

/** Fillings are shades of their colour: more or less of it. */
function shaded(colors: Record<string, string>, by: number) {
  if (by === 1) return colors;
  const out = { ...colors };
  for (const name of Object.keys(colors)) if (/-(faint|soft)$/.test(name)) out[name] = mix(colors[name.replace(/-\w+$/, "")], colors.$surface, Math.min(1, SHADES[name.endsWith("-soft") ? "-soft" : "-faint"] * by));
  return out;
}

/** `scale` is how many pixels of the canvas a unit of the picture takes. */
export async function paint(picture: Picture, scale: number, usual: Record<string, string>, hand = style().hand): Promise<HTMLCanvasElement> {
  const colors = shaded(usual, hand.shade);
  // Two faint corners, so that the frame is the sketch's own.
  const corner = (x: number, y: number, i: number) => ({ ...element({ type: "rect", x, y, w: 0.01, h: 0.01, color: "$surface" }, i, hand), opacity: 0 });
  const elements = [...picture.marks.map((mark, i) => element(mark, i, hand)), corner(0, 0, -1), corner(picture.w, picture.h, -2)];
  return exportToCanvas(
    elements as unknown as Elements,
    { exportScale: scale },
    { exportBackground: false, viewBackgroundColor: colors.$surface, exportPadding: 0, colors },
    () => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(picture.w * scale));
      canvas.height = Math.max(1, Math.round(picture.h * scale));
      return { canvas, scale };
    },
  );
}
