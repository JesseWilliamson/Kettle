// Packs cloud/sounds into sounds.zip, the function that works out how a phrase
// sounds (cloud/SPEECH.md). Needs uv and zip. The packages are the ones uv.lock
// names, for Lambda's processor and Python: this computer's don't run there.
//   node cloud/package-sounds.mjs [platform]
// Another platform, such as x86_64-manylinux_2_28, makes one to try here.
import { execFileSync } from "node:child_process";
import { copyFileSync, lutimesSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const platform = process.argv[2] ?? "aarch64-manylinux_2_28";
const PYTHON = "3.13";
/** Lambda takes 250 MB, unpacked. */
const MOST = 250 * 1024 ** 2;
const source = join(import.meta.dirname, "sounds");
const zip = join(import.meta.dirname, "sounds.zip");
const temp = mkdtempSync(join(tmpdir(), "sounds-"));
const app = join(temp, "app");
mkdirSync(app);
const uv = (...args) => execFileSync("uv", args, { cwd: source, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });

try {
  const needed = join(temp, "requirements.txt");
  writeFileSync(needed, uv("export", "--locked", "--all-extras", "--no-header"));
  // jieba and opencc have nothing to compile; what has must come built.
  uv("pip", "install", "--target", app, "--python-platform", platform, "--python-version", PYTHON, "--no-deps", "--require-hashes", "--only-binary", "numpy", "--only-binary", "pyopenjtalk-plus", "--only-binary", "pronunciada", "-r", needed);
  copyFileSync(join(source, "sounds.py"), join(app, "sounds.py"));

  // Only the browser judges, so what judging needs stays out.
  const data = join(app, "pronunciada/data");
  const kept = ["lex", "cjk", "zipa_tokens.txt", "LICENSES_SHIPPED.json"];
  for (const name of kept) statSync(join(data, name));
  for (const name of readdirSync(data)) if (!kept.includes(name)) rmSync(join(data, name), { recursive: true });
  for (const name of ["bin", "jieba/lac_small", "jieba/posseg", "jieba/analyse"]) rmSync(join(app, name), { recursive: true, force: true });

  let size = 0;
  const files = [];
  for (const f of readdirSync(app, { recursive: true, withFileTypes: true })) {
    const path = join(f.parentPath, f.name);
    if (f.isDirectory() && (f.name === "__pycache__" || f.name === "tests")) rmSync(path, { recursive: true, force: true });
    else if (f.isFile() && statSync(path, { throwIfNoEntry: false })) {
      size += statSync(path).size;
      // The same contents make the same ZIP, so an unchanged one isn't released again.
      lutimesSync(path, 315_619_200, 315_619_200);
      files.push(path.slice(app.length + 1));
    }
  }
  if (size > MOST) throw Error(`${Math.round(size / 1024 ** 2)} MB unpacked is more than Lambda takes.`);
  rmSync(zip, { force: true });
  execFileSync("zip", ["-q", "-9", "-X", zip, "-@"], { cwd: app, input: files.sort().join("\n"), env: { ...process.env, TZ: "UTC" } });
  console.log(`sounds.zip: ${Math.round(statSync(zip).size / 1024 ** 2)} MB, ${Math.round(size / 1024 ** 2)} MB unpacked, ${platform}`);
} finally {
  rmSync(temp, { recursive: true });
}
