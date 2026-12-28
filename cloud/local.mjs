// The site for one's own use (`npm run local`): the finished app on the data,
// the Claude connection and the interactive pages of `npm run dev:account`,
// without a sign-in. It is built when something changed since the last time,
// and one that is running goes on until the new build is ready.
//
// PORT, INTERACTIVE_PORT, LEARNBETTER_DEV_DATA, LOCAL_CLAUDE and FAKE_AI work as
// for the dev server; lib/server/dev.ts says how.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { holder } from "../lib/server/own-computer.ts";

process.chdir(join(import.meta.dirname, ".."));
const next = "node_modules/next/dist/bin/next";
const folder = ".next-local";
const data = resolve(process.env.LEARNBETTER_DEV_DATA || "cloud/.dev-data");

// Not part of the site: tests, documents, and the other programs in this folder.
const other = /^(tests|docs|bench|pilot|ios|factory|kettlebot|computer|sync|ui|memory-bridge|accounts|hosted|fixtures|\.claude|\.github)(\/|$)|^cloud\/|\.md$|\.test\.tsx?$/;
/** Changes with anything the site is made of. */
function stamp() {
  const hash = createHash("sha256");
  const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\0");
  for (const file of new Set(files.filter((f) => f && !other.test(f) && existsSync(f)).sort())) hash.update(file + "\0").update(readFileSync(file)).update("\0");
  return hash.digest("hex");
}
function last() {
  try {
    const built = JSON.parse(readFileSync(join(folder, "built.json"), "utf8"));
    return existsSync(join(folder, built.name, "BUILD_ID")) ? built : undefined;
  } catch {} // not built yet
}
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const busy = (h) => `The dev server (process ${h.pid}) has the data in ${data}. Stop it first, or set LEARNBETTER_DEV_DATA to another folder.`;
// With an id of its own, an open tab reloads instead of asking a newer build for the old one's files.
const settings = ({ name, stamp }) => ({ ...process.env, NODE_ENV: "production", LEARNBETTER_LOCAL: name, DEPLOYMENT_ID: stamp.slice(0, 12) });

let running = holder(data);
if (running && !running.built) stop(busy(running));

const now = stamp();
let build = last();
if (build?.stamp !== now) {
  // Two folders in turn, so that the one being served is left alone.
  build = { name: build?.name === "a" ? "b" : "a", stamp: now };
  console.log("Building the site…" + (running ? " The one that is running goes on until then." : ""));
  mkdirSync(folder, { recursive: true });
  const { status } = spawnSync(process.execPath, [next, "build"], { stdio: "inherit", env: settings(build) });
  if (status !== 0) stop("The site couldn't be built." + (running ? " The old one is still running." : ""));
  writeFileSync(join(folder, "built.json"), JSON.stringify(build));
}

running = holder(data);
if (running) {
  if (!running.built) stop(busy(running));
  console.log("Taking over from the site that is running…");
  process.kill(running.pid, "SIGTERM");
  // It first finishes the answers it is giving.
  for (const until = Date.now() + 60_000; holder(data); await wait(100)) if (Date.now() > until) stop(`The old site (process ${running.pid}) is still answering somebody. Try again in a moment.`);
}
const port = process.env.PORT || "8787";
const server = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", port], { stdio: "inherit", env: { ...settings(build), PORT: port } });
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => server.kill(signal === "SIGHUP" ? "SIGTERM" : signal));
server.on("exit", (code) => process.exit(code ?? 1));
