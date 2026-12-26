import { defineConfig } from "vitest/config";

const root = import.meta.dirname;
const shared = {
  // The server's tests change directory and environment, so each file gets a process.
  pool: "forks" as const,
  testTimeout: 15_000,
  // No test may reach a paid service, also where the shell has its key.
  env: { ELEVENLABS_API_KEY: "", ELEVENLABS_SECRET_ARN: "", OPENROUTER_API_KEY: "" },
  exclude: ["**/node_modules/**", "cloud/bundle/**"],
};
const alias = [{ find: /^@\//, replacement: root + "/" }];

export default defineConfig({
  test: {
    reporters: ["dot"],
    projects: [
      { resolve: { alias }, test: { ...shared, name: "unit", include: ["{lib,app,components,tests/server}/**/*.test.{ts,tsx}"] } },
      { test: { ...shared, name: "old server", include: ["cloud/**/*test.mjs"] } },
      {
        // The same tests on the new server; see tests/server/lambda.ts.
        resolve: { alias: [...alias, { find: /^.*\/bundle\/index\.cjs$/, replacement: root + "/tests/server/lambda.ts" }] },
        test: { ...shared, name: "server", env: { ...shared.env, NEXT_SERVER: "1" }, include: ["cloud/{test,v2-test}.mjs"] },
      },
    ],
  },
});
