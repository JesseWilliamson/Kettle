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
      const content = [
        '{"kettleNotes":{"traverse":"Atlas.md","depth":3}}',
        '{"kettleNotes":{"read":"Dock.md","offset":12000}}',
        "Meet on Saturday at Berth 17.",
      ][calls.length - 1];
      await route.fulfill({ json: { message: { content } } });
    });
    await click("Chat settings");
    await p.getByLabel("Recall agent memories").check();
    await p.getByLabel("Ollama model").fill("fixture");
    await click("Done");
    await click("Vault access");
    await ask("Where should we meet at the harbour?");
    await p
      .getByText("Meet on Saturday at Berth 17.", { exact: true })
      .waitFor();
    assert.equal(calls.length, 3);
    assert.match(calls[1], /Beacon.md/);
    assert.match(calls[2], /Berth 17/);
    assert.match(calls[2], /Saturday/);
    assert.doesNotMatch(calls[2], /Friday/);
    await p.waitForTimeout(1200);
    await shot("chain");
    await p.reload();
    await click("AI chat").catch(() => {});
    if (!(await p.locator(".sc-composer").isVisible())) await click("AI chat");
    await ask("/recall harbour");
    await p
      .getByText(/Saturday.*You/)
      .last()
      .waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS mobile AI, corrections, graph, read pagination, memory and model tool chain, persistence",
    );
  } catch (e) {
    console.error(errors, e);
    await shot("fail").catch(() => {});
    process.exitCode = 1;
  } finally {
    await browser.close();
  }
})();
