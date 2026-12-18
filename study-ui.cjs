const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    for (const width of [390, 1250]) {
      const p = await b.newPage({
        viewport: { width, height: 844 },
        hasTouch: true,
      });
      p.setDefaultTimeout(3000);
      p.on("pageerror", (e) => console.error(e.message));
      await p.goto(
        require("node:url").pathToFileURL(
          require("node:path").resolve("dist/index.html"),
        ).href,
      );
      await p.evaluate(() => {
        localStorage.clear();
        localStorage.setItem(
          "slate:notes",
          JSON.stringify({
            "Algorithms/Two Sum.md":
              "#leetcode\nHow can you find two indices whose values add up to a target? :: Track values and indices in a hash map. For each value check the complement before inserting it. O(n) time and O(n) space.",
            "Vietnamese.md": "#vocab\nCảm ơn :: Thank you\nXin chào :: Hello",
          }),
        );
      });
      await p.reload();
      const btn = (name, root = p) =>
        root.getByRole("button", { name, exact: true }).first();
      const start = async () => {
        if (width < 600) await btn("More", p.locator(".phone-nav")).click();
        await btn("Study flashcards").click();
      };
      try {
        await start();
        const d = p.locator(".study-room");
        await d.waitFor();
        await p.waitForTimeout(300);
        await p.screenshot({ path: "/tmp/review" + width + ".png" });
        console.log((await d.innerText()).slice(0, 300));
        await d.getByLabel("Study deck").click();
        await p.getByRole("option",{name:"#vocab"}).click();
        await d.getByText("95% target").waitFor()
        await d.getByLabel("Study deck").click()
        await p.getByRole("option",{name:"All cards"}).click()
        await btn("Tag rules", d).click();
        await p.screenshot({ path: "/tmp/rules" + width + ".png" });
        await d.getByLabel("Target %").first().fill("93");
        await btn("Save rules").click();
        await d
          .locator("textarea")
          .fill("Use a hash map to find the complement.");
        await btn("Check wording").click();
        await d.locator(".study-grade button").nth(2).click();
        await btn("Undo rating").click();
        await btn("Reveal").click();
        await d.locator(".study-grade button").nth(2).click();
        await btn("New card", d).click();
        await d.getByLabel("Question").fill("Capital of Peru?");
        await d.getByLabel("Answer", { exact: true }).fill("Lima");
        await btn("Add to note").click();
        await p.waitForTimeout(750);
        await p.reload();
        await start();
        await btn("Cards", d).click();
        await d.getByText("Capital of Peru?").first().waitFor();
        await btn("Tag rules", d).click();
        assert.equal(await d.getByLabel("Target %").first().inputValue(), "93");
        console.log("PASS", width);
      } catch (e) {
        console.log((await p.locator("body").innerText()).slice(-480));
        throw e;
      }
    }
  } finally {
    await b.close();
  }
})();
