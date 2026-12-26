// The drawing as a picture to keep: in the colours it is seen in.
import { exportToCanvas, type ExcalidrawElement } from "@excalidraw/excalidraw";
import { currentAppearance, resolvedTheme } from "@/lib/appearance";
import { colors } from "./palette";

async function picture(elements: readonly ExcalidrawElement[]) {
  const appearance = currentAppearance();
  const now = colors({ dark: resolvedTheme(appearance) === "dark", accent: appearance.accent });
  const canvas = await exportToCanvas(
    elements as Parameters<typeof exportToCanvas>[0],
    { exportScale: 2 },
    { exportBackground: true, viewBackgroundColor: now.$surface, exportPadding: 24, colors: now },
  );
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done));
  if (!blob) throw Error("The picture couldn’t be made.");
  return blob;
}

export async function saveImage(elements: readonly ExcalidrawElement[]) {
  const url = URL.createObjectURL(await picture(elements));
  const link = document.createElement("a");
  link.href = url;
  link.download = "Drawing.png";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The picture is passed as a promise: Safari only allows copying while the click is being handled. */
export const copyImage = (elements: readonly ExcalidrawElement[]) =>
  navigator.clipboard.write([new ClipboardItem({ "image/png": picture(elements) })]);
