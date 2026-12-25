// The editor's fonts are served from public/. After upgrading Excalidraw, copy
// node_modules/@excalidraw/excalidraw/dist/prod/fonts there again, without Xiaolai:
// 13 MB of Chinese and Japanese handwriting; those characters show in the system's font.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";

const root = join(import.meta.dirname, "../..");
const installed = join(root, "node_modules/@excalidraw/excalidraw/dist/prod/fonts");
const served = join(root, "public/excalidraw/fonts");
const files = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(folder.length + 1))
    .filter((f) => !f.startsWith("Xiaolai"))
    .sort();

test("the fonts served are the installed editor's", () => {
  expect(files(served)).toEqual(files(installed));
  for (const f of files(served)) expect(readFileSync(join(served, f)).equals(readFileSync(join(installed, f))), f).toBe(true);
});

test("fonts are only ever asked of our own origin", async () => {
  const asked: string[] = [];
  class FontFace {
    constructor(_family: string, source: string) {
      asked.push(source);
    }
  }
  vi.stubGlobal("window", Object.assign(globalThis, { FontFace }));
  await import("./asset-path");
  const own = 'url(https://notes.test/excalidraw/fonts/A/a.woff2) format("woff2")';
  new (globalThis as any).FontFace("A", own + ', url(https://esm.sh/@excalidraw/excalidraw@0.18.1/dist/prod/fonts/A/a.woff2) format("woff2")');
  new (globalThis as any).FontFace("B", 'local("B")');
  expect(asked).toEqual([own, 'local("B")']);
  vi.unstubAllGlobals();
});
