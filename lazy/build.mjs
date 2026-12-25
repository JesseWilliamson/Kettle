// Builds each lazily loaded library: a folder here with an index.ts(x) becomes
// dist-lazy/<name>/ with one JavaScript file, its CSS and its fonts, all with
// a content hash in their names, and an entry in dist-lazy/manifest.json. The
// app loads one with loadLibrary (ui/app/lazy.ts) and the server serves them
// (cloud/lazy.mjs). How to add one: cloud/README.md.
//
//   node lazy/build.mjs [--watch]
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, mergeConfig } from "vite";

const here = fileURLToPath(new URL(".", import.meta.url));

export async function buildLibraries({ from = here, to = join(here, "../dist-lazy"), watch = false, logLevel = "warn" } = {}) {
  const names = readdirSync(from, { withFileTypes: true })
    .filter((d) => d.isDirectory() && /^[a-z][a-z0-9-]*$/.test(d.name))
    .map((d) => d.name)
    .sort();
  const manifest = {};
  // Written whole and moved into place, so a page never reads half of it.
  const save = () => {
    const sorted = Object.fromEntries(Object.entries(manifest).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(join(to, "manifest.tmp"), JSON.stringify(sorted, null, 2) + "\n");
    renameSync(join(to, "manifest.tmp"), join(to, "manifest.json"));
  };
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  save();
  for (const name of names) {
    const dir = join(from, name);
    const entry = ["index.ts", "index.tsx"].map((f) => join(dir, f)).find(existsSync);
    if (!entry) throw Error(dir + " needs an index.ts or index.tsx");
    const own = join(dir, "vite.config.mjs");
    const extra = existsSync(own) ? (await import(pathToFileURL(own).href)).default : {};
    await build(
      mergeConfig(extra, {
        configFile: false,
        root: dir,
        // Files of a library find each other relative to its own address.
        base: "./",
        publicDir: false,
        logLevel,
        plugins: [
          {
            name: "lazy-manifest",
            writeBundle(_options, bundle) {
              const files = Object.values(bundle);
              const js = files.find((f) => f.type === "chunk" && f.isEntry).fileName;
              const css = files.filter((f) => f.fileName.endsWith(".css")).map((f) => name + "/" + f.fileName);
              manifest[name] = { js: name + "/" + js, css };
              save();
            },
          },
        ],
        build: {
          outDir: join(to, name),
          emptyOutDir: true,
          target: "es2022",
          assetsInlineLimit: 0,
          cssCodeSplit: false,
          modulePreload: false,
          reportCompressedSize: false,
          chunkSizeWarningLimit: Infinity,
          ...(watch ? { watch: {} } : {}),
          rollupOptions: {
            input: { [name]: entry },
            // The entry's exports are the library's interface to the app.
            preserveEntrySignatures: "strict",
            onwarn: (w, handler) => w.code !== "MODULE_LEVEL_DIRECTIVE" && handler(w),
            output: {
              format: "es",
              // One file, so a library loads whole or not at all.
              inlineDynamicImports: true,
              entryFileNames: "[name]-[hash].js",
              assetFileNames: "[name]-[hash][extname]",
            },
          },
        },
      }),
    );
  }
  return manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await buildLibraries({ watch: process.argv.includes("--watch") });
