// Packs the built app into lambda.zip, which all three functions share: the
// Next server (web and chat, through run.sh) and the worker.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { refuseLocal } from "./local-only.mjs";

const root = join(import.meta.dirname, "..");
const app = join(root, ".next/standalone");
if (!existsSync(join(app, ".next/static"))) throw Error("Run npm run build first");
await build({
  entryPoints: [join(root, "lib/server/worker.ts")],
  outfile: join(app, "worker.cjs"),
  tsconfig: join(root, "tsconfig.json"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  minify: true,
  keepNames: true,
  define: { "process.env.NODE_ENV": '"production"', "process.env.LOCAL_SITE": '""' },
});
refuseLocal(app);
copyFileSync(join(root, "cloud/run.sh"), join(app, "run.sh"));
chmodSync(join(app, "run.sh"), 0o755);
// Next's image resizing, which the app doesn't use, built for this computer.
for (const name of ["sharp", "@img"]) rmSync(join(app, "node_modules", name), { recursive: true, force: true });

const zip = join(root, "cloud/lambda.zip");
rmSync(zip, { force: true });
// -y keeps Next's links between packages as links.
execFileSync("zip", ["-q", "-9", "-r", "-y", zip, "."], { cwd: app });
const listed = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n");
const secret = listed.filter((f) => /(^|\/)(\.env[^/]*|\.dev-data|[^/]*\.tfvars|[^/]*\.tfstate)(\/|$)/.test(f));
if (secret.length) {
  rmSync(zip);
  throw Error("Private files in the package: " + secret.join(", "));
}
writeFileSync(
  join(root, "cloud/SHA256SUMS"),
  ["lambda.zip", "stack.yaml"]
    .map((f) => createHash("sha256").update(readFileSync(join(root, "cloud", f))).digest("hex") + "  " + f + "\n")
    .join(""),
);
