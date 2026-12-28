// The sign-in page: what it asks the server, in which order, and what it says.
// The server's own part is in tests/server and cloud/test.mjs.
import type { Page } from "@playwright/test";
import { noOverflow } from "../support/app";
import { answer, expect, test } from "../support/visitor";

const email = "ada@example.com";
const field = (page: Page) => page.getByLabel("Email address");
const code = (page: Page) => page.getByLabel("Verification code");
const says = (page: Page) => page.locator("form").getByRole("status");
const press = (page: Page, name: string) => page.getByRole("button", { name }).click();
/** Something that happens when the test says so. */
function later() {
  let now = () => {};
  const until = new Promise<void>((r) => (now = r));
  return { until, now };
}

test("signs in with a code sent by email", async ({ visit, site }) => {
  const { page, asked } = await visit("/auth/login");
  const [sending, checking] = [later(), later()];
  const codes = await answer(page, "/auth/code", 200, {}, sending.until);
  const verified = await answer(page, "/auth/verify", 200, {}, checking.until);

  await field(page).fill("  " + email + " ");
  await press(page, "Email me a code");
  await expect(says(page)).toHaveText("Sending code…");
  await expect(field(page)).toBeDisabled();
  for (const name of ["Email me a code", "Continue with Google", "Continue with GitHub"]) await expect(page.getByRole("button", { name })).toBeDisabled();
  sending.now();

  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByText("Enter the six-digit code sent to " + email + ".")).toBeVisible();
  await expect(code(page)).toBeFocused();
  await expect(says(page)).toHaveText("");
  await code(page).fill("123456");
  await press(page, "Continue");
  await expect(says(page)).toHaveText("Checking code…");
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  checking.now();

  await page.waitForURL(site.origin + "/");
  expect(codes).toEqual([{ email, otp: "" }]);
  expect(verified).toEqual([{ email, otp: "123456" }]);
  expect(asked).toEqual(["POST /auth/code", "POST /auth/verify"]);
});

for (const provider of ["google", "github"] as const)
  test("signs in with " + provider, async ({ visit, site }) => {
    const { page, asked } = await visit("/auth/login");
    const { until, now } = later();
    // Any page of another address will do for theirs.
    const sent = await answer(page, "/auth/social", 200, { url: site.origin + "/health?" + provider }, until);
    const name = provider === "google" ? "Continue with Google" : "Continue with GitHub";

    // It can't go without the address: it says so at the field.
    await press(page, name);
    await expect(field(page)).toBeFocused();
    await field(page).fill("not an address");
    await press(page, name);
    expect(await field(page).evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
    expect(asked).toEqual([]);

    await field(page).fill(email);
    await press(page, name);
    await expect(says(page)).toHaveText("Opening sign-in…");
    now();
    await page.waitForURL("**/health?" + provider);
    expect(sent).toEqual([{ provider, email }]);
  });

test("says why it didn't work, and lets one try again", async ({ visit }) => {
  // The browser reports every refused request itself.
  const { page } = await visit("/auth/login", { allowErrors: [/Failed to load resource/] });
  await field(page).fill(email);
  const why = page.getByText("it is checked against the list of people who were added");
  await expect(why).toBeVisible();
  const place = () => page.getByRole("button", { name: "Continue with GitHub" }).boundingBox();
  const before = await place();

  for (const [status, words] of [
    [403, "Sign-in is limited to approved accounts."],
    [500, "Could not start sign-in. Try again or use an email code."],
  ] as const) {
    await answer(page, "/auth/social", status);
    await press(page, "Continue with Google");
    await expect(says(page)).toHaveText(words);
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  }
  for (const [status, words] of [
    [403, "Sign-in is limited to approved accounts."],
    [429, "Please wait before trying again."],
    [500, "Could not send a code. Try again later."],
  ] as const) {
    await answer(page, "/auth/code", status);
    await press(page, "Email me a code");
    await expect(says(page)).toHaveText(words);
  }
  // What went wrong stands where the explanation was, and moves nothing.
  await expect(why).toBeHidden();
  expect(await place()).toEqual(before);
  await expect(field(page)).toHaveValue(email);

  await answer(page, "/auth/code", 200);
  await press(page, "Email me a code");
  for (const [status, words] of [
    [403, "Sign-in is limited to approved accounts."],
    [429, "Please wait before trying again."],
    [400, "Check the code or request a new one."],
  ] as const) {
    await answer(page, "/auth/verify", status);
    await code(page).fill("654321");
    await press(page, "Continue");
    await expect(says(page)).toHaveText(words);
    await expect(code(page)).toHaveValue("654321");
  }

  // Back to the start, with an empty field.
  await press(page, "Change email or request a new code");
  await expect(field(page)).toHaveValue("");
});

test("a lost connection is no dead end", async ({ visit }) => {
  const { page } = await visit("/auth/login", { allowErrors: [/Failed to load resource/] });
  await page.route("**/auth/*", (route) => route.abort());
  await field(page).fill(email);
  await press(page, "Continue with GitHub");
  await expect(says(page)).toHaveText("Could not start sign-in. Try again or use an email code.");
  await press(page, "Email me a code");
  await expect(says(page)).not.toHaveText(/Sending|Could not start/);
  await expect(page.getByRole("button", { name: "Email me a code" })).toBeEnabled();
});

test("coming back after a refusal by Google or GitHub, or with the Back button", async ({ visit, site }) => {
  const { page } = await visit("/auth/login?error=oauth");
  await expect(says(page)).toHaveText("Sign-in didn’t finish. Try again or use an email code.");
  // Loading the page again doesn't say it again.
  expect(page.url()).toBe(site.origin + "/auth/login");

  // Their page never opens, and Back shows this one as it was left.
  await answer(page, "/auth/social", 200, {}, new Promise(() => {}));
  await field(page).fill(email);
  await press(page, "Continue with Google");
  await expect(says(page)).toHaveText("Opening sign-in…");
  await page.evaluate(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await expect(says(page)).toHaveText("");
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  await expect(field(page)).toHaveValue(email);
});

test("with the keyboard alone", async ({ visit }) => {
  const { page } = await visit("/auth/login");
  await answer(page, "/auth/code", 200);
  const verified = await answer(page, "/auth/verify", 403, {}, new Promise(() => {}));
  const stops: string[] = [];
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press("Tab");
    stops.push(await page.evaluate(() => document.activeElement!.id || document.activeElement!.textContent!.trim()));
  }
  expect(stops).toEqual(["Learnbetter", "What is Learnbetter?", "email", "Email me a code", "Continue with Google", "Continue with GitHub", "Privacy and storage"]);
  await field(page).focus();
  await page.keyboard.type(email);
  await page.keyboard.press("Enter");
  await expect(code(page)).toBeFocused();
  await page.keyboard.type("123456");
  await page.keyboard.press("Enter");
  await expect.poll(() => verified).toEqual([{ email, otp: "123456" }]);
});

test("password managers and phones can fill it in", async ({ visit }) => {
  const { page } = await visit("/auth/login", { phone: true });
  await answer(page, "/auth/code", 200);
  await expect(field(page)).toHaveAttribute("type", "email");
  await expect(field(page)).toHaveAttribute("autocomplete", "email");
  await field(page).fill(email);
  await press(page, "Email me a code");
  await expect(code(page)).toHaveAttribute("autocomplete", "one-time-code");
  await expect(code(page)).toHaveAttribute("inputmode", "numeric");
  // iOS zooms in on fields with smaller type.
  expect(await code(page).evaluate((el) => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(16);
});

test("says what is kept and who gets it", async ({ visit }) => {
  const { page, asked } = await visit("/auth/login", { width: 390, height: 640 });
  await press(page, "Privacy and storage");
  const dialog = page.getByRole("dialog", { name: "Privacy and storage" });
  await expect(dialog.getByRole("heading", { level: 3 })).toHaveText(["What Learnbetter keeps", "Who answers", "Your graph and your notes", "Voice", "Signing in", "In this browser"]);
  // Only Claude is connected here, so the others aren't mentioned.
  await expect(dialog).toContainText("Your messages go to Anthropic");
  await expect(dialog).not.toContainText(/OpenRouter|Kimi|GPT/);
  // It is longer than the window, and scrolls.
  await dialog.getByText("A cookie keeps you signed in.").scrollIntoViewIfNeeded();
  await expect(dialog.getByText("A cookie keeps you signed in.")).toBeInViewport();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Privacy and storage" })).toBeFocused();
  expect(asked).toEqual([]);
});

test("fits a small phone, and follows the system's theme", async ({ visit }) => {
  for (const theme of ["dark", "light"] as const) {
    const { page } = await visit("/auth/login", { phone: true, width: 320, height: 568, theme });
    await noOverflow(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(page.locator("body")).toHaveCSS("background-color", theme === "dark" ? "rgb(28, 28, 28)" : "rgb(255, 255, 255)");
    // It follows along when that changes.
    await page.emulateMedia({ colorScheme: theme === "dark" ? "light" : "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme === "dark" ? "light" : "dark");
  }
});

test("its title, and what a shared link shows", async ({ visit }) => {
  const { page } = await visit("/auth/login");
  await expect(page).toHaveTitle("Sign in · Learnbetter");
  await expect(page.locator("link[rel=canonical]")).toHaveAttribute("href", /\/auth\/login$/);
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", "Sign in · Learnbetter");
  await page.getByRole("link", { name: "What is Learnbetter?" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("An AI teacher that asks before it explains");
  await expect(page).toHaveURL(/\/home$/);
});
