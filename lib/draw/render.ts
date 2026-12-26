// Turns what is on the canvas into what is sent: a small PNG, the text typed
// on it, and the drawing itself so it can be opened again.
import { exportToCanvas, restore } from "@excalidraw/excalidraw";
import { currentAppearance } from "@/lib/appearance";
import { MAX_CUSTOM } from "@/lib/schema/chat";
import { colors, isCustom, LIGHT_SURFACE } from "./palette";
import type { Mark, PadDraft } from "./pads";

// Handwriting stays legible at the size it was drawn. Claude pays by area:
// about 1,200 tokens at 1120 × 840, so large drawings are scaled down.
const LONGEST = 1568;
const SMALLEST = 640;
const PADDING = 24;
const MAX_IMAGE_CHARS = 800_000;
const MAX_SCENE_CHARS = 400_000;

type Elements = Parameters<typeof exportToCanvas>[0];

/** Dark ink on white paper whatever the theme: what a model reads best. */
async function draw(scene: readonly Mark[], accent: string, shrink = 1): Promise<PadDraft["picture"]> {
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
      const scale = shrink * Math.min(LONGEST / long, 2, Math.max(1, SMALLEST / long));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      return { canvas, scale };
    },
  );
  const src = canvas.toDataURL("image/png");
  if (src.length > MAX_IMAGE_CHARS && shrink > 0.25) return draw(scene, accent, shrink / 2);
  return { src, w: canvas.width, h: canvas.height };
}

async function pack(scene: readonly Mark[]): Promise<string | undefined> {
  if (typeof CompressionStream === "undefined") return;
  const zipped = new Blob([JSON.stringify(scene)]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(zipped).arrayBuffer());
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  const data = btoa(text);
  return data.length <= MAX_SCENE_CHARS ? data : undefined;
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
  const [picture, packed] = await Promise.all([draw(scene, accent), pack(scene)]);
  const custom = customOf(scene);
  return { scene, picture, text: typedText(scene), ...(packed ? { packed } : {}), accent, ...(custom.length ? { custom } : {}) };
}

/** Elements stored at any time, as the editor has them now. */
export const restored = (scene: readonly Mark[]) =>
  restore({ elements: scene as unknown as Elements }, null, null, { repairBindings: true }).elements;

/** A draft that starts from a drawing's packed scene. */
export async function open(packed: Blob): Promise<PadDraft> {
  const text = await new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).text();
  const draft = await render(restored(JSON.parse(text)) as unknown as Mark[]);
  if (!draft) throw Error("It is empty.");
  return draft;
}
