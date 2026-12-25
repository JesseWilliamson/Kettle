import { defineConfig } from "@playwright/test";

// The views still being ported to the Next app. Take a file off this list to
// port it: its tests say when it is done. TEST_APP=old runs everything on the
// app being replaced.
const notPorted = [
  "graph-look",
  "graph-motion",
  "graph-page",
  "graph-touch-and-keys",
  "phone",
  "question-card",
  "question-voice",
  "questions-in-chat",
  "settings",
  "sources",
  "voice",
];
// The same for the pictures in visual.spec.ts, by the name of the state.
const picturesNotPorted = [
  "questions",
  "answered questions",
  "recording a message",
  "recording an answer",
  "small graph",
  "200 propositions",
  "empty graph",
  "sources",
  "settings",
];
const old = process.env.TEST_APP === "old";
const skipped = old ? [] : notPorted.map((name) => name + ".spec.ts");

export default defineConfig({
  globalSetup: "./tests/support/global-setup.ts",
  testDir: "tests/browser",
  snapshotPathTemplate: "tests/browser/__screenshots__/{testFileName}/{arg}{ext}",
  outputDir: "node_modules/.cache/playwright/" + process.pid,
  fullyParallel: true,
  workers: process.env.CI ? "50%" : 6,
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 6_000, toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: "disabled" } },
  // Pictures define how the app looks; behaviour doesn't depend on them.
  projects: [
    { name: "behaviour", testIgnore: ["visual.spec.ts", ...skipped] },
    { name: "visual", testMatch: "visual.spec.ts", ...(old || !picturesNotPorted.length ? {} : { grepInvert: RegExp("(^| )(" + picturesNotPorted.join("|") + "), (desktop|phone)-") }) },
  ],
  use: { actionTimeout: 6_000, trace: "retain-on-failure" },
  reporter: [["line"]],
});
