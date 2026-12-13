import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { service } from "./service.mjs";
import assert from "node:assert/strict";
const origin = "https://slate.test";
const provider = {
  start: () => ({
    state: "ok",
    url: origin + "/auth/callback?state=ok&code=test",
  }),
  finish: () => ({
    user: subject.repeat(64),
    email: subject + "@example.invalid",
    expires: Date.now() + 360000,
  }),
  logout: origin + "/signed-out",
};
let subject = "a",
  cookie = "";
const app = service({
  origin,
  provider,
  file: ":memory:",
  html: readFileSync(new URL("../dist/index.html", import.meta.url), "utf8"),
});
const browser = await chromium.launch({
  executablePath: await (
    await import("@sparticuz/chromium")
  ).default.executablePath(),
  args: ["--no-sandbox"],
});
try {
  const p = await browser.newPage();
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  // Simulate the hosted redirects separately, then exercise the complete UI on one origin.
  async function login(user) {
    subject = user;
    const flow = (await app.handle(new Request(origin + "/auth/login"))).headers
      .get("set-cookie")
      .split(";")[0];
    const response = await app.handle(
      new Request(origin + "/auth/callback?state=ok&code=test", {
        headers: { cookie: flow },
      }),
    );
    cookie = response.headers.getSetCookie()[0].split(";")[0];
  }
  await p.route("**/*", async (route) => {
    const req = route.request();
    if (!req.url().startsWith(origin + "/")) return route.abort();
    const res = await app.handle(
      new Request(req.url(), {
        headers: { ...req.headers(), cookie },
        method: req.method(),
        body: req.postDataBuffer(),
      }),
    );
    await route.fulfill({
      status: res.status,
      headers: Object.fromEntries(res.headers),
      body: await res.text(),
    });
  });
  const btn = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const ready = async (user) => {
    await login(user);
    await p.goto(origin);
    await p
      .locator('[aria-label="Switch vault"]')
      .filter({ hasText: "My notes" })
      .waitFor();
  };
  await ready("a");
  await p.getByText("Create new note", { exact: true }).first().click();
  await p.locator(".dialog input").first().fill("Private journal");
  await p.keyboard.press("Enter");
  await p.locator('.left .file[title="Private journal.md"]').waitFor();
  await p.locator(".note .cm-content").first().click();
  await p.keyboard.insertText("Account A only");
  await p.waitForFunction(async () => {
    const root = await navigator.storage.getDirectory(),
      account = await root.getDirectoryHandle("account-" + "a".repeat(64)),
      dir = await account.getDirectoryHandle("My notes");
    try {
      return (
        await (
          await (await dir.getFileHandle("Private journal.md")).getFile()
        ).text()
      ).includes("Account A only");
    } catch {
      return false;
    }
  });
  await btn("Settings");
  await btn("Sync");
  await btn("Encrypted sync");
  await btn("Create new");
  await p.locator(".syncCheck input").check();
  await btn("Create encrypted vault");
  await p
    .locator(".syncDialog [role=status]")
    .filter({ hasText: "Sync complete" })
    .waitFor();
  cookie = "";
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.locator(".account-lock[open]").waitFor();
  await login("b");
  await p.getByRole("button", { name: "Check session" }).click();
  await p.locator(".account-lock[open]").waitFor();
  await login("a");
  await p.getByRole("button", { name: "Check session" }).click();
  await p.locator(".account-lock").waitFor({ state: "detached" });
  await p
    .locator(".note .cm-content")
    .filter({ hasText: "Account A only" })
    .waitFor();

  await btn("Settings");
  await btn("Account");
  await p.getByText("a@example.invalid", { exact: true }).waitFor();
  await btn("Sign out");
  await p.waitForURL(origin + "/signed-out");
  await ready("b");
  assert.equal(await p.locator('.file[title="Private journal.md"]').count(), 0);
  await btn("Settings");
  await btn("Sync");
  await btn("Encrypted sync");
  await p.locator("#slate-recovery-key").waitFor();
  assert.equal(await p.locator("#slate-recovery-key").inputValue(), "");
  await ready("a");
  await p.locator('.left .file[title="Private journal.md"]').click();
  await p
    .locator(".note .cm-content")
    .filter({ hasText: "Account A only" })
    .first()
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS two account identities share one browser profile, independent device files, sign out, encrypted upload, empty second account and restored first account",
  );
} finally {
  await browser.close();
  app.close();
}
