const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
(async () => {
  const browser = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1680, height: 960 } });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const click = (name, root = p) =>
      root.getByRole("button", { name, exact: true }).first().click();
    await p.goto(pathToFileURL(resolve("dist/index.html")).href);
    await click("AI chat");
    const ask = async (root, q) => {
      await root.locator("textarea").fill(q);
      await click("Send message", root);
      await root.locator(".sc-question", { hasText: q }).waitFor();
      await root.locator(".sc-answer").last().waitFor();
    };
    const side = p.locator(".right .slate-chat");
    await ask(side, "/search first chat");
    await click("Move AI chat", side);
    await p
      .getByRole("menuitem", { name: "New AI chat tab", exact: true })
      .click();
    const main = p.locator(".note .slate-chat");
    await main.waitFor();
    await ask(main, "/search second chat");
    const has = (root, q) => root.locator(".sc-question", { hasText: q }).count();
    assert.equal(await has(main, "/search first chat"), 0);
    assert.equal(await has(side, "/search second chat"), 0);
    assert.equal(await has(side, "/search first chat"), 1);
    await click("New chat", main);
    assert.equal(await p.locator('.tabs [data-key^=":AI chat/"]').count(), 2);
    await main.locator("textarea").fill("Another draft");
    await p.locator('.tabs [data-key^=":AI chat/"]').first().click();
    await main.locator(".sc-question", { hasText: "/search second chat" }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS independent main chat tabs and sidebar",
    );
  } finally {
    await browser.close();
  }
})();
