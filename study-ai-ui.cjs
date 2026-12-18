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
      let calls = 0;
      await p.route("http://127.0.0.1:11434/api/chat", async (route) => {
        const body = route.request().postData();
        assert(!body.includes("Cảm ơn"));
        calls++;
        await route.fulfill({
          json: {
            message: {
              content: JSON.stringify(
                calls === 1
                  ? { question: "How would you solve Two Sum in linear time?" }
                  : {
                      rating: 2,
                      feedback:
                        "You identified the complement lookup. Store the index after checking for a match to avoid reusing one element. Include the O(n) extra space cost.",
                    },
              ),
            },
          },
        });
      });
      try {
        if (width < 600) {
          await btn("More", p.locator(".phone-nav")).click();
          await btn("Open AI chat").click();
        } else await btn("AI chat").click();
        await btn("Chat settings").click();
        await p.getByLabel("Ollama model").fill("test-tutor");
        await btn("Study with this bot").click();
        const d = p.locator(".study-room");
        await btn("Quiz me", d).click();
        await d
          .getByText("How would you solve Two Sum in linear time?")
          .waitFor();
        await d
          .locator("textarea")
          .fill("Store numbers in a hash map and look up the complement.");
        await btn("Evaluate", d).click();
        await d.getByText("Suggested · Hard").waitFor();
        await p.screenshot({ path: "/tmp/feedback" + width + ".png" });
        assert.equal(calls, 2);
        await d.locator(".study-grade button").nth(2).click();
        await d.getByText("#vocab").waitFor();
        console.log("PASS AI UI", width);
      } catch (e) {
        console.log((await p.locator("body").innerText()).slice(-650));
        throw e;
      }
    }
  } finally {
    await b.close();
  }
})();
