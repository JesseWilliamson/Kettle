const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url"),
  { resolve } = require("node:path");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    for (const mobile of [false, true]) {
      const p = await b.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1520, height: 940 },
        isMobile: mobile,
        hasTouch: mobile,
      });
      p.setDefaultTimeout(5000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      const button = (name) =>
        p.getByRole("button", { name, exact: true }).first();
      const click = (name) => button(name).click();
      const input = p.getByLabel("Message Fillament");
      const history = p.locator(".sc-history");
      await require("./fixtures/chat-vault.cjs")(p);
      await p.goto(pathToFileURL(resolve("dist/index.html")).href);
      await p.locator(".inline-title").first().waitFor();
      await click("AI chat");
      await input.fill("/search ideas connected");
      await click("Send message");
      await p.locator(".sc-response").waitFor();
      await input.fill("Draft about visual hierarchy");
      await click("New chat");
      await p.locator('[data-chat-id^=":AI chat/"] textarea').waitFor();
      assert.equal(await input.inputValue(), "");
      await input.fill("/search review agenda");
      await click("Send message");
      await input.fill("Second draft");
      if (!mobile) {
        assert.equal(await p.locator(".page-nav [aria-pressed]").count(), 0);
        assert.equal(
          await p.locator('.right [data-side-key^=":AI chat"]').count(),
          2,
        );
      }
      await click("Chat history");
      await history.waitFor();
      const first = "/search ideas connected";
      const second = "/search review agenda";
      await history.getByRole("button", { name: first, exact: true }).waitFor();
      assert.equal(await history.locator(".sc-history-open").count(), 2);
      await p.getByLabel("Search chats").fill("visual hierarchy");
      assert.equal(await history.locator(".sc-history-open").count(), 1);
      await p.getByLabel("Search chats").fill("");
      await history.locator(".sc-history-open").last().hover();
      await click("Rename " + first);
      await p.getByLabel("Chat title").fill("Design notes");
      await click("Save title");
      if (process.env.CAPTURE)
        await p.screenshot({
          path: "Fillament-1.6.5-" + (mobile ? "Mobile" : "History") + ".png",
        });
      await history
        .getByRole("button", { name: "Design notes", exact: true })
        .click();
      await p.locator('[data-chat-id=":AI chat"] textarea').waitFor();
      assert.equal(await input.inputValue(), "Draft about visual hierarchy");
      await p.reload();
      await p.waitForTimeout(450);
      if (!(await input.count())) await click("AI chat");
      await input.waitFor();
      await click("Chat history");
      await history.getByRole("button", { name: second, exact: true }).click();
      await p.locator('[data-chat-id^=":AI chat/"] textarea').waitFor();
      assert.equal(await input.inputValue(), "Second draft");
      await click("Chat history");
      await history
        .getByRole("button", { name: "Design notes", exact: true })
        .hover();
      await click("Delete Design notes");
      await click("Delete chat");
      await history
        .getByRole("button", { name: "Delete chat", exact: true })
        .waitFor({ state: "hidden" });
      await history
        .getByRole("button", { name: "Design notes", exact: true })
        .waitFor({ state: "detached" });
      assert.equal(await history.locator(".sc-history-open").count(), 1);
      await p.reload();
      await p.waitForTimeout(450);
      if (!(await input.count())) await click("AI chat");
      await click("Chat history");
      assert.equal(await history.locator(".sc-history-open").count(), 1);
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        mobile ? "mobile" : "desktop",
        "separate drafts, history search, rename, reload, resume and removal",
      );
      await p.close();
    }
  } finally {
    await b.close();
  }
})();
