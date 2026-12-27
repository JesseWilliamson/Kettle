// The pictures people put on a plot. They are kept in the plot itself, as data,
// so they are made small first; nothing is ever fetched from another address.
import { MOST_PICTURE } from "./state";

type Known = { image: HTMLImageElement; ready: boolean; done: Promise<void> };
const known = new Map<string, Known>();
const waiting = new Set<() => void>();
/** As many as are kept ready, beside those that are asked for. */
const MOST = 24;

function load(src: string): Known {
  let one = known.get(src);
  if (one) return one;
  const image = new Image();
  image.src = src;
  const made: Known = {
    image,
    ready: false,
    done: image.decode().then(
      () => {
        made.ready = true;
        waiting.forEach((run) => run());
      },
      () => console.warn("plot: a picture couldn’t be read"),
    ),
  };
  known.set(src, (one = made));
  for (const old of known.keys()) if (known.size > MOST && old !== src) known.delete(old);
  return one;
}
/** Ready to be painted, or nothing until it is. */
export const pictureOf = (src: string) => {
  const { image, ready } = load(src);
  return ready ? image : undefined;
};
/** Once all of them can be painted. */
export const picturesReady = (all: readonly string[]) => Promise.all(all.map((src) => load(src).done));
/** Tells when one more can be painted. Gives back what ends it. */
export function onPicture(run: () => void) {
  waiting.add(run);
  return () => void waiting.delete(run);
}

const urlOf = (canvas: HTMLCanvasElement, type: string, quality: number) => canvas.toDataURL(type, quality);
/** A picture from a file, as small as `room` characters ask for. Throws what to tell the person. */
export async function pictureFrom(file: Blob & { name?: string }, room: number): Promise<{ src: string; shape: number; name: string }> {
  const most = Math.min(room, MOST_PICTURE);
  if (most < 8000) throw Error("There’s no room for another picture on this plot.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error("This file isn’t a picture that can be opened here.");
  });
  const { width, height } = bitmap;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  try {
    for (let long = 900; long > 60; long *= 0.75) {
      const scale = Math.min(1, long / Math.max(width, height));
      [canvas.width, canvas.height] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7]) {
        // Where the browser can't write WebP it gives a PNG, and a photo as a PNG is large: a JPEG then.
        const webp = urlOf(canvas, "image/webp", quality);
        let src = webp;
        if (webp.length > most && !webp.startsWith("data:image/webp")) {
          // What is seen through would be black.
          context.globalCompositeOperation = "destination-over";
          context.fillStyle = "#ffffff";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.globalCompositeOperation = "source-over";
          src = urlOf(canvas, "image/jpeg", quality);
        }
        if (src.length <= most) return { src, shape: Math.min(100, Math.max(0.01, height / width)), name: (file.name ?? "").replace(/\.\w+$/, "").slice(0, 100) };
      }
    }
  } finally {
    bitmap.close();
  }
  throw Error("This picture couldn’t be made small enough.");
}
