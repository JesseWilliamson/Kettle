// Turns what is on the canvas into what is sent: a small PNG, the text typed
// on it, and the drawing itself so it can be opened again.
import { exportToCanvas, restore } from "@excalidraw/excalidraw";
import { getCommonBounds } from "@excalidraw/excalidraw/element/bounds";
import { currentAppearance } from "@/lib/appearance";
import { MAX_CUSTOM } from "@/lib/schema/chat";
import { pack, unpack } from "./pack";
import { colors, isCustom, LIGHT_SURFACE } from "./palette";
import type { Frame } from "./board";
import type { Mark, PadDraft } from "./pads";
import type { Box } from "./place";

// Handwriting stays legible at the size it was drawn. Claude pays by area:
// about 1,200 tokens at 1120 × 840, so large drawings are scaled down.
const LONGEST = 1568;
const SMALLEST = 640;
const PADDING = 24;
const MAX_IMAGE_CHARS = 800_000;

type Elements = Parameters<typeof exportToCanvas>[0];

/** Dark ink on white paper whatever the theme: what a model reads best. */
async function draw(scene: readonly Mark[], accent: string, shrink = 1): Promise<{ picture: PadDraft["picture"]; frame: Frame }> {
  let zoom = 1;
  const canvas = await exportToCanvas(
    scene as unknown as Elements,
    { exportScale: 1 },
    {
      exportBackground: true,
      viewBackgroundColor: LIGHT_SURFACE,
      exportPadding: PADDING,
      colors: colors({ dark: false, accent }),
    },
    (w, h) => {
      const long = Math.max(w, h);
      const scale = (zoom = shrink * Math.min(LONGEST / long, 2, Math.max(1, SMALLEST / long)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      return { canvas, scale };
    },
  );
  const src = canvas.toDataURL("image/png");
  if (src.length > MAX_IMAGE_CHARS && shrink > 0.25) return draw(scene, accent, shrink / 2);
  const [x, y] = getCommonBounds(scene as unknown as Elements);
  return { picture: { src, w: canvas.width, h: canvas.height }, frame: [Math.round(x - PADDING), Math.round(y - PADDING), zoom] };
}

/** Lines are drawn around their points, so they need some room. */
const EDGE = 10;
/** A part of the board on its own, dark on white. */
export async function paintPart(scene: readonly Mark[], part: Box, scale: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(part.w * scale));
  canvas.height = Math.max(1, Math.round(part.h * scale));
  // It is read straight back, which the page would have to wait for if the graphics card had painted it.
  const paper = canvas.getContext("2d", { willReadFrequently: true })!;
  paper.fillStyle = LIGHT_SURFACE;
  paper.fillRect(0, 0, canvas.width, canvas.height);
  if (scene.length) {
    const all = await exportToCanvas(
      scene as unknown as Elements,
      { exportScale: 1 },
      { exportBackground: false, viewBackgroundColor: LIGHT_SURFACE, exportPadding: EDGE, colors: colors({ dark: false, accent: currentAppearance().accent }) },
      (w, h) => {
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(w * scale);
        canvas.height = Math.ceil(h * scale);
        return { canvas, scale };
      },
    );
    const [x, y] = getCommonBounds(scene as unknown as Elements);
    paper.drawImage(all, Math.round((x - EDGE - part.x) * scale), Math.round((y - EDGE - part.y) * scale));
  }
  return canvas;
}
/** The same as a PNG in base64: small, for a model that reads what is written there. */
export async function cutOut(scene: readonly Mark[], part: Box): Promise<string> {
  const src = (await paintPart(scene, part, Math.min(2, 768 / Math.max(part.w, part.h)))).toDataURL("image/png");
  return src.slice(src.indexOf(",") + 1);
}

const words = (m: Mark) => m.originalText ?? m.text ?? "";
/** What was typed on the canvas, in reading order. */
export function typedText(scene: readonly Mark[], max = 4000): string {
  return scene
    .filter((m) => m.type === "text" && words(m).trim())
    .sort((a, b) => (Math.abs(a.y - b.y) > Math.min(a.height, b.height) / 2 ? a.y - b.y : a.x - b.x))
    .map((m) => words(m).trim())
    .join("\n")
    .slice(0, max)
    .toWellFormed();
}

/** The colours in it that aren't of the list. */
const customOf = (scene: readonly Mark[]) =>
  [...new Set((scene as readonly (Mark & { strokeColor?: string; backgroundColor?: string })[]).flatMap((m) => [m.strokeColor ?? "", m.backgroundColor ?? ""]))]
    .filter(isCustom)
    .slice(0, MAX_CUSTOM);

/** Everything that would be sent for this state of the canvas. */
export async function render(scene: readonly Mark[]): Promise<PadDraft | undefined> {
  if (!scene.length) return;
  const { accent } = currentAppearance();
  const [{ picture, frame }, packed] = await Promise.all([draw(scene, accent), pack(scene)]);
  const custom = customOf(scene);
  return { scene, picture, frame, text: typedText(scene), ...(packed ? { packed } : {}), accent, ...(custom.length ? { custom } : {}) };
}

/** Elements stored at any time, as the editor has them now. */
export const restored = (scene: readonly Mark[]) =>
  restore({ elements: scene as unknown as Elements }, null, null, { repairBindings: true }).elements;

/** A draft that starts from a drawing's packed scene. */
export async function open(packed: Blob): Promise<PadDraft> {
  const draft = await render(restored((await unpack(packed)) as Mark[]) as unknown as Mark[]);
  if (!draft) throw Error("It is empty.");
  return draft;
}
