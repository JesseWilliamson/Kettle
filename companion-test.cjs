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
    for (const mobile of [false, true]) {
      const page = await browser.newPage({
        viewport: mobile
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        isMobile: mobile,
        hasTouch: mobile,
        reducedMotion: "reduce",
      });
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(
        pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
      );
      const click = async (name) => {
        const b = page.getByRole("button", { name, exact: true }).first();
        await (mobile ? b.tap() : b.click());
      };
      const view = page.locator(".blob-preview canvas");
      const open = async () => {
        if (mobile) {
          await page.locator(".inline-title, .slate-chat").first().waitFor();
          if (
            !(await page
              .getByRole("button", { name: "Chat settings", exact: true })
              .isVisible())
          )
            await click("AI chat");
          await click("Chat settings");
          await page.getByText("Customise blob", { exact: true }).tap();
        } else {
          await click("Settings");
          await click("AI companion");
        }
        await view.waitFor();
        await view.scrollIntoViewIfNeeded();
      };
      await open();
      const swatches = page.locator(".companion-colours button>span");
      assert.equal(await swatches.count(), 18);
      assert.ok(
        await swatches.evaluateAll((nodes) =>
          nodes.every(
            (el) =>
              el.getBoundingClientRect().width >= 15 &&
              getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)",
          ),
        ),
      );
      assert.equal(
        await page
          .locator(".blob-controls input[type=color],.custom-paint")
          .count(),
        0,
      );
      const frame = async () => {
        await page.evaluate(
          () =>
            new Promise((r) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(() => r())),
              ),
            ),
        );
      };
      const pixels = async () => {
        await frame();
        return view.evaluate((c) => {
          let eyes = 0,
            solid = 0,
            r = 0,
            g = 0,
            b = 0,
            hash = 0;
          const p = c
            .getContext("2d")
            .getImageData(0, 0, c.width, c.height).data;
          for (let i = 0; i < p.length; i += 4) {
            if (!p[i + 3]) continue;
            solid++;
            r += p[i];
            g += p[i + 1];
            b += p[i + 2];
            hash = (hash * 31 + p[i] + p[i + 1] * 3 + p[i + 2] * 7 + i) | 0;
            if (Math.min(p[i], p[i + 1], p[i + 2]) >= 236) eyes++;
          }
          return { eyes, solid, r, g, b, hash };
        });
      };
      const initial = await pixels();
      assert.ok(
        initial.b > initial.g && initial.g > initial.r && initial.eyes > 50,
      );
      assert.equal(
        await page
          .locator(".face-set button")
          .first()
          .getAttribute("aria-pressed"),
        "true",
      );
      assert.equal(
        await page
          .getByLabel("Azure colour", { exact: true })
          .getAttribute("aria-pressed"),
        "true",
      );
      await page.mouse.move(8, 25);
      await page.waitForTimeout(220);
      assert.deepEqual(
        await pixels(),
        initial,
        "Reduced motion should freeze the greeting",
      );
      if (!mobile) {
        for (const name of "Teal Violet Blue Pink Cloud Orange Circle Stone Cocoa".split(
          " ",
        )) {
          await click(name + " character");
          await click("Ink colour");
          const front = await pixels();
          assert.ok(front.eyes > 80, name + " needs visible eyes");
          const { body, eye } = await view.evaluate(
            require("./companion-fills.cjs"),
          );
          const colours = [body, eye];
          assert.deepEqual(colours, ["0,0,0", "244,245,247"]);
        }
        console.log("PASS all nine have exact solid fills and unlit eyes");
      }
      assert.ok(
        await view.evaluate(
          (el) =>
            getComputedStyle(el).pointerEvents === "none" &&
            el.tabIndex < 0 &&
            !el.hasAttribute("role"),
        ),
      );
      await click("Rose colour");
      await view.scrollIntoViewIfNeeded();
      const rose = await pixels();
      assert.ok(rose.r > rose.g * 2);
      await click("Custom colour");
      const hex = page.getByLabel("Hex colour", { exact: true });
      assert.equal(await hex.inputValue(), "#ff3097");
      const field = page.locator(".colour-field");
      await (mobile ? field.tap() : field.click());
      assert.notEqual(await hex.inputValue(), "#ff3097");
      await hex.fill("#1257cb");
      await hex.blur();
      await view.scrollIntoViewIfNeeded();
      const custom = await pixels();
      assert.ok(custom.b > custom.r * 2);
      await page.reload();
      await open();
      await click("Custom colour");
      assert.equal(await hex.inputValue(), "#1257cb");
      await click("Lagoon colour");
      assert.equal(await page.locator(".custom-paint").count(), 0);
      assert.deepEqual(errors, []);
      console.log(
        "PASS",
        mobile ? "mobile" : "desktop",
        "visible palette, live paint, persisted hex, reduced motion",
      );
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
