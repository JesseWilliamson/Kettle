// The site on one's own computer signs everybody in. These keep it there.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { deployed, localCode, marks, refuseLocal } from "../../cloud/local-only.mjs";
import { authenticate } from "../../lib/server/auth";
import { hold, holder, onlyHere } from "../../lib/server/own-computer";

const root = join(import.meta.dirname, "../..");
let folder: string;
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "learnbetter-local-"))));
afterEach(() => {
  vi.unstubAllEnvs();
  delete (globalThis as { learnbetterDev?: unknown }).learnbetterDev;
  rmSync(folder, { recursive: true, force: true });
});

describe("what is deployed", () => {
  test("has nothing of it", { skip: !existsSync(join(root, ".next/standalone")) }, () => {
    expect(localCode(join(root, ".next/standalone"))).toEqual([]);
    expect(localCode(join(root, ".next/static"))).toEqual([]);
  });
  test("is looked through for words that the code really has", () => {
    const code = ["lib/server/dev.ts", "lib/server/auth.ts", "lib/server/own-computer.ts", "lib/server/sounds-local.ts", "proxy.ts", "lib/desktop.ts", "components/desktop/trouble.tsx", ...["start", "host", "desk", "agents", "agent", "archive", "link"].map((f) => `lib/server/desktop/${f}.ts`)].map((f) => readFileSync(join(root, f), "utf8")).join("");
    for (const mark of marks) expect(code).toContain(mark);
  });
  test("has nothing of it in the worker, which cloud/package.mjs bundles by itself", async () => {
    await build({ entryPoints: [join(root, "lib/server/worker.ts")], outfile: join(folder, "worker.cjs"), tsconfig: join(root, "tsconfig.json"), bundle: true, platform: "node", format: "cjs", target: "node22", minify: true, define: deployed, logLevel: "silent" });
    expect(localCode(folder)).toEqual([]);
  });
  test("isn't packed with any of it", () => {
    mkdirSync(join(folder, "server"));
    writeFileSync(join(folder, "server/page.js"), "let a = 1");
    expect(() => refuseLocal(folder)).not.toThrow();
    for (const mark of marks) {
      writeFileSync(join(folder, "server/page.js"), `x(${JSON.stringify(mark)})`);
      expect(() => refuseLocal(folder), mark).toThrow("signs everybody in");
    }
    expect(() => refuseLocal(join(folder, "none"))).toThrow();
  });
  test("isn't packed when the local build was asked for", () => {
    vi.stubEnv("LEARNBETTER_LOCAL", "a");
    expect(() => refuseLocal(folder)).toThrow("never packed");
  });
  test("comes from a build that signs nobody in, in other folders than the local one", async () => {
    const config = async () => {
      vi.resetModules();
      return (await import("../../next.config")).default as { env: Record<string, string>; output?: string; distDir: string };
    };
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_DIST_DIR", "");
    expect(await config()).toMatchObject({ env: { LOCAL_SITE: "", DESKTOP_SITE: "" }, output: "standalone", distDir: ".next" });
    vi.stubEnv("LEARNBETTER_LOCAL", "a");
    const local = await config();
    expect(local).toMatchObject({ env: { LOCAL_SITE: "1" }, distDir: ".next-local/a" });
    expect(local.output).toBeUndefined();
    // The desktop app's has a server to bring along, in a folder that cloud/ never looks in.
    expect(await config()).toMatchObject({ env: { DESKTOP_SITE: "" } });
    vi.stubEnv("LEARNBETTER_LOCAL", "desktop");
    expect(await config()).toMatchObject({ env: { LOCAL_SITE: "1", DESKTOP_SITE: "1" }, distDir: ".next-local/desktop", output: "standalone" });
    // The app while it is being changed (npm run dev:desktop) never writes where the finished one is.
    vi.stubEnv("NODE_ENV", "development");
    expect(await config()).toMatchObject({ env: { LOCAL_SITE: "1", DESKTOP_SITE: "1" }, distDir: ".next-local/desktop-dev" });
    // The site's own dev server isn't the app.
    vi.stubEnv("LEARNBETTER_LOCAL", "");
    expect(await config()).toMatchObject({ env: { LOCAL_SITE: "1", DESKTOP_SITE: "" }, distDir: ".next" });
  });
  test("isn't the desktop app's live version, which isn't packed with the app either", () => {
    const { files } = JSON.parse(readFileSync(join(root, "desktop/package.json"), "utf8")).build as { files: string[] };
    const [main, server] = ["main", "server"].map((f) => readFileSync(join(root, `desktop/${f}.mjs`), "utf8"));
    expect(files.some((f) => f.includes("live") || f.includes("*"))).toBe(false);
    // All that the packed app starts with is there.
    for (const [, file] of (main + server).matchAll(/^import .* from "\.\/(.+)";$/gm)) expect(files).toContain(file);
    expect(main).toContain('const live = !app.isPackaged && process.argv.includes("--live")');
  });
});

describe("a server that signs everybody in", () => {
  test("doesn't start in a Lambda function", () => {
    expect(() => onlyHere(["127.0.0.1"])).not.toThrow();
    vi.stubEnv("AWS_LAMBDA_FUNCTION_NAME", "web");
    expect(() => onlyHere(["127.0.0.1"])).toThrow("Lambda");
  });
  test("only listens to this computer", async () => {
    expect(() => onlyHere(["127.0.0.1", "::1"])).not.toThrow();
    for (const open of [["0.0.0.0"], ["::"], ["192.168.1.7"], ["127.0.0.1", "0.0.0.0"], []]) expect(() => onlyHere(open), open.join()).toThrow("127.0.0.1");
    // What this process really listens on.
    const server = createServer();
    await new Promise<void>((ready) => server.listen(0, "0.0.0.0", ready));
    expect(() => onlyHere()).toThrow("0.0.0.0");
    await new Promise((done) => server.close(done));
  });
  test("signs nobody in before that was seen, nor in another build", async () => {
    vi.stubEnv("NEON_AUTH_URL", "");
    vi.stubEnv("LOCAL_SITE", "1");
    expect(await authenticate(new Headers())).toEqual({ refused: 503 });
    (globalThis as { learnbetterDev?: unknown }).learnbetterDev = {};
    expect(await authenticate(new Headers())).toMatchObject({ email: "dev@localhost" });
    vi.stubEnv("LOCAL_SITE", "");
    expect(await authenticate(new Headers())).toEqual({ refused: 503 });
  });
});

describe("the data", () => {
  test("belongs to one server at a time", async () => {
    const other = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"]);
    writeFileSync(join(folder, "server.lock"), JSON.stringify({ pid: other.pid, built: false }));
    expect(holder(folder)).toEqual({ pid: other.pid, built: false });
    expect(() => hold(folder, true)).toThrow(`process ${other.pid}`);
    const gone = new Promise((r) => other.once("exit", r));
    other.kill();
    await gone;
    // Left behind by one that is no more.
    expect(holder(folder)).toBeUndefined();
    const release = hold(folder, true);
    expect(JSON.parse(readFileSync(join(folder, "server.lock"), "utf8"))).toEqual({ pid: process.pid, built: true });
    release();
    expect(existsSync(join(folder, "server.lock"))).toBe(false);
  });
});
