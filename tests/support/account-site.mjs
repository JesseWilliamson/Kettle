// Starts the stand-in for Learnbetter's site (account-site.ts) in a process of
// its own: it and the desktop app are the same code, set up in two ways.
//
//   const site = await startSite();
//   await site.browser("ada", "/v2/chats");
//   await site.stop();
//
// Run by itself it is that process.
import { fork } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const file = fileURLToPath(import.meta.url);
const root = join(import.meta.dirname, "../..");

if (process.argv[2] === "serve") {
  const { createServer } = await import("vite");
  // It only turns TypeScript into what Node runs, and watches and serves nothing.
  const vite = await createServer({ root, configFile: false, logLevel: "error", appType: "custom", resolve: { alias: [{ find: /^@\//, replacement: root + "/" }] }, server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] }, ssr: { noExternal: ["@neon/auth"] } });
  const { start } = await vite.ssrLoadModule("/tests/support/account-site.ts");
  const asks = await start(process.argv[3] === "built");
  process.on("message", async ({ id, what, given }) => {
    try {
      process.send({ id, value: await asks[what](...given) });
    } catch (e) {
      process.send({ id, error: String(e?.stack ?? e) });
    }
  });
  // Either way with what it started.
  for (const end of ["disconnect", "SIGTERM"]) process.on(end, () => process.exit());
  process.send({ ready: await asks.where() });
}

/** `built`: the site as `npm run build` made it, instead of its source. */
export async function startSite({ built = false } = {}) {
  const child = fork(file, ["serve", ...(built ? ["built"] : [])], { cwd: root, stdio: ["ignore", "inherit", "inherit", "ipc"], execArgv: [] });
  const waiting = new Map();
  let asked = 0;
  const where = await new Promise((ready, failed) => {
    child.once("exit", (code) => failed(Error(`The stand-in site ended (${code}).`)));
    child.on("message", ({ ready: at, id, value, error }) => {
      if (at) return ready(at);
      const { done, fail } = waiting.get(id);
      waiting.delete(id);
      if (error) fail(Error(error));
      else done(value);
    });
  });
  const stop = () => new Promise((done) => (child.once("exit", done), child.kill()));
  return new Proxy({ ...where, stop }, {
    get: (it, what) => (what in it || typeof what !== "string" || what === "then" ? it[what] : (...given) => new Promise((done, fail) => (waiting.set(++asked, { done, fail }), child.send({ id: asked, what, given })))),
  });
}
