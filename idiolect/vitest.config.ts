import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: [{ find: /^@\//, replacement: import.meta.dirname + "/" }] },
  test: {
    reporters: ["dot"],
    include: ["{lib,tests}/**/*.test.ts"],
    // No test may reach a paid service, also where the shell has its key.
    env: { ELEVENLABS_API_KEY: "" },
  },
});
