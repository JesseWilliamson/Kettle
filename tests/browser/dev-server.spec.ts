// The whole app end to end, with nothing mocked in the browser: the local dev
// server with its in-memory storage and stand-in Claude.
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { controls } from "../support/controls";
import { expect, test } from "../support/app";
import { freePort, whenReady } from "../support/next-site";

test.skip(process.env.TEST_APP === "old", "The dev server is the Next app's.");

let server: ChildProcess;
let origin: string;
let data: string;
async function start() {
  server = spawn("npx", ["next", "dev", "--hostname", "127.0.0.1"], {
    cwd: join(import.meta.dirname, "../.."),
    stdio: "ignore",
    detached: true,
    env: {
      ...process.env,
      NODE_ENV: "development",
      NEXT_DIST_DIR: ".next-test",
      FAKE_AI: "1",
      PORT: new URL(origin).port,
      FILLAMENT_DEV_DATA: data,
    },
  });
  await whenReady(origin, server);
}
const stop = async () => {
  const gone = new Promise((r) => server.once("exit", r));
  process.kill(-server.pid!, "SIGTERM");
  await gone;
};
test.beforeAll(async () => {
  data = mkdtempSync(join(tmpdir(), "fillament-dev-"));
  origin = "http://localhost:" + (await freePort());
  await start();
});
test.afterAll(async () => {
  await stop();
  rmSync(data, { recursive: true, force: true });
});

test("a chat is answered, listed and still there after a reload and a restart", async ({ browser }) => {
  test.setTimeout(120_000);
  // next dev compiles each route on first use, and again after the restart.
  const page = await browser.newPage();
  page.setDefaultTimeout(30_000);
  const ui = controls(page);
  await page.goto(origin, { timeout: 30_000 });
  await ui.message.fill("Hello there");
  await ui.send.click();
  await ui.replies.getByText("Claude isn't connected in local dev").waitFor();
  await expect(page).toHaveURL(/\/c\/c_\w{12}$/);
  await ui.nav.getByRole("link", { name: "Hello there" }).first().waitFor();
  await page.reload();
  await ui.sent.getByText("Hello there").waitFor();
  await ui.replies.getByText("Claude isn't connected in local dev").waitFor();
  const chat = page.url();
  // A note goes through the real routes and storage too.
  await ui.nav.getByRole("button", { name: "New note" }).click();
  await ui.noteTitle.fill("Kept");
  await ui.noteText.fill("Words to keep");
  await page.getByRole("status").filter({ hasText: /^\s*Saved$/ }).waitFor({ timeout: 60_000 });
  const note = page.url();
  await page.reload();
  await expect(ui.noteText).toHaveValue("Words to keep", { timeout: 30_000 });
  expect(page.url()).toBe(note);
  await page.close();
  await stop();
  await start();
  const later = await browser.newPage();
  later.setDefaultTimeout(30_000);
  await later.goto(chat, { timeout: 30_000 });
  await controls(later).replies.getByText("Claude isn't connected in local dev").waitFor();
  await later.close();
});
