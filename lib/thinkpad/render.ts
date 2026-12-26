// Turns states of the canvas into what is sent: small PNGs on white paper,
// the text typed on it, and the drawing itself so it can be opened again.
import "./asset-path";
import { exportToCanvas, restoreElements } from "@excalidraw/excalidraw";
import type { PadDraft } from "./pads";
import { typedText, type Chosen, type Mark } from "./snapshots";
import type { Shot, Work } from "./types";

// Handwriting stays legible at the size it was drawn. Claude pays by area:
// about 1,200 tokens at 1120 × 840, so large drawings are scaled down.
const LONGEST = { finished: 1568, earlier: 1092 };
const SMALLEST = 640;
const PADDING = 24;
const MAX_IMAGE_CHARS = 800_000;
const MAX_SCENE_CHARS = 400_000;

const seconds = (ms: number) => Math.round(ms / 1000);
/** The same state is drawn once. */
const drawn = new WeakMap<readonly Mark[], Map<number, Promise<Omit<Shot, "at" | "change">>>>();

async function draw(scene: readonly Mark[], longest: number, shrink = 1): Promise<Omit<Shot, "at" | "change">> {
  const canvas = await exportToCanvas({
    elements: scene as unknown as Parameters<typeof exportToCanvas>[0]["elements"],
    appState: { exportBackground: true, viewBackgroundColor: "#ffffff", exportWithDarkMode: false },
    files: null,
    exportPadding: PADDING,
    getDimensions: (w: number, h: number) => {
      const long = Math.max(w, h);
      const scale = shrink * Math.min(longest / long, 2, Math.max(1, SMALLEST / long));
      return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)), scale };
    },
  });
  const src = canvas.toDataURL("image/png");
  if (src.length > MAX_IMAGE_CHARS && shrink > 0.25) return draw(scene, longest, shrink / 2);
  return { src, w: canvas.width, h: canvas.height };
}
function picture(scene: readonly Mark[], longest: number) {
  let sizes = drawn.get(scene);
  if (!sizes) drawn.set(scene, (sizes = new Map()));
  let image = sizes.get(longest);
  if (!image) sizes.set(longest, (image = draw(scene, longest)));
  return image;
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
/** Everything that would be sent for these states, the finished one last. */
export async function render(states: Chosen[]): Promise<Work | undefined> {
  const last = states.at(-1);
  if (!last) return;
  const shots = await Promise.all(
    states.map(async (s): Promise<Shot> => ({
      ...(await picture(s.scene, s === last ? LONGEST.finished : LONGEST.earlier)),
      at: seconds(s.at),
      ...(s.change ? { change: s.change } : {}),
    })),
  );
  const scene = await pack(last.scene);
  return { shots, text: typedText(last.scene), ...(scene ? { scene } : {}) };
}

/** A draft that starts from a drawing's packed scene. */
export async function open(packed: Blob): Promise<PadDraft> {
  const text = await new Response(packed.stream().pipeThrough(new DecompressionStream("gzip"))).text();
  const scene = restoreElements(JSON.parse(text), null) as unknown as Mark[];
  const work = await render([{ scene, at: 0 }]);
  if (!work) throw Error("It is empty.");
  return { saved: { moments: [], scene, at: 0 }, work };
}
