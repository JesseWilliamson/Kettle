import { book } from "./book.mjs";
import { build } from "esbuild";
import fs from "node:fs";
import { execFileSync } from "node:child_process";
fs.mkdirSync("bundle", { recursive: true });
await build({
  entryPoints: ["handler.mjs"],
  outfile: "bundle/index.cjs",
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  minify: true,
  keepNames: true,
  define: { "process.env.NODE_ENV": '"production"', "process.env.LOCAL_SITE": '""' },
});
const read = (f) => fs.readFileSync(f, "utf8");
// A hosted session must never connect to services on a visitor's computer.
const html = read("../dist/index.html").replace(
  /connect-src blob:[^;]*;/,
  "connect-src blob:;",
);
// handler.mjs injects the account metas after <head> and widens this
// connect-src for the API, storage and chat origins.
if (!html.includes("<head>") || !html.includes("connect-src blob:"))
  throw Error("Rebuild the web app first");
fs.writeFileSync("bundle/client.html", html);
fs.copyFileSync("notes-sw.js", "bundle/notes-sw.js");
const logo = read("../hosted/slate.svg");
const font = "../node_modules/@fontsource-variable/inter/";
fs.writeFileSync(
  "bundle/login.html",
  read("login.html")
    .replace("<!--LOGO-->", () => logo)
    .replace("<!--BOOK-->", () => book)
    .replace("ICON_DATA", () => Buffer.from(logo).toString("base64"))
    .replace("FONT_DATA", () => fs.readFileSync(font + "files/inter-latin-wght-normal.woff2").toString("base64"))
    .replace("<!--FONT_LICENSE-->", () => "<!--" + read(font + "LICENSE") + "-->"),
);
execFileSync(
  "zip",
  ["-q", "-9", "../lambda.zip", "index.cjs", "client.html", "login.html", "notes-sw.js"],
  { cwd: "bundle" },
);
import { createHash } from "node:crypto";
fs.writeFileSync("SHA256SUMS", ["lambda.zip", "stack.yaml"].map(file =>
  createHash("sha256").update(fs.readFileSync(file)).digest("hex") + "  " + file + "\n"
).join(""));
