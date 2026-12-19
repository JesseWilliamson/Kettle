import fs from "node:fs";
import { homeAssets } from "./home/render.mjs";
import crypto from "node:crypto";
const read = (n) => fs.readFileSync(n, "utf8");
const html = read("client.html")
  .replace(
    "connect-src blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat; worker-src blob:",
    "connect-src 'self' blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat; worker-src 'self' blob:; manifest-src 'self'",
  )
  .replace("img-src data:", "img-src 'self' data:")
  .replace(
    "<head>",
    '<head><meta name="slate-site" content="private"><meta name="theme-color" content="#191919"><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/filament-knot.svg">',
  );
const pages = homeAssets();
const digest = crypto
  .createHash("sha256")
  .update(html)
  .update(JSON.stringify(pages))
  .digest("hex")
  .slice(0, 16);
const assets = {
  ...pages,
  "/app": ["text/html; charset=utf-8", html],
  "/manifest.webmanifest": [
    "application/manifest+json",
    JSON.stringify({
      name: "Kettle Notes",
      short_name: "Kettle Notes",
      display: "standalone",
      id: "/", // Keep the identity of installations created before the homepage.
      start_url: "/app",
      scope: "/",
      background_color: "#191919",
      theme_color: "#191919",
      icons: [
        {
          src: "/filament-knot.svg",
          sizes: "any",
          type: "image/svg+xml",
          purpose: "any",
        },
      ],
    }),
  ],
  "/filament-knot.svg": ["image/svg+xml", read("slate.svg")],
  "/sw.js": [
    "application/javascript",
    read("sw.js").replace("BUILD_HASH", digest),
  ],
};
fs.mkdirSync("dist/server", { recursive: true });
fs.mkdirSync("dist/.openai", { recursive: true });
fs.copyFileSync(".openai/hosting.json", "dist/.openai/hosting.json");
fs.writeFileSync(
  "dist/server/index.js",
  read("worker.mjs").replace(/\/\*__ASSETS__\*\/\s*\{\}/, () =>
    JSON.stringify(assets),
  ),
);

const built = fs.readFileSync("dist/server/index.js", "utf8");
if (
  !html.includes("slate-site") ||
  !html.includes("manifest-src 'self'") ||
  built.length < html.length ||
  built.includes("/*__ASSETS__*/")
)
  throw Error("Worker shell was not embedded");
