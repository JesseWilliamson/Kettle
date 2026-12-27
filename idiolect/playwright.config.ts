import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

// Cloud sessions have a browser of their own.
const here = "/opt/pw-browsers/chromium";
const port = Number(process.env.TEST_PORT) || 8791;
export default defineConfig({
  testDir: "tests",
  testMatch: "*.spec.ts",
  workers: Number(process.env.TEST_WORKERS) || 3,
  reporter: "line",
  use: { baseURL: `http://127.0.0.1:${port}`, timezoneId: "Europe/Berlin", locale: "en-GB", trace: "off", launchOptions: existsSync(here) ? { executablePath: here } : {} },
  webServer: { command: "next start --hostname 127.0.0.1 --port " + port, port, env: { ELEVENLABS_API_KEY: "", IDIOLECT_DATA: "test-results/data" }, reuseExistingServer: false },
});
