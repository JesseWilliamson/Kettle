import { fileURLToPath } from "node:url";
import { build } from "vite";
export const buildPage = (outDir) =>
  build({
    configFile: false,
    root: fileURLToPath(new URL("page/", import.meta.url)),
    logLevel: "error",
    build: { outDir, emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: Infinity, reportCompressedSize: false },
  });
