// The site's theme for drawings: what the canvas paints with, and pictures of
// drawings in the colours of the page they are shown on.
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { resolvedTheme, useAppearance } from "@/lib/appearance";
import { colors, DARK_SURFACE, LIGHT_SURFACE, rgb, setColors, type Look } from "./palette";
import { recolor } from "./recolor";

/** A variable in app/globals.css that drawings sit on. */
export type Surface = "--background" | "--raised" | "--secondary";

export function useLook(): Look {
  const appearance = useAppearance();
  const dark = resolvedTheme(appearance) === "dark";
  const { accent } = appearance;
  return useMemo(() => ({ dark, accent }), [dark, accent]);
}

/** Keeps the canvas in the site's colours. */
export function usePaint() {
  const look = useLook();
  useLayoutEffect(() => void setColors(colors(look)), [look]);
}

/** The short side of a thumbnail, in pixels of a sharp screen. */
const THUMBNAIL = 128;

async function inTheme(src: string, accent: string | undefined, surface: Surface, look: Look, tiny: boolean) {
  const image = new Image();
  image.src = src;
  await image.decode();
  const canvas = document.createElement("canvas");
  const { naturalWidth: w, naturalHeight: h } = image;
  const scale = tiny ? Math.min(1, THUMBNAIL / Math.min(w, h)) : 1;
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  // Lines get too faint to see when they are made this small, so they are laid down twice.
  if (tiny) context.globalCompositeOperation = "multiply";
  for (let i = tiny ? 2 : 1; i; i--) context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const under = getComputedStyle(document.documentElement).getPropertyValue(surface).trim();
  recolor(pixels.data, accent, colors(look), rgb(under) ?? rgb(look.dark ? DARK_SURFACE : LIGHT_SURFACE)!);
  context.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
  if (!blob) throw Error("The picture couldn’t be drawn.");
  return URL.createObjectURL(blob);
}

/**
 * A drawing's picture as the page's own ink on the page's own surface. It is
 * a real picture of what is seen, so copying or saving it gives the same.
 * `accent` is the accent colour the drawing was made with, if it's known. `tiny` is for thumbnails.
 */
export function useThemed(src: string | undefined, accent: string | undefined, surface: Surface, tiny = false) {
  const look = useLook();
  const [shown, setShown] = useState<string>();
  useEffect(() => {
    if (!src) return setShown(undefined);
    let current = true;
    inTheme(src, accent, surface, look, tiny).then(
      (url) => (current ? setShown(url) : URL.revokeObjectURL(url)),
      (e) => console.error("drawing", e),
    );
    return () => {
      current = false;
    };
  }, [src, accent, surface, look, tiny]);
  useEffect(() => () => void (shown && URL.revokeObjectURL(shown)), [shown]);
  return shown;
}
