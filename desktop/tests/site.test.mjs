// The app and the site as both are built, together: the person signs in and
// removes the computer in a real browser, on the site's own pages. Only Neon and
// AWS are played (tests/support/account-site.ts). It needs the site's build, from
// npm run build in the folder above. SHOTS keeps pictures.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { chromium } from "playwright-core";
import { chromiumPath } from "../../tests/support/browser.ts";
import { startSite } from "../../tests/support/account-site.mjs";
import { choose, connectAgent, end, keychain, newChat, open, say, settings, trouble } from "./program.mjs";

let folder, app, page, site, browser, tab;
const errors = [];
const shot = async (name, of) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  await of.waitForTimeout(400);
  await of.screenshot({ path: join(process.env.SHOTS, "site-" + name + ".png") });
};
/** Signs in from the app, with the clicks in both windows. */
async function signIn(button) {
  const next = app.evaluate(({ shell }) => new Promise((done) => (shell.openExternal = async (url) => done(url))));
  await page.getByRole("button", { name: button, exact: true }).click();
  if (!keychain) await page.getByRole("button", { name: "Only until I close the app" }).click();
  await tab.goto(await next);
  await tab.getByRole("heading", { name: "Connect the desktop app?" }).waitFor();
  assert.deepEqual((await tab.getByRole("definition").allInnerTexts()).map((t) => t.trim()), ["ada@example.com", hostname().slice(0, 64)]);
  await shot("connect", tab);
  await tab.getByRole("button", { name: "Connect", exact: true }).click();
  await tab.getByText("You can go back to Learnbetter").waitFor();
  await shot("connected", tab);
}

afterEach(async (t) => {
  if (!t.passed) for (const [name, of] of Object.entries({ app: page, browser: tab })) await shot("failed-" + name, of).catch(() => {});
});
before(async () => {
  assert.ok(existsSync(join(import.meta.dirname, "../../.next/standalone/server.js")), "Build the site first: npm run build in the folder above.");
  folder = mkdtempSync(join(tmpdir(), "learnbetter-site-"));
  site = await startSite({ built: true });
  browser = await chromium.launch({ executablePath: chromiumPath() });
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, colorScheme: "dark" });
  await context.addCookies([{ name: "__Secure-neon-auth.session_token", value: "ada", domain: "127.0.0.1", path: "/", secure: true }]);
  tab = await context.newPage();
  tab.setDefaultTimeout(20_000);
  tab.on("pageerror", (e) => errors.push(e.message));
  ({ app, page } = await open(folder, { LEARNBETTER_SITE: site.site, LEARNBETTER_STORAGE: site.storage }));
  page.on("pageerror", (e) => errors.push(e.message));
});
after(async () => {
  await end(app);
  await browser?.close();
  await site?.stop();
  rmSync(folder, { recursive: true, force: true });
});

test("an agent on this computer answers in the account, until the computer is removed there", async () => {
  await settings(page, "Models");
  await connectAgent(page);
  await settings(page, "Account");
  await signIn("Sign in");
  await page.getByText("You are signed in as Ada (ada@example.com).").waitFor();
  await newChat(page);
  await choose(page, /^Small/);
  await say(page, "LOOK at primes");
  await page.getByText(/Found: /).waitFor();
  await page.getByText("Small · included in your plan").waitFor();
  await shot("chat-in-app", page);

  // The browser has the same chat, and the computer in its list.
  await tab.goto(site.site + "/");
  await tab.getByRole("link", { name: "LOOK at primes" }).first().click();
  await tab.getByText(/Found: /).waitFor();
  await shot("chat-in-browser", tab);
  await tab.goto(site.site + "/settings/account");
  await tab.getByText("Connected computers").waitFor();
  await shot("computers", tab);
  await tab.getByRole("button", { name: "Remove " + hostname().slice(0, 64) }).click();
  await tab.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await tab.getByText("Connected computers").waitFor({ state: "hidden" });

  // The app says so with the next thing it asks for, and is only as good as before.
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await trouble(page).getByText("This computer isn’t signed in to your account any more.").waitFor();
  await shot("removed", page);
  await signIn("Sign in again");
  await trouble(page).waitFor({ state: "hidden" });
  await say(page, "LOOK once more");
  await page.getByText(/Found: /).waitFor();
  assert.ok((await site.browser("ada", "/v2/chats")).json.chats.some((c) => c.title === "LOOK once more"));

  await settings(page, "Account");
  await page.getByRole("button", { name: "Log out" }).click();
  await page.getByText("Learnbetter works without one.").waitFor();
  assert.deepEqual((await site.browser("ada", "/v2/desktop-link", { action: "list" })).json.computers, []);
  assert.equal(await page.getByText("LOOK once more").count(), 0);
  assert.deepEqual(errors, []);
});
