const { chromium } = require("playwright-core");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
async function test() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 820 },
    });
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.setDefaultTimeout(6500);
    await page.addInitScript(() => {
      localStorage.setItem(
        "slate:preferences",
        JSON.stringify({ defaultMode: "Source" }),
      );
      localStorage.setItem(
        "slate:notes",
        JSON.stringify({ "List.md": "Start" }),
      );
      localStorage.setItem("slate:id", JSON.stringify("List.md"));
    });
    await page.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const cm = page.locator(".note .cm-content").first();
    await cm.click();
    const key = (code) => page.keyboard.press(code);
    async function start(text) {
      await key("Control+a");
      await page.keyboard.insertText(text);
    }
    async function check(expected) {
      await page.waitForTimeout(60);
      const result = await page.evaluate(
        () => JSON.parse(localStorage.getItem("slate:notes"))["List.md"],
      );
      assert.equal(result, expected);
    }
    await start("- First");
    await key("Tab");
    await check("- First");
    await start("- [x] Space");
    await key("Enter");
    await check("- [x] Space\n- [ ] ");
    await key("Enter");
    await check("- [x] Space\n");
    await start("3. First\n4. Second");
    await key("Control+Home");
    await key("End");
    await key("Enter");
    await check("3. First\n4. \n5. Second");
    await start("> - [!] Draft");
    await key("Enter");
    await check("> - [!] Draft\n> - [ ] ");
    await key("Enter");
    await check("> - [!] Draft\n> ");
    await start("> First");
    await key("Enter");
    await check("> First\n> ");
    await start("- [x] Done");
    await key("Shift+Enter");
    await check("- [x] Done\n      ");
    await start("- Parent\n- Next\n\t- Child\n- Other");
    await key("Control+Home");
    await key("ArrowDown");
    await key("End");
    await key("Tab");
    await check("- Parent\n\t- Next\n\t\t- Child\n- Other");
    await key("Shift+Tab");
    await check("- Parent\n- Next\n\t- Child\n- Other");
    await key("Enter");
    await check("- Parent\n- Next\n\t- \n\t- Child\n- Other");
    await key("Enter");
    await check("- Parent\n- Next\n- \n\t- Child\n- Other");
    await key("Backspace");
    await check("- Parent\n- Next\n\n\t- Child\n- Other");
    await start("```md\n- literal\n```");
    await key("Control+Home");
    await key("ArrowDown");
    await key("End");
    await key("Enter");
    await check("```md\n- literal\n\n```");
    await start("- ");
    await cm.evaluate((el) => {
      const data = new DataTransfer();
      data.setData("text/plain", "* [x] Review\n- Log");
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        }),
      );
    });
    await check("- [x] Review\n- Log");
    await start("See ");
    await page.keyboard.type("[[");
    await check("See [[]]");
    await key("Escape");
    await key("Backspace");
    await check("See []");
    assert.deepEqual(errors, []);
    console.log(
      "PASS nested lists, tasks, numbering, quotes, soft breaks, code fences, paste and pairing",
    );
  } finally {
    await browser.close();
  }
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
