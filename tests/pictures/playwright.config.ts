// The home page's pictures of the app, taken of the app itself (home.spec.ts).
// With a server that runs, such as npm run dev:account:
//   TEST_ORIGIN=http://localhost:8787 npx playwright test -c tests/pictures
import { defineConfig } from "@playwright/test";

export default defineConfig({ testDir: ".", workers: 1, timeout: 120_000, outputDir: "../../node_modules/.cache/playwright/pictures", reporter: [["line"]] });
