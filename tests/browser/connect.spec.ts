// The page that connects the desktop app to an account: what it says, that only a
// click connects, and where the browser goes then. The server's own part is in
// tests/server/desktop-access.test.ts.
import type { Page } from "@playwright/test";
import { connectPath } from "../../lib/schema/desktop-link";
import { account } from "../support/account";
import { noOverflow } from "../support/app";
import { answer, expect, test } from "../support/visitor";

const asked = { port: 49152, state: "s".repeat(22), challenge: "c".repeat(43), name: "ada-laptop" };
const code = "k".repeat(43);
const button = (page: Page, name: string) => page.getByRole("button", { name });
/** The app, listening on this computer: which addresses it was called at. */
async function app(page: Page) {
  const called: string[] = [];
  await page.route("http://127.0.0.1:49152/**", (route) => {
    called.push(route.request().url());
    return route.fulfill({ contentType: "text/html", body: "<title>Connected</title><h1>Connected</h1>" });
  });
  return called;
}

test("connects the computer that asks on a click, and not before", async ({ visit }) => {
  const { page, asked: sent } = await visit(connectPath(asked), { signedIn: true });
  await expect(page).toHaveTitle("Connect the desktop app · Learnbetter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Connect the desktop app?");
  await expect(page.getByRole("definition")).toHaveText(["ada@example.com", "ada-laptop"]);
  const called = await app(page);
  const bodies = await answer(page, "/auth/desktop/connect", 200, { code });
  const headers = page.waitForRequest("**/auth/desktop/connect").then((r) => r.headers());
  // A click that comes with the page was meant for something else.
  await expect(button(page, "Connect")).toBeEnabled();
  expect(sent).toEqual([]);
  await button(page, "Connect").click();
  await page.waitForURL(/^http:\/\/127\.0\.0\.1:49152\//);
  expect(called).toEqual([`http://127.0.0.1:49152/connected?code=${code}&state=${asked.state}`]);
  expect(bodies).toEqual([asked]);
  expect((await headers)["x-slate-account"]).toBe(account);
});

test("the button waits for a moment when the page appears", async ({ visit }) => {
  const { page } = await visit(connectPath(asked), { signedIn: true, before: (page) => page.clock.install() });
  await page.clock.pauseAt(Date.now() + 60_000);
  await expect(button(page, "Connect")).toBeEnabled();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(button(page, "Connect")).toBeDisabled();
  await page.clock.runFor(500);
  await expect(button(page, "Connect")).toBeDisabled();
  await page.clock.runFor(200);
  await expect(button(page, "Connect")).toBeEnabled();
});

test("someone who isn't signed in does that first, and comes back", async ({ visit }) => {
  const { page } = await visit(connectPath(asked) + "&error=oauth");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to connect");
  await expect(page.locator("form").getByRole("status")).toContainText("Sign-in didn’t finish");
  // Loading the page again doesn't say it again, and still knows the computer.
  await expect(page).toHaveURL(new RegExp(connectPath(asked).replace(/[?+]/g, "\\$&") + "$"));

  await answer(page, "/auth/code", 200);
  await answer(page, "/auth/verify", 200);
  await page.getByLabel("Email address").fill("ada@example.com");
  await button(page, "Email me a code").click();
  await page.getByLabel("Verification code").fill("123456");
  await page.context().addCookies([{ name: "__Secure-neon-auth.session_token", value: "test", domain: "127.0.0.1", path: "/", secure: true }]);
  await button(page, "Continue").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Connect the desktop app?");
  await expect(page.getByRole("definition").last()).toHaveText("ada-laptop");
});

test("Google and GitHub are told which computer waits", async ({ visit, site }) => {
  const { page } = await visit(connectPath(asked));
  const social = await answer(page, "/auth/social", 200, { url: site.origin + "/health" });
  await button(page, "Continue with GitHub").click();
  await page.waitForURL("**/health");
  expect(social).toEqual([{ provider: "github", connect: asked }]);
});

test("a link that the app didn't make connects nothing", async ({ visit }) => {
  for (const [name, value] of [["port", "80"], ["port", "49152@evil.example"], ["state", "x"], ["challenge", ""]]) {
    const { page } = await visit("/auth/desktop?" + new URLSearchParams({ ...asked, port: "49152", [name]: value }), { signedIn: true });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("This link doesn’t work");
    await expect(page.getByRole("button")).toHaveCount(0);
  }
});

test("what the computer calls itself is only text, and nobody can frame the page", async ({ visit }) => {
  const name = `<img src=x onerror=alert(1)> your bank`;
  const { page } = await visit(connectPath({ ...asked, name }), { signedIn: true, phone: true, width: 320, height: 568 });
  await expect(page.getByRole("definition").last()).toHaveText(name);
  await expect(page.locator("dd img")).toHaveCount(0);
  await noOverflow(page);
  const headers = (await page.request.get(page.url())).headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("no-referrer");
});

test("says why it didn't work, and lets one try again", async ({ visit }) => {
  const { page } = await visit(connectPath(asked), { signedIn: true, allowErrors: [/Failed to load resource/] });
  const called = await app(page);
  for (const [status, body, words] of [
    [500, {}, "Learnbetter had a problem. Try again in a moment."],
    [400, { error: "This account has as many computers as it can have." }, "This account has as many computers as it can have."],
  ] as const) {
    await answer(page, "/auth/desktop/connect", status, body);
    await button(page, "Connect").click();
    await expect(page.locator("main").getByRole("alert")).toHaveText(words);
  }
  await page.route("**/auth/desktop/connect", (route) => route.abort());
  await button(page, "Connect").click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("Couldn’t reach Learnbetter. Check your connection.");
  expect(called).toEqual([]);

  // The sign-in ran out while the page was open.
  await answer(page, "/auth/desktop/connect", 401);
  await page.context().clearCookies();
  await button(page, "Connect").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to connect");
});

test("another account can be used instead", async ({ visit }) => {
  const { page } = await visit(connectPath(asked), { signedIn: true });
  const sent = await answer(page, "/auth/logout", 200);
  await page.context().clearCookies();
  await button(page, "Use another account").click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sign in to connect");
  expect(sent).toHaveLength(1);
});
