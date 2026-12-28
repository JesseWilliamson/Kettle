import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const icon = (name) =>
  `<svg class="ic" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const logo =
  '<a class="brand" href="/" aria-label="Kettle home"><img src="/filament-knot.svg" alt="" width="31" height="31">Kettle</a>';
const repo = "https://github.com/JesseWilliamson/Kettle";
const screens = [
  [
    "/",
    "index",
    "Kettle — Your notes, connected.",
    "A local Markdown notebook with linked notes, a knowledge graph, optional AI companions and spaced repetition.",
  ],
  [
    "/privacy",
    "privacy",
    "Privacy and AI · Kettle",
    "How Kettle stores notes, handles exports, and shares context when you connect a model.",
  ],
  [
    "/help",
    "help",
    "Help and support · Kettle",
    "Try a sample notebook, open Markdown files, make a backup and get help with Kettle.",
  ],
];
function page(file, title, description) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#ffffff">
<link rel="icon" type="image/svg+xml" href="/filament-knot.svg">
<link rel="preload" href="/home/inter.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/home/home.css">
<script defer src="/home/home.js"></script>
</head>
<body>
<a href="#content" class="skip">Skip to content</a>
${read("icons.svg")}
<header><div class="bar">
  ${logo}
  <nav id="links" aria-label="Main navigation">
    <a href="/#tour">Product</a>
    <a href="/#control">AI companions</a>
    <a href="/privacy">Privacy</a>
    <a href="/help">Help</a>
    <a href="${repo}" class="github">GitHub</a>
  </nav>
  <a href="/app" class="button dark">Open Kettle</a>
  <button id="menu" aria-label="Open navigation" aria-expanded="false" aria-controls="links">{{Menu}}{{X}}</button>
</div></header>
<main id="content">${read(file + ".html")}</main>
<footer><div class="wrap bottom">
  <div>${logo}<p>An independent project by <a href="https://github.com/JesseWilliamson">Jesse Williamson</a>.</p></div>
  <div><strong>Product</strong><a href="/#notes">Notes</a><a href="/#graph">Graph</a><a href="/#chat">AI chat</a><a href="/#study">Study</a></div>
  <div><strong>Resources</strong><a href="/help">Getting started</a><a href="/app?sample=1#harbour">Sample notebook</a><a href="${repo}">Source code</a><a href="${repo}/commits/main/">Changes</a></div>
  <div><strong>Trust &amp; support</strong><a href="/privacy">Privacy</a><a href="/privacy#ai">AI and your notes</a><a href="/help#support">Get support</a><a href="/help#credits">Credits</a></div>
</div></footer>
</body></html>`.replace(/{{(\w+)}}/g, (_, name) => icon(name));
}
export function homeAssets() {
  const assets = Object.fromEntries(
    screens.map(([path, ...args]) => [
      path,
      ["text/html; charset=utf-8", page(...args)],
    ]),
  );
  for (const [file, type] of [
    ["home.js", "text/javascript"],
    ["home.css", "text/css"],
    ["inter-license.txt", "text/plain"],
    ["lucide-license.txt", "text/plain"],
  ]) {
    assets["/home/" + file] = [type + "; charset=utf-8", read(file)];
  }
  for (const file of ["inter.woff2", "kettle.webp", "coast.webp"]) {
    assets["/home/" + file] = [
      file.endsWith(".webp") ? "image/webp" : "font/woff2",
      readFileSync(new URL(file, import.meta.url)).toString("base64"),
      true,
    ];
  }
  return assets;
}
