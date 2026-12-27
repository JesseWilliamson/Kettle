import type { NextConfig } from "next";

/** The cookie of a sign-in (lib/server/auth.ts). */
const session = "__Secure-neon-auth.session_token";

export default {
  // The server that cloud/ packs into the Lambda ZIP.
  output: "standalone",
  // Two servers in one checkout (say, yours and a test's) need a folder each.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Open tabs reload instead of asking a newer release for old chunks.
  deploymentId: process.env.DEPLOYMENT_ID,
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
