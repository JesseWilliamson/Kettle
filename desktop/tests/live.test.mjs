// The live version (npm run dev:desktop): its command, its window, and what comes
// into it by itself while files of this checkout are changed. They are put back
// after each test, also when it fails. With a keychain it is no different, and in
// a packed app there is none.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { chromium } from "playwright-core";
import { refuseLocal } from "../../cloud/local-only.mjs";
import { close, end, family, keychain, open } from "./program.mjs";

const root = join(import.meta.dirname, "../..");
const skip = keychain || !!process.env.APP;
const wayland = "--ozone-platform=wayland";
const SECRET = "x-learnbetter-window";
let config, live, browser, page, origin;
let said = "";

const until = async (what, why, ms = 60_000) => {
  for (const late = Date.now() + ms; ; await new Promise((r) => setTimeout(r, 50))) {
    const it = await what();
    if (it) return it;
    if (Date.now() > late) assert.fail(`${why}\n${said.slice(-3000)}`);
  }
};
const were = new Map();
const change = (file, from, to) => {
  const path = join(root, file);
  const text = readFileSync(path, "utf8");
  assert.ok(text.includes(from), `${file} has ${from}`);
  if (!were.has(path)) were.set(path, text);
  writeFileSync(path, text.replace(from, () => to));
};
const putBack = () => {
  for (const [path, text] of were) writeFileSync(path, text);
  were.clear();
};
process.on("exit", putBack);
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => process.exit(1));

/** What the program last said that an address is, once it says so again after `from`. */
const address = (what, from) => until(() => said.slice(from).match(new RegExp(`${what} listening on (ws://\\S+)`))?.[1], what + " didn't open");
/** Takes hold of the window that opened since. */
async function look(from) {
  browser = await chromium.connectOverCDP(await address("DevTools", from));
  page = await until(() => browser.contexts()[0]?.pages()[0], "There is no window");
  page.setDefaultTimeout(60_000);
  await page.getByRole("navigation").getByRole("button", { name: "New chat", exact: true }).waitFor();
  origin = new URL(page.url()).origin;
}
/** The answer of the app's main process. */
async function main(code) {
  const socket = new WebSocket(await address("Debugger", said.lastIndexOf("Debugger listening")));
  await new Promise((done, failed) => Object.assign(socket, { onopen: done, onerror: failed }));
  const answer = new Promise((done) => (socket.onmessage = ({ data }) => done(JSON.parse(data))));
  socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression: code, includeCommandLineAPI: true, returnByValue: true } }));
  const { result } = await answer;
  socket.close();
  return result.result.value;
}
const box = () => page.getByRole("textbox", { name: /message/i });
const mistake = () => page.locator("nextjs-portal").getByText("Build Error").first();
const health = () => page.evaluate(async () => (await fetch("/health")).text()).catch(() => "");

before(async () => {
  if (skip) return;
  config = mkdtempSync(join(tmpdir(), "learnbetter-live-"));
  // Without a folder it has one of its own, beside the app's.
  const { LEARNBETTER_FOLDER: _, ...env } = process.env;
  live = spawn("npm", ["run", "dev:desktop", "--", wayland, "--inspect=0", "--remote-debugging-port=0"], { cwd: root, env: { ...env, XDG_CONFIG_HOME: config, ANTHROPIC_API_KEY: "sk-from-the-shell" }, stdio: ["ignore", "pipe", "pipe"] });
  for (const out of [live.stdout, live.stderr]) out.on("data", (data) => (said += data));
  live.process = () => live; // as program.mjs knows an app
  await look(0);
});
afterEach(async (t) => {
  if (!t.passed && process.env.SHOTS) await page?.screenshot({ path: join(process.env.SHOTS, "live-failed.png") }).catch(() => {});
  putBack();
});
after(async () => {
  putBack();
  if (live?.exitCode === null) {
    const left = family(live);
    live.kill("SIGTERM");
    await Promise.race([new Promise((r) => live.once("exit", r)), new Promise((r) => setTimeout(r, 12_000))]);
    for (const { pid } of left)
      try {
        process.kill(pid, "SIGKILL");
      } catch {} // it has ended
  }
  if (config) rmSync(config, { recursive: true, force: true });
});

test("shows a new text and a new colour, and leaves what is typed", { skip }, async () => {
  await page.getByRole("button", { name: "Look around first" }).click();
  await box().fill("Half a thought");
  const heading = page.getByRole("heading", { level: 1 });
  change("components/chat/start.tsx", "What do you want to learn?", "What shall it be today?");
  await page.getByText("What shall it be today?").waitFor();
  change("components/chat/start.css", ".start {", "h1 {\n  color: rgb(1, 2, 3);\n}\n.start {");
  await until(() => heading.evaluate((el) => getComputedStyle(el).color === "rgb(1, 2, 3)"), "The colour didn't come");
  assert.equal(await box().inputValue(), "Half a thought");
  putBack();
  await page.getByText("What do you want to learn?").waitFor();
  await until(() => heading.evaluate((el) => getComputedStyle(el).color !== "rgb(1, 2, 3)"), "The colour didn't go");
  assert.equal(await box().inputValue(), "Half a thought");
});

test("shows a mistake until it is corrected, and what is typed after it", { skip }, async () => {
  change("components/chat/start.tsx", "export const Ask = () => (", "export const Ask = () => ((");
  await mistake().waitFor();
  putBack();
  await mistake().waitFor({ state: "detached" });
  assert.equal(await box().inputValue(), "Half a thought");
});

test("takes a route's new code with the next request", { skip }, async () => {
  const pid = await main("require('electron').app.getAppMetrics().find((p) => p.name === 'Learnbetter server')?.pid");
  change("app/health/route.ts", '"Learnbetter"', '"Changed"');
  await until(async () => (await health()).includes("Changed"), "The new answer didn't come");
  assert.equal(await main("require('electron').app.getAppMetrics().find((p) => p.name === 'Learnbetter server')?.pid"), pid);
});

test("starts its server again for code that was used at the start, in the same window and place", { skip }, async () => {
  await page.getByRole("navigation").getByRole("link", { name: "Library" }).click();
  await page.waitForURL("**/library");
  await page.evaluate(() => (window.before = true));
  const state = () =>
    page.evaluate(async () => (await fetch("/v2/desktop/state", { method: "POST", headers: { "x-slate-account": document.querySelector("meta[name=learnbetter-account]").content, "content-type": "application/json" }, body: "{}" })).json()).catch(() => {});
  assert.equal((await state()).budgetUsd, 20);
  change("lib/server/desktop/desk.ts", 'background: "auto", budgetUsd: 20 };', 'background: "auto", budgetUsd: 21 };');
  await until(async () => (await state())?.budgetUsd === 21, "The new limit didn't come");
  await until(() => page.evaluate(() => !window.before).catch(() => false), "The page didn't load again");
  assert.equal(page.url(), origin + "/library");

  // One that can't start says why, and is there again once it can.
  change("lib/server/desktop/start.ts", "const keys = createKeyring();", 'throw Error("not <b>today</b>");');
  await page.getByText("not <b>today</b>").waitFor();
  putBack();
  await page.waitForURL(origin + "/library");
  await page.getByRole("navigation").getByRole("button", { name: "New chat", exact: true }).waitFor();
});

test("nobody but the window reaches it, nor what Next answers by itself", { skip }, async () => {
  for (const path of ["/", "/health", "/v2/desktop/state", "/_next/hmr?id=x", "/_next/static/x.js", "/__nextjs_source-map?filename=x", "/__nextjs_original-stack-frames"])
    for (const headers of [{}, { [SECRET]: "guess", origin }, { [SECRET]: "gu\u00e9ss" }]) assert.equal((await fetch(origin + path, { headers })).status, 403, path);
  // A page elsewhere that would listen to the updates.
  const heard = await new Promise((done) => Object.assign(new WebSocket(origin.replace("http", "ws") + "/_next/hmr?id=x"), { onopen: () => done("open"), onerror: () => done("refused") }));
  assert.equal(heard, "refused");
});

test("has data, a window and a lock of its own beside the app's", { skip }, async () => {
  assert.match(await main("require('electron').BrowserWindow.getAllWindows()[0].getTitle()"), new RegExp(`^Live \\(${basename(root)}\\): .*Learnbetter`));
  assert.deepEqual(readdirSync(join(config, "Learnbetter")), ["Dev"]);
  const beside = await open("", { XDG_CONFIG_HOME: config });
  assert.notEqual(beside.origin, origin);
  assert.deepEqual(readdirSync(join(config, "Learnbetter")).sort(), ["Desktop", "Dev"]);
  assert.equal(await beside.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle()), await beside.page.title());
  await close(beside.app);
  await page.getByRole("navigation").getByRole("button", { name: "New chat", exact: true }).waitFor();
});

test("another checkout is told whose window is open, and doesn't get it", { skip }, () => {
  const other = mkdtempSync(join(tmpdir(), "learnbetter-checkout-"));
  try {
    mkdirSync(join(other, "desktop"));
    for (const name of readdirSync(join(root, "desktop"))) if (/\.(mjs|png)$|^package\.json$/.test(name)) cpSync(join(root, "desktop", name), join(other, "desktop", name));
    for (const name of ["node_modules", "desktop/node_modules"]) if (existsSync(join(root, name))) symlinkSync(join(root, name), join(other, name));
    const start = (from) => spawnSync(process.execPath, [join(from, "desktop/live.mjs"), wayland], { env: { ...process.env, LEARNBETTER_FOLDER: join(config, "Learnbetter/Dev") }, encoding: "utf8", timeout: 30_000 });
    const refused = start(other);
    assert.equal(refused.status, 3, refused.stderr);
    assert.ok(refused.stderr.includes(`Not opened: the live version of ${root} is open and has the data in`), refused.stderr);
    const again = start(root);
    assert.equal(again.status, 0, again.stderr);
    assert.ok(again.stderr.includes("is open already"), again.stderr);
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("the app itself starts again when its own code changes, and stays as it is with a mistake", { skip }, async () => {
  let from = said.length;
  change("desktop/window.mjs", "export function trusted(", "export function trusted((");
  await until(() => /desktop\/window\.mjs:\d+/.test(said.slice(from)), "Nothing is said of the mistake");
  await page.getByRole("navigation").getByRole("button", { name: "New chat", exact: true }).waitFor();
  putBack();
  await until(() => said.slice(from).includes("corrected"), "Nothing is said of the correction");
  from = said.length;
  change("desktop/main.mjs", "width: 1280,", "width: 1000,");
  await look(from);
  await until(() => page.evaluate(() => innerWidth === 1000), "The window isn't new");
  // One that ends it before it has begun touches nobody else's folder, and is over once corrected.
  from = said.length;
  change("desktop/keys.mjs", "export function openKeys(", 'throw Error("not today");\nexport function openKeys(');
  await until(() => said.slice(from).includes("not today"), "The mistake isn't said");
  from = said.length;
  putBack();
  await look(from);
  assert.deepEqual(readdirSync(join(config, "Learnbetter")).sort(), ["Desktop", "Dev"]);
});

test("is refused by what packs the site", { skip }, () => {
  assert.throws(() => refuseLocal(join(root, ".next-local/desktop-dev")), /signs everybody in/);
});

test("ends with all it started", { skip }, async () => {
  const started = family(live);
  assert.ok(started.length > 5, "It has processes of its own");
  live.kill("SIGTERM");
  assert.equal(await new Promise((r) => live.once("exit", r)), 0);
  const left = () => started.filter(({ pid, args }) => existsSync(`/proc/${pid}`) && !/ Z /.test(readFileSync(`/proc/${pid}/stat`, "utf8")) && args);
  await until(() => !left().length, "Something is left of it", 6000);
  assert.ok(!existsSync(join(config, "Learnbetter/Dev/server.lock")));
});

test("isn't in a packed app, whatever it is told", { skip: !process.env.APP || keychain }, async () => {
  config = mkdtempSync(join(tmpdir(), "learnbetter-live-"));
  const packed = await open("", { XDG_CONFIG_HOME: config }, ["--live"]);
  assert.deepEqual(readdirSync(join(config, "Learnbetter")), ["Desktop"]);
  assert.ok(!(await packed.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle())).startsWith("Live"));
  assert.equal(await packed.page.evaluate(async () => (await fetch("/_next/hmr")).status), 404);
  await close(packed.app);
});
