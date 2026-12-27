// Opens a PDF with Mozilla's pdf.js, whose files are copied to our own address
// (next.config.ts) and asked for when the first PDF is chosen, so that no page
// weighs more for it. It works in a worker of its own. Nothing in a PDF runs
// or is fetched: scripts, forms and links stay closed.
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { Box, RawPage, Run } from "./layout";
import type { Chapter } from "./text";

type Library = typeof import("pdfjs-dist");
/** What went wrong with a file, in words. `password` is one the person can do something about. */
export class PdfError extends Error {
  constructor(
    message: string,
    readonly kind: "damaged" | "password" | "wrong-password" | "unavailable" = "damaged",
  ) {
    super(message);
  }
}
export type Pdf = {
  pages: number;
  outline: () => Promise<Chapter[]>;
  read: (page: number) => Promise<RawPage>;
  /** The page as a JPEG picture, its longer side `side` pixels. */
  picture: (page: number, side: number) => Promise<Blob>;
  close: () => void;
};

const base = process.env.PDFJS ?? "";
/** How a PDF is opened, with pdf.js's own files at `at`. */
export const options = (at: string) => ({
  cMapUrl: at + "cmaps/",
  standardFontDataUrl: at + "standard_fonts/",
  wasmUrl: at + "wasm/",
  // The page's policy allows no WebAssembly; pdf.js has the same in JavaScript.
  useWasm: false,
  enableXfa: false,
  // The fonts' names, which tell formulas, headings and code.
  fontExtraProperties: true,
  maxImageSize: 120e6,
});
let library: Promise<Library> | undefined;
/** Asks for pdf.js once; again if that failed, as it does offline. */
const load = () =>
  (library ??= (import(/* turbopackIgnore: true */ /* webpackIgnore: true */ base + "pdf.min.mjs") as Promise<Library>).then(
    (lib) => {
      lib.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
      return lib;
    },
    () => {
      library = undefined;
      throw new PdfError("Couldn’t load what reads PDFs. Check your connection and try again.", "unavailable");
    },
  ));

export async function openPdf(bytes: Uint8Array, password?: string): Promise<Pdf> {
  const lib = await load();
  const task = lib.getDocument({
    // It takes the bytes away with it, and a password may need another try.
    data: bytes.slice(),
    password,
    ...options(base),
    verbosity: lib.VerbosityLevel.ERRORS,
  });
  let doc: PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (e) {
    void task.destroy();
    const { name, code } = e as { name?: string; code?: number };
    if (name === "PasswordException")
      throw code === lib.PasswordResponses.INCORRECT_PASSWORD ? new PdfError("That password didn’t open it.", "wrong-password") : new PdfError("This PDF is protected by a password.", "password");
    throw new PdfError("This PDF is damaged and couldn’t be opened.");
  }
  if (!doc.numPages) {
    void task.destroy();
    throw new PdfError("This PDF has no pages.");
  }
  const page = async <T>(n: number, use: (page: PDFPageProxy) => Promise<T>) => {
    const p = await doc.getPage(n);
    try {
      return await use(p);
    } finally {
      p.cleanup();
    }
  };
  return {
    pages: doc.numPages,
    outline: () => chapters(doc),
    read: (n) => page(n, (p) => rawPage(lib, p)),
    picture: (n, side) => page(n, (p) => picture(p, side)),
    close: () => void task.destroy().catch(() => {}),
  };
}

async function picture(page: PDFPageProxy, side: number): Promise<Blob> {
  const whole = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: side / Math.max(whole.width, whole.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  await page.render({ canvas, viewport, background: "#fff" }).promise;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.85));
  // Phones keep a canvas's memory until it is small.
  canvas.width = canvas.height = 0;
  if (!blob) throw new PdfError("This page couldn’t be drawn.");
  return blob;
}

/** The file's own table of contents, in the order of its pages. */
export async function chapters(doc: PDFDocumentProxy): Promise<Chapter[]> {
  const out: Chapter[] = [];
  type Entry = { title: string; dest: string | unknown[] | null; items: Entry[] };
  const walk = async (entries: Entry[], level: number) => {
    for (const { title, dest, items } of entries) {
      if (out.length >= 600) return;
      try {
        const place = typeof dest === "string" ? await doc.getDestination(dest) : dest;
        const ref = place?.[0] as Parameters<typeof doc.getPageIndex>[0] | number | undefined;
        const page = typeof ref === "number" ? ref + 1 : ref ? (await doc.getPageIndex(ref)) + 1 : 0;
        if (page > 0 && title.trim()) out.push({ title: title.replace(/\s+/g, " ").trim().slice(0, 200), page, level });
      } catch {
        // An entry that leads nowhere.
      }
      if (level < 6) await walk(items ?? [], level + 1);
    }
  };
  try {
    await walk(((await doc.getOutline()) ?? []) as Entry[], 1);
  } catch {
    return [];
  }
  return out;
}

type Matrix = number[];
const times = (m: Matrix, n: Matrix): Matrix => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
/** The upright box around a rectangle that a matrix moved. */
function boxOf(m: Matrix, [x0, y0, x1, y1]: ArrayLike<number> & Iterable<number>): Box {
  const xs = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[0] * x + m[2] * y + m[4]));
  const ys = [x0, x1].flatMap((x) => [y0, y1].map((y) => m[1] * x + m[3] * y + m[5]));
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** The letters of a page and where they stand, with what tells whether they are all there is to it. */
export async function rawPage(lib: Pick<Library, "OPS">, page: PDFPageProxy): Promise<RawPage> {
  const view = page.getViewport({ scale: 1 });
  // The drawing comes first: it brings the fonts, whose names the text leaves out.
  const { fnArray, argsArray } = await page.getOperatorList();
  const text = await page.getTextContent();
  const fonts = new Map<string, string>();
  // Chinese letters are all as wide as each other, so for fonts of many letters width says nothing.
  const fontName = (id: string) => {
    if (!fonts.has(id)) {
      const font = page.commonObjs.has(id) ? (page.commonObjs.get(id) as { name?: string; bold?: boolean; isMonospace?: boolean; composite?: boolean } | null) : null;
      fonts.set(id, (font?.name ?? "").replace(/^[A-Z]{6}\+/, "") + (font?.bold ? "-Bold" : "") + (font?.isMonospace && !font.composite ? "-Mono" : ""));
    }
    return fonts.get(id)!;
  };
  const runs: Run[] = [];
  let sideways = 0;
  for (const item of text.items) {
    if (!("str" in item) || !item.str) continue;
    const m = times(view.transform, item.transform);
    const size = Math.hypot(m[2], m[3]) || item.height;
    if (text.styles[item.fontName]?.vertical) sideways += item.str.length;
    const angle = Math.round((Math.atan2(m[1], m[0]) * 180) / Math.PI);
    runs.push({ text: item.str, x: m[4], y: m[5], width: item.width, size, font: fontName(item.fontName), ...(angle ? { angle } : {}) });
  }
  const { OPS } = lib;
  const images: Box[] = [];
  const dots: Box[] = [];
  const stack: Matrix[] = [];
  let [now, outlines, paths, hidden, mode]: [Matrix, number, number, number, number] = [view.transform, 0, 0, 0, 0];
  const unit = [0, 0, 1, 1];
  const area = view.width * view.height;
  fnArray.forEach((fn, i) => {
    const args = argsArray[i];
    switch (fn) {
      case OPS.save:
        stack.push(now);
        break;
      case OPS.restore:
        now = stack.pop() ?? now;
        break;
      case OPS.transform:
        now = times(now, args);
        break;
      case OPS.paintFormXObjectBegin:
        stack.push(now);
        if (args?.[0]) now = times(now, args[0]);
        break;
      case OPS.paintFormXObjectEnd:
        now = stack.pop() ?? now;
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        images.push(boxOf(now, unit));
        break;
      case OPS.paintImageXObjectRepeat:
      case OPS.paintImageMaskXObjectRepeat:
      case OPS.paintImageMaskXObjectGroup:
      case OPS.paintInlineImageXObjectGroup:
        outlines += 10;
        break;
      case OPS.constructPath: {
        const box = args[2] ? boxOf(now, args[2]) : null;
        if (!box || box.width * box.height > 0.6 * area) break;
        const filled = args[0] === OPS.fill || args[0] === OPS.eoFill;
        if (filled && box.width > 1.5 && box.width < 7 && Math.abs(box.width - box.height) < 0.15 * box.width) dots.push(box);
        paths++;
        const drawn = args[1]?.[0]?.length ?? 0;
        // Letters have bends and more corners than a line or a box.
        if (filled && drawn > 14 && box.height > 2 && box.height < 26 && box.width < 40) outlines++;
        break;
      }
      case OPS.setTextRenderingMode:
        mode = args[0];
        break;
      case OPS.showText:
        if (mode === 3) hidden += args[0].length;
        break;
    }
  });
  const letters = runs.reduce((n, r) => n + r.text.length, 0);
  return { page: page.pageNumber, width: view.width, height: view.height, runs, images: images.filter((b) => b.width > 1 && b.height > 1), dots, outlines, paths, hidden, ...(letters && sideways > letters / 2 ? { sideways: true } : {}) };
}
