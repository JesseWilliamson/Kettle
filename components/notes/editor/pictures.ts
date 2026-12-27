// The pictures in notes. Each is kept under an id made here, so it shows at once
// and is stored meanwhile. A picture never changes: a changed drawing is another.
import { useEffect, useSyncExternalStore } from "react";
import { api, type NoteDrawing } from "@/lib/api";

type Kept = { url?: string; drawing?: NoteDrawing; state: "loading" | "ready" | "storing" | "unstored" | "missing"; again?: () => void };
const pictures = new Map<string, Kept>();
const listeners = new Set<() => void>();
const put = (id: string, kept: Kept) => {
  pictures.set(id, kept);
  listeners.forEach((l) => l());
};
const none: Kept = { state: "loading" };
export const isPicture = (target: string) => /^pic_\w{12}\.(png|jpg|webp|gif)$/.test(target);
export const isDrawing = (target: string) => /^draw_\w{12}$/.test(target);

function load(id: string) {
  put(id, none);
  Promise.all([api.picture(id), isDrawing(id) ? api.noteDrawing(id) : undefined]).then(
    ([blob, drawing]) => put(id, { url: URL.createObjectURL(blob), drawing, state: "ready" }),
    () => put(id, { state: "missing", again: () => load(id) }),
  );
}
export function usePicture(id: string, near: boolean): Kept {
  useEffect(() => {
    if (near && !pictures.has(id)) load(id);
  }, [id, near]);
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => pictures.get(id) ?? none,
  );
}
const letters = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
export const newId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => letters[b % 62]).join("");

export function store(id: string, blob: Blob, drawing?: NoteDrawing) {
  const url = URL.createObjectURL(blob);
  const send = async () => {
    put(id, { url, drawing, state: "storing" });
    try {
      await api.savePicture(id, await base64(blob), drawing);
      put(id, { url, drawing, state: "ready" });
    } catch {
      put(id, { url, drawing, state: "unstored", again: send });
    }
  };
  void send();
}
// One that isn't stored would be gone with the page.
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", (e) => [...pictures.values()].some((p) => p.state === "storing" || p.state === "unstored") && e.preventDefault());
  window.addEventListener("online", () => pictures.forEach((p) => p.state === "unstored" && p.again?.()));
}
const base64 = (blob: Blob) =>
  new Promise<string>((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).split(",")[1]);
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });

const MOST = 3_500_000;
const SIDE = 2400;
const kinds: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };
/** A picture somebody chose, as it is kept: never too large, and a photo without the place where it was taken. */
export async function takePicture(file: Blob): Promise<string> {
  let blob = file;
  if (file.type === "image/svg+xml") throw Error("SVG files can’t be added. Use a PNG of it.");
  if (!(file.type === "image/gif" && file.size <= MOST)) {
    const image = await createImageBitmap(file).catch(() => {
      throw Error("This picture can’t be read.");
    });
    const scale = Math.min(1, SIDE / Math.max(image.width, image.height));
    if (scale < 1 || file.size > MOST || !["image/png", "image/webp"].includes(file.type)) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const make = (type: string, quality?: number) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
      const small = (file.type === "image/png" && (await make("image/png"))) || null;
      blob = (small && small.size <= MOST ? small : await make("image/jpeg", 0.88)) ?? file;
    }
    image.close();
  }
  if (blob.size > MOST) throw Error("This picture is too large.");
  const id = `pic_${newId()}.${kinds[blob.type] ?? "png"}`;
  store(id, blob);
  return id;
}
