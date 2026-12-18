const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  p.setDefaultTimeout(3500);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => p.screenshot({ path: "/tmp/" + name + ".png" });
  const btn = (name) => p.getByRole("button", { name, exact: true }).first();
  const click = (name) => btn(name).click();
  const ask = async (q) => {
    await p.locator(".sc-composer textarea").fill(q);
    await click("Send message");
  };
  try {
    await p.goto(
      require("url").pathToFileURL(require("path").resolve("dist/index.html"))
        .href,
    );
    await p.evaluate(() => {
      localStorage.clear();
      for (const [key, v] of Object.entries({
        notes: {
          "Atlas.md": "# Harbour walks\n\nSee [[Harbour]] and [[Trail maps]].",
          "Harbour.md": "[[Dock]] and [[Lighthouse]]",
          "Trail maps.md": "[[Dock]]",
          "Lighthouse.md": "[[Beacon]]",
          "Beacon.md": "Battery",
          "Dock.md": "x".repeat(12000) + "Berth 17",
        },
        id: "Atlas.md",
        recent: ["Atlas.md"],
      }))
        localStorage.setItem("slate:" + key, JSON.stringify(v));
      localStorage.setItem("kettle-chatgpt-plan-welcome", "seen");
    });
    await p.reload();
    await click("AI chat");
    await p.waitForTimeout(850);
    await shot("mobile");
    await click("Memory");
    await click("Add a memory");
    await p.locator(".km textarea").fill("Meet at the harbour on Friday.");
    await click("Save memory");
    await click("Correct");
    await p.locator(".km textarea").fill("Meet at the harbour on Saturday.");
    await click("Save memory");
    await click("History");
    await p
      .getByText("Meet at the harbour on Friday.", { exact: true })
      .waitFor();
    await click("Current");
    await shot("memory");
    await click("Close memory");
    await click("Explore links");
    await p.locator(".km-route").waitFor();
    await p.waitForTimeout(900);
    await shot("links");
    await ask("/recall harbour");
    assert.match(await p.locator(".sc-answer").last().innerText(), /Saturday/);
    await ask("/read Dock --offset 12000");
    assert.match(await p.locator(".sc-answer").last().innerText(), /Berth 17/);
    const calls = [];
    await p.route("**/api/chat", async (route) => {
      calls.push(route.request().postDataJSON().messages.at(-1).content);
      const input = JSON.parse(calls.at(-1));
      const id = input.memory?.records[0]?.id;
      const content = JSON.stringify(
        [
          {
            gap: "Which notes connect to Atlas?",
            kettleNotes: { traverse: "Atlas.md", depth: 3 },
          },
          {
            gap: "Confirm the berth",
            kettleNotes: { read: "Dock.md", offset: 12000 },
          },
          { gap: "Check the latest day", kettleMemory: "harbour" },
          { draft: "Meet on Saturday at Berth 17." },
          {
            answer: "Meet at Berth 18 [1].",
            citations: [{ path: "Dock.md", quote: "Berth 18" }],
          },
          {
            answer: "Meet on Saturday [1] at Berth 17 [2].",
            citations: [
              { path: id, quote: "Meet at the harbour on Saturday." },
              { path: "Dock.md", quote: "Berth 17" },
            ],
          },
        ][calls.length - 1],
      );
      await route.fulfill({ json: { message: { content } } });
    });
    await click("Chat settings");
    await p.getByLabel("Recall agent memories").check();
    await p.getByLabel("Ollama model").fill("fixture");
    await click("Done");
    await click("Vault access");
    await click("Check sources");
    await shot("check-composer");
    await ask("Check the meeting details");
    await p
      .getByText("Meet on Saturday [1] at Berth 17 [2].", { exact: true })
      .waitFor({ timeout: 10000 });
    assert.equal(calls.length, 6);
    assert.match(calls[1], /Beacon.md/);
    assert.match(calls[2], /Berth 17/);
    assert.match(calls[3], /Saturday/);
    assert.doesNotMatch(calls.join(""), /Friday/);
    assert.equal(JSON.parse(calls[4]).sourceCheck.phase, "review");
    assert.match(JSON.parse(calls[5]).sourceCheck.feedback, /did not match/);
    await p.locator("details.sc-verified summary").click();
    await p
      .locator("details.sc-verified blockquote")
      .last()
      .scrollIntoViewIfNeeded();
    await p.waitForTimeout(650);
    await shot("check-result");
    assert(
      await p
        .locator(".sc-body")
        .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    );
    assert.equal(await p.locator("details.sc-verified blockquote").count(), 2);
    await click("Vault access");
    assert.equal(
      await btn("Check sources").getAttribute("aria-pressed"),
      "false",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS graph, note and memory follow-ups, draft review, rejection, corrected citations, scope switch",
    );
  } catch (e) {
    console.error(errors, e);
    await shot("fail").catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
