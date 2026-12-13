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
      await click("Summarise this note");
      await click("Send message");
      await p.getByText("Key passages", { exact: false }).first().waitFor();
      assert.equal(calls.length, 0);
      await click("New chat");
      await click("Chat settings");
      await p.getByLabel("Ollama model").fill("test-local-model");
      await click("Done");
      const ask = async () => {
        await p.getByLabel("Message Kettle").fill("Hello");
        await click("Send message");
        await p
          .getByText("Local model test reply", { exact: true })
          .last()
          .waitFor();
      };
      await ask();
      assert.equal(calls[0].messages.at(-1).content, "Hello");
      assert.equal(calls[0].messages[0].role, "system");
      assert.match(calls[0].messages[0].content, /notebook companion/);
      assert.match(calls[0].messages[0].content, /# Unslop/);
      assert.match(calls[0].messages[0].content, /33\. Write whole sentences/);
      assert.doesNotMatch(
        calls[0].messages[0].content,
        /disable-model-invocation/,
      );
      assert.match(calls[0].messages[0].content, /no tools/);
      await click("Attach current note");
      await ask();
      await p
        .getByText("Local model test reply", { exact: true })
        .nth(1)
        .waitFor();
      assert(calls[1].messages.at(-1).content.includes("attention"));
      await click("Close chat");
      assert.deepEqual(errors, []);
      await p.close();
    }
    console.log(
      "PASS offline extraction, opt-in note sharing and simulated Ollama transport",
    );
  } finally {
    await b.close();
  }
})();
