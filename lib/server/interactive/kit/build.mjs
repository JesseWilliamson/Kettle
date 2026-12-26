// Packs the kit into kit.generated.ts, so that server code needs no files at
// run time. Run after changing kit.js, kit.css or prelude.js; --check fails
// when that was forgotten.
import { readFileSync, writeFileSync } from "node:fs";
import { transformSync } from "esbuild";

const at = (name) => new URL(name, import.meta.url);
const pack = (name, loader) => transformSync(readFileSync(at(name), "utf8"), { loader, minify: true, target: "es2022", charset: "ascii" }).code.trim();
const parts = { PRELUDE: pack("prelude.js", "js"), KIT_JS: pack("kit.js", "js"), KIT_CSS: pack("kit.css", "css") };
for (const [name, text] of Object.entries(parts)) if (/<\/(script|style)|<!--/i.test(text)) throw Error(name + " can't be put in a page");
const out = "// Made by kit/build.mjs from prelude.js, kit.js and kit.css. Don't edit.\n" + Object.entries(parts).map(([name, text]) => `export const ${name} = ${JSON.stringify(text)};\n`).join("");
const file = at("kit.generated.ts");
if (process.argv.includes("--check")) {
  if (readFileSync(file, "utf8") !== out) throw Error("Run node lib/server/interactive/kit/build.mjs: the packed kit is out of date.");
} else writeFileSync(file, out);
console.log("kit " + Object.values(parts).reduce((n, t) => n + t.length, 0) + " bytes");
