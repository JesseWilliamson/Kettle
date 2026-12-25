import { seed } from "../support/account";
import { at, expect, noOverflow, test } from "../support/app";

const card = (page) => page.getByRole("group", { name: "Usage this month" });

test("the ring shows this month's usage on hover, on focus and on a tap", async ({ open }) => {
  const { page, ui } = await open({ now: Date.parse("2026-12-26T10:00:00+11:00"), clock: "flow" });
  await ui.usage.hover();
  await card(page).getByText("$1.23 of $5.00 this month").waitFor();
  await card(page).getByText(/^Resets /).waitFor();
  // The pointer can cross to the card.
  await card(page).getByRole("link", { name: "See usage and limits" }).hover();
  await page.clock.runFor(1000);
  await expect(card(page)).toBeVisible();
  await page.mouse.move(700, 100);
  await expect(card(page)).toHaveCount(0);
  // By keyboard: the ring follows the account button, and the link follows the ring.
  await ui.accountMenu.focus();
  await page.keyboard.press("Tab");
  await expect(ui.usage).toBeFocused();
  await expect(card(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(card(page).getByRole("link")).toBeFocused();
  await page.keyboard.press("Enter");
  await at(page, "/settings/usage");
  await expect(card(page)).toHaveCount(0);
});

test("the account menu opens settings and usage, and signs out", async ({ open }) => {
  const { page, ui } = await open({ allowErrors: [/503/] });
  await ui.accountMenu.focus();
  await page.keyboard.press("Enter");
  const item = (name: RegExp) => page.getByRole("menuitem", { name });
  await expect(item(/^Settings/)).toBeFocused();
  await page.keyboard.press("Enter");
  await at(page, "/settings/account");
  await ui.accountMenu.click();
  await item(/^Usage/).click();
  await at(page, "/settings/usage");
  await page.route("**/auth/logout", (route) => route.fulfill({ status: 503, json: {} }));
  await ui.accountMenu.click();
  await item(/^Sign out/).click();
  await page.getByText("Could not sign out. Check your connection and reload.").waitFor();
});

test("the account stays in reach with the sidebar hidden and in the phone's drawer", async ({ open }) => {
  const { page, ui, db } = await open();
  await page.keyboard.press("Control+Shift+S");
  await expect(ui.nav).toHaveCount(0);
  await expect(ui.accountMenu).toHaveAccessibleName(/Usage: \$1\.23 of \$5\.00 used this month$/);
  await ui.accountMenu.click();
  await page.getByRole("menuitem", { name: "Usage $1.23 of $5.00" }).click();
  await at(page, "/settings/usage");

  const phone = await open({ phone: true, db });
  await phone.ui.openMenu.tap();
  await phone.ui.usage.tap();
  await card(phone.page).getByText("$1.23 of $5.00 this month").waitFor();
  await noOverflow(phone.page);
  await phone.ui.usage.tap();
  await expect(card(phone.page)).toHaveCount(0);
  await phone.ui.accountMenu.tap();
  await phone.page.getByRole("menuitem", { name: /^Settings/ }).tap();
  await at(phone.page, "/settings/account");
  await phone.ui.menu.waitFor({ state: "hidden" });
});

test("near and at the limit the ring says so, and the composer explains why chat stopped", async ({ open }) => {
  const high = await open({ db: { ...seed(), usd: 4.25 } });
  await expect(high.ui.usage).toHaveAccessibleName(/almost all of it$/);
  await expect(high.page.getByText(/AI budget/)).toHaveCount(0);
  const { page, ui } = await open({ db: { ...seed(), usd: 5 } });
  await expect(ui.usage).toHaveAccessibleName(/limit reached$/);
  const why = page.getByRole("status").filter({ hasText: "You’ve used this month’s $5.00 AI budget. Chat resumes on " });
  await why.waitFor();
  await why.getByRole("link", { name: "See usage" }).click();
  await at(page, "/settings/usage");
});
