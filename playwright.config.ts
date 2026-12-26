import { defineConfig } from "@playwright/test";

export default defineConfig({
  globalSetup: "./tests/support/global-setup.ts",
  testDir: "tests/browser",
  snapshotPathTemplate: "tests/browser/__screenshots__/{testFileName}/{arg}{ext}",
  outputDir: "node_modules/.cache/playwright/" + process.pid,
  fullyParallel: true,
  // Fewer (TEST_WORKERS=2) when other agents keep the machine busy.
  workers: Number(process.env.TEST_WORKERS) || (process.env.CI ? "50%" : 6),
  forbidOnly: !!process.env.CI,
  timeout: 30_000,
  expect: { timeout: 6_000, toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: "disabled" } },
  // Pictures define how the app looks; behaviour doesn't depend on them.
  projects: [
    { name: "behaviour", testIgnore: "visual.spec.ts" },
    { name: "visual", testMatch: "visual.spec.ts" },
  ],
  use: { actionTimeout: 6_000, trace: "retain-on-failure" },
  reporter: [["line"]],
});
