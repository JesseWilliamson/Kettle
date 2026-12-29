#!/usr/bin/env node
// The desktop app while it is being changed: npm run dev:desktop. Its window shows
// this checkout on Next's dev server (live-server.mjs), which puts most changes in
// it by itself. This sees to the rest, whose old code would stay in use:
//   - the app's own files here: the app starts again;
//   - what the server makes once at its start (instrumentation.ts, next.config.ts
//     and all they import): only the server does, and the window stays.
// Its data is its own, in ~/.config/Learnbetter/Dev (LEARNBETTER_FOLDER: another
// folder). What follows the command goes to Electron. Nothing of this is packed.
import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { context, stop } from "esbuild";
import { TAKEN } from "./window.mjs";

const root = join(import.meta.dirname, "..");
let app;
let next; // what to do once the app has ended: "open" or "end"

function open() {
  next = undefined;
  // In a group of its own, so that Ctrl+C comes here alone and the app can save first, and all it started can be ended.
  // The folder is for when a mistake ends the app before main.mjs has said where its own is: Electron would take the old app's.
  app = spawn(createRequire(import.meta.url)("electron"), [import.meta.dirname, "--live", "--user-data-dir=" + join(root, ".next-local/desktop-dev/electron"), ...process.argv.slice(2)], { cwd: root, stdio: ["inherit", "inherit", "inherit", "ipc"], detached: true });
  const { pid } = app;
  app.once("exit", (code, signal) => {
    app = undefined;
    kill(pid);
    if (next === "open") return open();
    if (next === "end" || code === 0 || code === TAKEN) return end(code ?? 0);
    console.error(`The app ended (${signal ?? code}). It opens again when its code changes; Ctrl+C ends this.`);
  });
}
function end(code) {
  void stop();
  process.exit(code);
}
/** Ends whatever is left of the app. */
function kill(pid) {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {} // nothing is
}
function close(then) {
  if (next !== "end") next = then;
  const { pid } = app;
  const late = setTimeout(() => kill(pid), 10_000);
  app.once("exit", () => clearTimeout(late));
  app.kill("SIGTERM");
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => (app ? close("end") : end(0)));

/** Runs `changed` when the code of these files, or of any they import, isn't what it was. Comments and types don't count, nor does code with a mistake in it. */
async function follow(name, entryPoints, changed) {
  const code = await context({ absWorkingDir: root, entryPoints, bundle: true, write: false, metafile: true, outdir: "none", platform: "node", format: "esm", packages: "external", minifyWhitespace: true, logLevel: "silent" });
  const watched = new Set();
  let was, broken, soon;
  const look = async () => {
    try {
      const { outputFiles, metafile } = await code.rebuild();
      for (const folder of new Set(Object.keys(metafile.inputs).map((file) => dirname(resolve(root, file)))))
        if (!watched.has(folder)) {
          watched.add(folder);
          const watcher = watch(folder, () => {
            later(100);
            if (!existsSync(folder)) gone();
          }).on("error", () => gone());
          const gone = () => (watcher.close(), watched.delete(folder));
        }
      const now = outputFiles.map((file) => file.hash).join();
      if (broken) console.log(`${name}: corrected.`);
      broken = undefined;
      if (was !== now && was) changed();
      was = now;
    } catch (e) {
      const [{ text, location } = { text: e.message }] = e.errors ?? [];
      const why = `${name}: ${location ? `${location.file}:${location.line}: ` : ""}${text} It goes on with the code from before.`;
      if (why !== broken) console.error(why);
      broken = why;
      was ??= "broken";
      later(1000); // what is missing may appear where nobody watches
    }
  };
  const later = (ms) => {
    clearTimeout(soon);
    soon = setTimeout(look, ms);
  };
  await look();
}

open();
await follow("The app", ["desktop/main.mjs", "desktop/server.mjs", "desktop/live-server.mjs"], () => {
  console.log("The app’s own code changed: it starts again.");
  if (app) close("open");
  else open();
});
await follow("The server", ["instrumentation.ts", "next.config.ts"], () => {
  console.log("Code that the server uses from its start on changed: it starts again.");
  if (app) app.send("server");
  else open();
});
