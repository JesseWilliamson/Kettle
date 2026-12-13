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
    let done;
    const hold = new Promise((r) => (done = r));
    let sent = [];
    await p.route("**/api/chat", async (route) => {
      const req = route.request().postDataJSON();
      const q = req.messages.at(-1).content;
      sent.push(q);
      if (q === "First chat") await hold;
      await route.fulfill({ json: { message: { content: "Reply for " + q } } });
    });
    await p.goto(pathToFileURL(resolve("dist/index.html")).href);
    await click("AI chat");
    const ask = async (root, q) => {
      await click("Chat settings", root);
      await root.getByLabel("Ollama model").fill("test-llm");
      await click("Done", root);
      await root.locator("textarea").fill(q);
      await click("Send message", root);
    };
    const side = p.locator(".right .slate-chat");
    await ask(side, "First chat");
    await side.getByLabel("Stop generating").waitFor();
    await click("Move AI chat", side);
    await p
      .getByRole("menuitem", { name: "New AI chat tab", exact: true })
      .click();
    const main = p.locator(".note .slate-chat");
    await main.waitFor();
    await ask(main, "Second chat");
    await main.getByText("Reply for Second chat").waitFor();
    done();
    await side.getByText("Reply for First chat").waitFor();
    assert.equal(await main.getByText("Reply for First chat").count(), 0);
    assert.equal(await side.getByText("Reply for Second chat").count(), 0);
    assert.equal(sent.length, 2);
    await click("New chat", main);
    assert.equal(await p.locator('.tabs [data-key^=":AI chat/"]').count(), 2);
    await main.locator("textarea").fill("Another draft");
    await p.locator('.tabs [data-key^=":AI chat/"]').first().click();
    await main.getByText("Reply for Second chat").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS two concurrent model replies, independent main chat tabs and sidebar",
    );
  } finally {
    await browser.close();
  }
})();
