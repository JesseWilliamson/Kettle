const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: [
      "--no-sandbox",
      "--enable-unsafe-swiftshader",
      "--use-gl=angle",
      "--use-angle=swiftshader",
    ],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(5500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("console", (m) => {
      if (m.type() === "error") console.error(m.text().slice(0, 550));
    });
    await p.goto(pathToFileURL(resolve("dist/index.html")).href);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await click("Settings");
    await click("AI companion");
    const view = p.locator(".blob-preview .slate-bot");
    await view.waitFor();
    await click("Cloud character");
    await p.getByLabel("Blob motion speed").press("Home");
    await p.waitForTimeout(600);
    if (process.env.CAPTURE)
      await p.screenshot({ path: "Slate-1.6.0-Blob.png" });
    await p.reload();
    await click("Settings");
    await click("AI companion");
    assert.equal(
      await p
        .getByRole("button", { name: "Cloud character" })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(await p.getByLabel("Blob motion speed").inputValue(), "0");
    await click("Reset all");
    await p.keyboard.press("Escape");
    await click("AI chat");
    const chat = p.locator(".right .slate-chat");
    await chat.waitFor();
    const message = p.getByLabel("Message Fillament");
    await message.fill("Keep this draft");
    await p.locator('.right [data-side-key=":Backlinks"]').click();
    await p.locator('.right [data-side-key=":AI chat"]').click();
    assert.equal(await message.inputValue(), "Keep this draft");
    for (const [item, dest] of [
      ["Open in main tabs", ".note"],
      ["Move to left sidebar", ".left"],
      ["Move to right sidebar", ".right"],
    ]) {
      await click("Move AI chat");
      await p.getByRole("menuitem", { name: item, exact: true }).click();
      await p.locator(dest + " .slate-chat").waitFor();
      assert.equal(await message.inputValue(), "Keep this draft");
    }
    async function move(src, target, x = 0.5, y = 0.5) {
      await src.waitFor();
      await target.waitFor();
      await src.scrollIntoViewIfNeeded();
      const a = await src.boundingBox(),
        b = await target.boundingBox();
      await p.mouse.move(a.x + a.width * 0.42, a.y + a.height * 0.51);
      await p.mouse.down();
      await p.mouse.move(b.x + b.width * x, b.y + b.height * y, { steps: 20 });
      await p.mouse.move(b.x + b.width * x + 1, b.y + b.height * y + 1);
      await p.mouse.up();
    }

    await move(
      p.locator('.right [data-side-key=":AI chat"]'),
      p.locator(".note"),
    );
    await p.locator(".note .slate-chat").waitFor();
    assert.equal(await message.inputValue(), "Keep this draft");
    await move(
      p.locator('.tabs [data-key=":AI chat"]'),
      p.locator(".right .side-content").first(),
    );
    await chat.waitFor();
    assert.equal(await message.inputValue(), "Keep this draft");
    assert.deepEqual(errors, []);
    console.log(
      "PASS blob customisation, reset, persistence, sidebar and main tab transitions with retained draft",
    );
  } finally {
    await b.close();
  }
})();
