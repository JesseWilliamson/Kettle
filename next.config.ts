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

export default {
  // The server that cloud/ packs into the Lambda ZIP.
  output: "standalone",
  // Two servers in one checkout (say, yours and a test's) need a folder each.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Open tabs reload instead of asking a newer release for old chunks.
  deploymentId: process.env.DEPLOYMENT_ID,
  env: { PDFJS: pdfjs() },
  headers: async () => [{ source: "/pdfjs/:path*", headers: [{ key: "cache-control", value: "public, max-age=31536000, immutable" }] }],
  poweredByHeader: false,
  // CLAUDE.md points agents at the bundled docs.
  agentRules: false,
  devIndicators: false,
  outputFileTracingRoot: import.meta.dirname,
  // Without a sign-in, / is the home page. Not decided in the app's own page,
  // which would then load the home page's parts as well. In dev everybody is signed in.
  rewrites: () => ({
    beforeFiles: process.env.NODE_ENV === "development" ? [] : [{ source: "/", missing: [{ type: "cookie", key: session }], destination: "/home" }],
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
    // A new worktree starts from another checkout's cache.
    turbopackSeedCacheFromWorktree: true,
  },
} satisfies NextConfig;
