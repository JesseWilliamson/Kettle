// Turns a plot into what is sent with a message, and into a picture to keep.
// It has a worker of its own, so what is on the screen isn't held up.
import { currentAppearance, resolvedTheme } from "@/lib/appearance";
import { colors, DARK_SURFACE, isCustom, paint, rgb, withColors } from "@/lib/draw/palette";
import { pack } from "@/lib/draw/pack";
import { recolor } from "@/lib/draw/recolor";
import { describe } from "./describe";
import { asDrawn } from "./folders";
import type { PlotDraft } from "./drafts";
import { layersOf, paintPlot, thingsOf } from "./paint";
import { picturesReady } from "./pictures";
import type { Reading } from "./sheet";
import { isEmpty, type Look, type Plot, type Span } from "./state";
import { shown, type Size } from "./view";
import { Work } from "./work";

// A model pays by area: about 1,300 tokens for these. They are painted as on a
// small pad and enlarged, so that lines and numbers are still seen in the chat.
const LONGEST = 1568;
const AREA = 200_000;
const SCALE = 2.2;
const MAX_IMAGE_CHARS = 800_000;
const MAX_CUSTOM = 40;
const OPEN = { top: 0, right: 0, bottom: 0, left: 0 };

/** In the shape the plot is seen in, unless that is very long. */
function sizeOf({ space, view }: Plot): Size {
  const long = (s: Span) => s[1] - s[0];
  const shape = space ? 1.15 : Math.min(2, Math.max(0.6, long(view.x) / (long(view.y) / view.ratio)));
  const h = Math.sqrt(AREA / shape);
  return { w: Math.round(h * shape), h: Math.round(h) };
}
/** All of what is seen, with more above or beside it where the picture has another shape. */
function whole(view: Plot["view"], { w, h }: Size): Plot["view"] {
  const px = Math.max((view.x[1] - view.x[0]) / w, (view.y[1] - view.y[0]) / view.ratio / h);
  const [middle, half] = [(view.x[0] + view.x[1]) / 2, (px * w) / 2];
  return { ...view, x: [middle - half, middle + half] };
}

let work: Work | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
let turn: Promise<unknown> = Promise.resolve();
/** One after the other, with the same worker. */
function inTurn<T>(run: (work: Work) => Promise<T>): Promise<T> {
  const next = turn.then(async () => {
    clearTimeout(idle);
    work ??= new Work(() => {}, true);
    try {
      return await run(work);
    } finally {
      idle = setTimeout(() => {
        work?.close();
        work = undefined;
      }, 15_000);
    }
  });
  turn = next.catch(() => {});
  return next;
}

type Made = { canvas: HTMLCanvasElement; readings: Record<string, Reading> };
/** Painted with these colours. In 3D it is always on white. */
const draw = (plot: Plot, all: Record<string, string>, scale: number) =>
  inTurn(async (work): Promise<Made> => {
    const size = sizeOf(plot);
    const at = shown(whole(plot.view, size), size, OPEN);
    const { rows, space, settings, box } = plot;
    work.want({ rows, space, settings, box, view: { x: [at.left, at.left + at.w * at.px], y: [at.top - at.h * at.py, at.top], px: at.px, py: at.py } });
    await work.done();
    const { readings } = work;
    if (space) {
      const things = thingsOf(plot, (id) => work.solid.get(id), readings);
      const { spacePicture } = await import("./space");
      const named = (name: string) => withColors(all, () => paint(name));
      return { canvas: await spacePicture({ things, box, settings, paint: named, covered: OPEN }, { ...size, scale }), readings };
    }
    await picturesReady(picturesOf(plot));
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [Math.round(size.w * scale), Math.round(size.h * scale)];
    // It is read straight back, which the page would have to wait for if the graphics card had painted it.
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.scale(scale, scale);
    withColors(all, () => paintPlot(context, { shown: at, covered: OPEN, settings, layers: layersOf(plot, (id) => work.flat.get(id), readings) }));
    return { canvas, readings };
  });

const blobOf = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((done, fail) => canvas.toBlob((blob) => (blob ? done(blob) : fail(Error("The picture couldn’t be made.")))));
/** As toDataURL gives it, but without holding up the page. */
const urlOf = async (canvas: HTMLCanvasElement) => {
  const blob = await blobOf(canvas);
  return new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(reader.result as string);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
};

/** The pictures that are seen on it. */
const picturesOf = ({ rows, space }: Plot) => (space ? [] : asDrawn(rows).flatMap((r) => (r.kind === "picture" && !r.hidden ? [r.src] : [])));
/** Its colours that aren't of the app's list, also those that formulas give. */
function customOf(plot: Plot, readings: Record<string, Reading>) {
  const looks = plot.rows.flatMap((r): Look[] => (r.kind === "maths" ? [r] : r.kind === "table" ? r.columns : []));
  const tints = plot.rows.flatMap((r) => Object.values(readings[r.id]?.tints ?? {}).flat());
  return [...new Set([...looks.map((l) => l.color), ...tints.map((t) => "$" + t)])].filter(isCustom).slice(0, MAX_CUSTOM);
}

/** All that is sent for this state of a plot, or nothing if it is empty. Dark on white whatever the theme. */
export async function renderPlot(plot: Plot): Promise<PlotDraft | undefined> {
  if (isEmpty(plot)) return;
  const { accent } = currentAppearance();
  const { w, h } = sizeOf(plot);
  const all = colors({ dark: false, accent });
  for (let scale = Math.min(SCALE, LONGEST / Math.max(w, h)); ; scale *= 0.7) {
    const { canvas, readings } = await draw(plot, all, scale);
    const src = await urlOf(canvas);
    if (src.length > MAX_IMAGE_CHARS && scale > 0.4) continue;
    const packed = await pack([plot]);
    const custom = customOf(plot, readings);
    return { plot, picture: { src, w: canvas.width, h: canvas.height }, text: describe(plot, readings, accent), ...(packed ? { packed } : {}), accent, ...(custom.length ? { custom } : {}), ...(picturesOf(plot).length ? { photo: true as const } : {}) };
  }
}

/** Its picture alone, dark on white, at a scale of the small pad's size. */
export const paintAlone = async (plot: Plot, scale: number) => (await draw(plot, colors({ dark: false, accent: currentAppearance().accent }), scale)).canvas;

/** A picture to keep, in the colours it is seen in. */
async function picture(plot: Plot): Promise<Blob> {
  const appearance = currentAppearance();
  const dark = resolvedTheme(appearance) === "dark";
  const { accent } = appearance;
  const now = colors({ dark, accent });
  const { canvas, readings } = await draw(plot, plot.space ? colors({ dark: false, accent }) : now, 3);
  if (plot.space && dark) {
    const context = canvas.getContext("2d")!;
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    recolor(pixels.data, { accent, custom: customOf(plot, readings) }, now, rgb(DARK_SURFACE)!);
    context.putImageData(pixels, 0, 0);
  }
  return blobOf(canvas);
}
export async function saveImage(plot: Plot) {
  const url = URL.createObjectURL(await picture(plot));
  const link = document.createElement("a");
  link.href = url;
  link.download = "Plot.png";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
/** The picture is passed as a promise: Safari only allows copying while the click is being handled. */
export const copyImage = (plot: Plot) => navigator.clipboard.write([new ClipboardItem({ "image/png": picture(plot) })]);
