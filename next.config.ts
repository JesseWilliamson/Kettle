import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { NextConfig } from "next";

/** The cookie of a sign-in (lib/server/auth.ts). */
const session = "__Secure-neon-auth.session_token";

/** Puts pdf.js in public/pdfjs/<version>/, from where the browser asks for it
    when a PDF is chosen (lib/pdf/open.ts). It stays out of the bundles: its
    worker finds the rest of its files by their names. */
function pdfjs() {
  const { version } = createRequire(import.meta.url)("pdfjs-dist/package.json") as { version: string };
  const [from, all] = [join(import.meta.dirname, "node_modules/pdfjs-dist"), join(import.meta.dirname, "public/pdfjs")];
  if (!existsSync(join(all, version))) {
    mkdirSync(all, { recursive: true });
    const temp = mkdtempSync(join(all, "."));
    chmodSync(temp, 0o755); // it begins as the owner's alone, and the Lambda is somebody else
    // The build for browsers that are a few years old, as on phones.
    for (const file of ["pdf.min.mjs", "pdf.worker.min.mjs"]) cpSync(join(from, "legacy/build", file), join(temp, file));
    // For scans, whose pictures browsers can't read by themselves. The page's policy allows no WebAssembly.
    for (const file of readdirSync(join(from, "wasm")).filter((f) => /_nowasm_|^LICENSE_.*(JBIG2|OPENJPEG)/.test(f))) cpSync(join(from, "wasm", file), join(temp, "wasm", file));
    for (const folder of ["cmaps", "standard_fonts"]) cpSync(join(from, folder), join(temp, folder), { recursive: true });
    cpSync(join(from, "LICENSE"), join(temp, "LICENSE"));
    try {
      renameSync(temp, join(all, version));
    } catch {
      rmSync(temp, { recursive: true, force: true }); // another process got there first
    }
    for (const other of readdirSync(all)) if (other !== version && !other.startsWith(".")) rmSync(join(all, other), { recursive: true, force: true });
  }
  return `/pdfjs/${version}/`;
}

/** The site on one's own computer signs everybody in (lib/server/dev.ts). That is
    `next dev`, and the finished build of `npm run local`, which has folders of
    its own and no standalone server, so there is nothing of it to deploy. */
const local = process.env.LEARNBETTER_LOCAL;
const signsEverybodyIn = process.env.NODE_ENV === "development" || !!local;
/** The local build that the desktop app brings along (desktop/build.mjs). It is
    packed, so it has a standalone server, which cloud/ refuses to deploy. */
const desktop = local === "desktop";
/** Its folder. While the app is being changed (desktop/live.mjs) it has another, beside the finished one. */
const localDir = ".next-local/" + local + (desktop && process.env.NODE_ENV === "development" ? "-dev" : "");

export default {
  // The server that cloud/ packs into the Lambda ZIP.
  output: local && !desktop ? undefined : "standalone",
  // Two servers in one checkout (say, yours and a test's) need a folder each.
  distDir: local ? localDir : process.env.NEXT_DIST_DIR || ".next",
  // What is tried out here was checked before. The file keeps Next from adding the folders to tsconfig.json.
  ...(local ? { typescript: { ignoreBuildErrors: true, tsconfigPath: "tsconfig.local.json" } } : {}),
  // Open tabs reload instead of asking a newer release for old chunks.
  deploymentId: process.env.DEPLOYMENT_ID,
  // Put into the code while building: without it, all that asks for it is dropped.
  env: { PDFJS: pdfjs(), LOCAL_SITE: signsEverybodyIn ? "1" : "", DESKTOP_SITE: desktop ? "1" : "" },
  // What the desktop app has no use for: the browser that looks over interactive pages, and resizing pictures.
  ...(desktop ? { outputFileTracingExcludes: { "/*": ["node_modules/@sparticuz/**", "node_modules/playwright-core/**", "node_modules/sharp/**", "node_modules/@img/**"] } } : {}),
  headers: async () => ["/pdfjs/:path*", "/sounds/:path*"].map((source) => ({ source, headers: [{ key: "cache-control", value: "public, max-age=31536000, immutable" }] })),
  poweredByHeader: false,
  // CLAUDE.md points agents at the bundled docs.
  agentRules: false,
  devIndicators: false,
  outputFileTracingRoot: import.meta.dirname,
  // Without a sign-in, / is the home page. Not decided in the app's own page,
  // which would then load the home page's parts as well. On one's own computer everybody is signed in.
  rewrites: () => ({
    beforeFiles: signsEverybodyIn ? [] : [{ source: "/", missing: [{ type: "cookie", key: session }], destination: "/home" }],
    afterFiles: [],
    fallback: [],
  }),
  turbopack: {
    root: import.meta.dirname,
    // MathJax's own letters, 1.4 MB: lib/maths/set.ts brings ours.
    resolveAlias: { "#default-font/svg/default.js": "./lib/maths/no-font.ts" },
  },
  experimental: {
    agentUpgrade: false,
    // On one's own computer files come to this server itself, also everything as
    // one file. Next would cut them off after 10 MB, where proxy.ts looks first.
    ...(signsEverybodyIn ? { proxyClientMaxBodySize: "1gb" as const } : {}),
    // A new worktree starts from another checkout's cache.
    turbopackSeedCacheFromWorktree: true,
  },
} satisfies NextConfig;
