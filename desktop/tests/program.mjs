// The whole program as the tests open, use and end it: Electron with a window
// that nobody sees (headless.sh). APP starts a packed app instead of this folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { _electron } from "playwright-core";

const here = import.meta.dirname;
/** Whether the run has a keychain. */
export const keychain = !!process.env.KEYCHAIN;
/** The command of an agent that does as it is told (tests/support/acp-agent.mjs). */
export const agent = `"${process.execPath}" "${join(here, "../../tests/support/acp-agent.mjs")}"`;

/** Opens the app on a folder, with `env` on top of what a careless shell has set. */
export async function open(folder, env = {}, more = []) {
  const packed = process.env.APP || undefined;
  const app = await _electron.launch({
    // Playwright would switch it off.
    chromiumSandbox: true,
    executablePath: packed ?? createRequire(import.meta.url)("electron"),
    args: [...(packed ? [] : [join(here, "..")]), "--ozone-platform=wayland", ...more],
    env: { ...process.env, LEARNBETTER_FOLDER: folder, ANTHROPIC_API_KEY: "sk-from-the-shell", OPENROUTER_API_KEY: "sk-from-the-shell", ...env },
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(20_000);
  await page.getByRole("navigation").getByRole("button", { name: "New chat", exact: true }).waitFor();
  return { app, page, origin: new URL(page.url()).origin };
}
/** Everything the app started, and what that started. */
export function family(app) {
  const all = execFileSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" }).split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l) ?? []);
  const under = (pid) => all.filter(([, , parent]) => Number(parent) === pid).flatMap(([, child, , args]) => [{ pid: Number(child), args }, ...under(Number(child))]);
  return under(app.process().pid);
}
const alive = ({ pid }) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
/** Closes it, and sees that nothing of it is left. */
export async function close(app) {
  const started = family(app);
  assert.ok(started.length > 3, "It has processes of its own");
  await app.close();
  for (let i = 0; started.some(alive) && i < 60; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(started.filter(alive), []);
}
/** After the last test, also when one of them failed: an app that didn't start waits for somebody to read why. */
export async function end(app) {
  if (!app) return;
  const left = family(app);
  await Promise.race([app.close().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
  for (const { pid } of left.filter(alive)) process.kill(pid, "SIGKILL");
}
/** All that is stored in a folder, as text. */
export const everyFile = (folder) => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "latin1")).join("\n");

// What a person does.
export const settings = async (page, name) => {
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name, exact: true }).click();
};
/** The bar above everything that says that the account can't be used now. It goes once it can. */
export const trouble = (page) => page.getByRole("alert", { name: "Your account" });
export const newChat = async (page) => {
  await page.getByRole("navigation").getByRole("button", { name: "New chat", exact: true }).click();
  // Until it is there, one would write into the chat before.
  await page.getByRole("heading", { name: "What do you want to learn?" }).waitFor();
};
export const say = async (page, text) => {
  await newChat(page);
  await page.getByRole("textbox", { name: /message/i }).fill(text);
  await page.keyboard.press("Enter");
};
export const choose = async (page, model) => {
  await page.getByRole("button", { name: /^Model:/ }).click();
  await page.getByRole("button", { name: /^Change model/ }).click();
  await page.getByRole("group", { name: "Select model" }).getByRole("button", { name: model }).click();
  await page.keyboard.press("Escape");
};
/** Connects the scripted agent in Settings, Models. */
export async function connectAgent(page) {
  await page.getByRole("button", { name: "Connect Another agent" }).click();
  const box = page.getByRole("dialog");
  await box.getByText("has your rights on this computer").waitFor();
  await box.getByLabel("Name").fill("Scripted");
  await box.getByLabel("Command").fill(agent);
  await box.getByRole("button", { name: "Test" }).click();
  await box.getByText("Scripted answered (1.2.3).").waitFor();
  await box.getByRole("button", { name: "Connect", exact: true }).click();
  await box.waitFor({ state: "hidden" });
}
