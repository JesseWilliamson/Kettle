// Copies Excalidraw's fonts to <public folder>/excalidraw/fonts, so they come
// from our own origin: node thinkpad/copy-fonts.mjs public
// Xiaolai, 13 MB of Chinese and Japanese handwriting, is left out: those
// characters show in the system's font.
import { cpSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const [to] = process.argv.slice(2);
if (!to) throw Error("Usage: copy-fonts.mjs <public folder>");
const from = fileURLToPath(new URL("../node_modules/@excalidraw/excalidraw/dist/prod/fonts", import.meta.url));
const target = join(to, "excalidraw", "fonts");
rmSync(target, { recursive: true, force: true });
cpSync(from, target, { recursive: true, filter: (path) => basename(path) !== "Xiaolai" });
