const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
(async () => {
  const driver = (await import("@sparticuz/chromium")).default;
  const b = await chromium.launch({
    executablePath: await driver.executablePath(),
    args: [
      "--no-sandbox",
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
    ],
  });
  try {
    for (const mobile of [false, true]) {
      const p = await b.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
      });
      p.setDefaultTimeout(9000);
      const errors = [],
        calls = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("http://127.0.0.1:11434/api/chat", async (route) => {
        calls.push(route.request().postDataJSON());
        await route.fulfill({
          json: { message: { content: "Local model test reply" } },
        });
      });
      await require("./fixtures/chat-vault.cjs")(p);
      await p.goto(
        pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
      );
      const click = (name) =>
        p.getByRole("button", { name, exact: true }).first().click();
      const shot = async (name) => {
        if (!process.env.CAPTURE) return;
        await p.waitForTimeout(650);
        await p.screenshot({ path: "Slate-1.6.0" + name + ".png" });
      };
      await p.locator(".inline-title").first().waitFor();
      assert.equal(await p.locator(".studio-title").count(), 0);
      await click("AI chat");
      await p.locator(".sc-mascot :is(canvas,svg):visible").first().waitFor();
      console.log(
        mobile ? "Mobile" : "Desktop",
        (await p.locator(".sc-mascot canvas").count()) ? "3D canvas" : "SVG",
      );
      await shot(mobile ? "-MobileChat" : "-Chat");
      // Outside synced notes, chat has no model: questions are disabled and
      // local commands still work.
      await p
        .getByText("Claude works with your synced notes", { exact: false })
        .first()
        .waitFor();
      await p.getByLabel("Message Fillament").fill("Hello");
      assert.equal(await p.getByLabel("Send message").isDisabled(), true);
      await p.getByLabel("Message Fillament").fill("/read");
      await click("Send message");
      await p.locator(".sc-answer").last().waitFor();
      assert.match(await p.locator(".sc-answer").last().innerText(), /attention/);
      assert.equal(calls.length, 0);
      for (const name of ["OpenAI", "ChatGPT", "ACP", "On device"])
        assert.equal(
          await p.getByRole("button", { name, exact: true }).count(),
          0,
        );
      await click("Close chat");
      assert.deepEqual(errors, []);
      await p.close();
    }
    console.log(
      "PASS chat without Claude offers local commands only, with no other AI providers",
    );
  } finally {
    await b.close();
  }
})();
