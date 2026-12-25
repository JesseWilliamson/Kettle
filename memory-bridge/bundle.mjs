import { build } from "esbuild";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
process.chdir(import.meta.dirname);
const { metafile, outputFiles } = await build({
  entryPoints: ["bridge.mjs"],
  platform: "node",
  target: "node24",
  format: "esm",
  bundle: true,
  minify: true,
  metafile: true,
  write: false,
  banner: {
    js: "import{createRequire as _kettleRequire}from'node:module';const require=_kettleRequire(import.meta.url);",
  },
});
const roots = new Set();
for (const path of Object.keys(metafile.inputs)) {
  const match = resolve(path).match(/^.*\/node_modules\/(?:@[^/]+\/)?[^/]+/);
  if (match) roots.add(match[0]);
}
let notices = "Stanford GloVe 6B 50d, Pennington, Socher and Manning, 2014. Derived nearest-neighbour table. PDDL https://opendatacommons.org/licenses/pddl/1-0/";
notices += "\n\n" + readFileSync("../POTION-LICENSE.txt", "utf8");
for (const root of [...roots].sort()) {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const license = readdirSync(root).find((f) =>
    /^licen[cs]e(?:\.(txt|md))?$/i.test(f),
  );
  if (!license) console.warn("No license file", pkg.name);
  notices += "\n\n" + pkg.name + " " + pkg.version + " " + pkg.license + "\n";
  if (license) notices += readFileSync(join(root, license), "utf8");
}
mkdirSync("portable", { recursive: true });
writeFileSync(
  "portable/Fillament-Memory.mjs",
  outputFiles[0].text +
    "\n/* Third-party notices\n" +
    notices.replaceAll("*/", "* /") +
    "\n*/\n",
  { mode: 0o755 },
);
