import { at, expect, test } from "../support/app";

for (const theme of [undefined, "light"] as const)
  test(`a message at the bottom of the page is ${theme ?? "dark by default"}, like the page`, async ({ open }) => {
    const { page, ui } = await open({ clock: "flow", theme });
    await ui.section("Chats").getByRole("button", { name: "Options for Prime numbers" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const message = page.getByRole("status").filter({ hasText: "Chat deleted." });
    await expect(message).toHaveCSS("background-color", theme ? "rgb(255, 255, 255)" : "rgb(40, 40, 40)");
    await expect(message).toHaveCSS("color", theme ? "rgb(29, 29, 31)" : "rgb(230, 230, 230)");
    if (process.env.LOOK) {
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.LOOK}/toast-${theme ?? "dark"}.png` });
    }
  });

test("chats can be renamed and deleted from the history", async ({ open }) => {
  const { page, ui, db } = await open({ clock: "flow" });
  const nav = ui.section("Chats");
  await nav.getByRole("link", { name: "Prime numbers" }).click();
  await at(page, "/c/c_PrimeSeed001");
  await ui.replies.getByText("A prime has exactly two divisors").waitFor();
  await ui.replies.getByRole("button", { name: "Every number has a prime factor" }).waitFor();
  await nav.getByRole("button", { name: "Options for Prime numbers" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const input = nav.getByRole("textbox", { name: "Chat name" });
  await input.fill("Euclid and primes");
  await input.press("Enter");
  await nav.getByRole("link", { name: "Euclid and primes" }).waitFor();
  await page.getByRole("heading", { level: 1, name: "Euclid and primes" }).waitFor();
  await expect.poll(() => db.chats.find((c) => c.id === "c_PrimeSeed001").title).toBe("Euclid and primes");
  // The title in the header renames too.
  await page.locator("header").getByRole("button", { name: "Euclid and primes" }).click();
  const title = page.locator("header").getByRole("textbox", { name: "Chat name" });
  await title.fill("Primes");
  await title.press("Enter");
  await nav.getByRole("link", { name: "Primes", exact: true }).waitFor();
  await expect.poll(() => db.chats.find((c) => c.id === "c_PrimeSeed001").title).toBe("Primes");
  // Delete, then undo.
  await nav.getByRole("button", { name: "Options for Primes" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await at(page, "/");
  await expect(nav.getByRole("link", { name: "Primes", exact: true })).toHaveCount(0);
  await page.getByText("Chat deleted. Its propositions stay in your graph.").waitFor();
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await nav.getByRole("link", { name: "Primes", exact: true }).waitFor();
  expect(db.log.includes("/v2/chats/delete"), "undo kept the chat").toBeFalsy();
  // It fades out, and the next one says the same.
  await expect(page.getByText("Chat deleted.")).toHaveCount(0);
  // Delete for good.
  await nav.getByRole("button", { name: "Options for Primes" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByText("Chat deleted.").waitFor();
  await page.clock.runFor(6500);
  await expect.poll(() => db.log).toContain("/v2/chats/delete");
  expect(db.chats.some((c) => c.id === "c_PrimeSeed001")).toBeFalsy();
  await expect(nav.getByRole("link", { name: "Primes", exact: true })).toHaveCount(0);
});

test("renaming a chat leaves the focus where the next click put it", async ({ open }) => {
  const { page, ui } = await open();
  await ui.section("Chats").getByRole("button", { name: "Options for Prime numbers" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await ui.section("Chats").getByRole("textbox", { name: "Chat name" }).fill("Primes");
  await ui.message.click();
  const link = ui.section("Chats").getByRole("link", { name: "Primes", exact: true });
  await link.waitFor();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await expect(ui.message).toBeFocused();
  // By keyboard it goes back to the chat in the list.
  await ui.section("Chats").getByRole("button", { name: "Options for Primes" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await ui.section("Chats").getByRole("textbox", { name: "Chat name" }).press("Escape");
  await expect(link).toBeFocused();
});
