import type { Page } from "@playwright/test";
import { expect, go, test } from "../support/app";

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test("settings show account, usage, agents and appearance", async ({ open }) => {
  const { page, ui } = await open({ at: "/settings" });
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await page.getByRole("heading", { level: 2, name: "Account" }).waitFor();
  await page.getByText("ada@example.com").waitFor();
  await page.getByRole("button", { name: "Sign out" }).waitFor();
  await sections.getByRole("link", { name: "Usage & limits" }).click();
  await page.getByRole("heading", { level: 2, name: "Usage & limits" }).waitFor();
  await page.locator("meter").first().waitFor();
  await page.getByText("It includes reading your files and answers for your graph.").waitFor();
  await sections.getByRole("link", { name: "Agent access" }).click();
  await page.getByText(/connect over MCP/).waitFor();
  await page.getByRole("button", { name: "Create token" }).waitFor();
  await sections.getByRole("link", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Mint" }).check();
  const brand = page.getByRole("radio", { name: "Mint" });
  await expect(brand).toBeChecked();
  await page.getByRole("radio", { name: "Light" }).check();
  await expect.poll(() => background(page)).toBe("rgb(255, 255, 255)");
  await page.reload();
  await expect.poll(() => background(page), "the theme is remembered").toBe("rgb(255, 255, 255)");
  await go(page, "/");
  await go(page, "/graph");
  await ui.graph.waitFor();
  await go(page, "/settings/appearance");
  await page.getByRole("radio", { name: "Dark" }).check();
  await expect.poll(() => background(page)).not.toBe("rgb(255, 255, 255)");
});
