// Builds the test page into the given folder.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { build } from "vite";

export async function buildPage(outDir) {
  await build({
    configFile: false,
    root: fileURLToPath(new URL("page/", import.meta.url)),
    base: "/",
    logLevel: "error",
    build: { outDir, emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: Infinity, reportCompressedSize: false },
  });
  execFileSync(process.execPath, [fileURLToPath(new URL("../copy-fonts.mjs", import.meta.url)), outDir]);
}
