import type { NextConfig } from "next";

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
