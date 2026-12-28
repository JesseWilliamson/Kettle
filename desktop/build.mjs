// Builds the app for one's own computer (LEARNBETTER_LOCAL=desktop, see
// next.config.ts) and lays it out in build/, from where Electron starts it and
// electron-builder packs it. cloud/local-only.mjs keeps it from being deployed.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const here = import.meta.dirname;
const root = join(here, "..");
const out = join(here, "build/server");
const next = join(root, ".next-local/desktop");

const { status } = spawnSync(process.execPath, ["node_modules/next/dist/bin/next", "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NODE_ENV: "production", LEARNBETTER_LOCAL: "desktop", DEPLOYMENT_ID: "desktop-" + Date.now().toString(36) },
});
if (status !== 0) process.exit(status ?? 1);

rmSync(join(here, "build"), { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(join(next, "standalone"), out, { recursive: true, verbatimSymlinks: true });
cpSync(join(next, "static"), join(out, ".next-local/desktop/static"), { recursive: true });
cpSync(join(root, "public"), join(out, "public"), { recursive: true });
// Whatever lay about in the project isn't part of it: only the server, its packages and its files.
const wanted = new Set(["server.js", "package.json", "node_modules", ".next-local", "public"]);
for (const name of readdirSync(out)) if (!wanted.has(name)) rmSync(join(out, name), { recursive: true, force: true });
// Next writes its server in the older kind of module, whatever the project says.
writeFileSync(join(out, "package.json"), JSON.stringify({ private: true, type: "commonjs" }));
if (!existsSync(join(out, "server.js"))) throw Error("Next made no server.");
// Resizing pictures, which the app doesn't use, and the browser of the tests.
for (const name of ["sharp", "@img", "@sparticuz", "playwright-core"]) rmSync(join(out, "node_modules", name), { recursive: true, force: true });
// Next links to them under other names, now to nothing.
for (const entry of readdirSync(out, { recursive: true, withFileTypes: true })) if (entry.isSymbolicLink() && !existsSync(join(entry.parentPath, entry.name))) rmSync(join(entry.parentPath, entry.name));

// The licence of every package that is brought along.
const parts = [readFileSync(join(root, "THIRD-PARTY.txt"), "utf8")];
const odd = [];
const packages = [];
(function walk(folder) {
  for (const entry of existsSync(folder) ? readdirSync(folder, { withFileTypes: true }) : []) {
    const at = join(folder, entry.name);
    if (!entry.isDirectory()) continue;
    if (entry.name.startsWith("@")) walk(at);
    else if (existsSync(join(at, "package.json"))) {
      packages.push(at);
      walk(join(at, "node_modules"));
    }
  }
})(join(out, "node_modules"));
// What Next has put into its own files is named by the project.
for (const name of Object.keys(JSON.parse(readFileSync(join(root, "package.json"), "utf8")).dependencies)) if (!packages.includes(join(out, "node_modules", name))) packages.push(join(out, "node_modules", name));
const free = /^\(?(MIT|ISC|0BSD|BSD-[23]-Clause|Apache-2\.0|CC0-1\.0|OFL-1\.1|Unlicense|BlueOak-1\.0\.0|Python-2\.0|CC-BY-4\.0|MPL-2\.0)\b/;
for (const at of packages) {
  const inside = at.slice(out.length + 1);
  // The copy leaves out licences, which the original has.
  const original = join(root, inside);
  const { name, version, license } = JSON.parse(readFileSync(join(existsSync(original) ? original : at, "package.json"), "utf8"));
  if (!name) continue;
  if (!free.test(typeof license === "string" ? license : (license?.type ?? ""))) odd.push(`${name}: ${JSON.stringify(license)}`);
  const file = existsSync(original) && readdirSync(original).find((f) => /^licen[sc]e/i.test(f));
  parts.push(`${name} ${version}\n${typeof license === "string" ? license : ""}\n${file ? readFileSync(join(original, file), "utf8") : ""}`);
}
if (odd.length) throw Error("These packages have no licence that lets them come along:\n" + odd.join("\n"));
writeFileSync(join(here, "build/THIRD-PARTY.txt"), parts.join("\n\n" + "=".repeat(60) + "\n\n"));
console.log(`Built, with ${packages.length} packages.`);
