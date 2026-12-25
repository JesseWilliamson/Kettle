import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["cloud/**/*test.mjs", "lib/**/*.test.ts"],
    exclude: ["**/node_modules/**", "cloud/bundle/**"],
    // The server's tests change directory and environment, so each file gets a process.
    pool: "forks",
    reporters: ["dot"],
    testTimeout: 15_000,
  },
});
