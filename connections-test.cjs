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
    const p = await b.newPage({ viewport: { width: 1600, height: 960 } });
    p.setDefaultTimeout(6500);
    const errors = [],
      requests = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const token = "X".repeat(43);
    await p.route("http://127.0.0.1:11435/chat", async (route) => {
      const req = route.request();
      requests.push({
        auth: req.headers().authorization,
        body: req.postDataJSON(),
      });
      await route.fulfill({
        json: { message: { content: "Testing the bridge" } },
      });
    });
    await p.goto(pathToFileURL(resolve("dist/index.html")).href);
    const click = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    await click("AI chat");
    await click("Find connections");
    await p.locator(".graph canvas[data-tracing=true]").first().waitFor();
    await p.locator(".mini-graph canvas[data-tracing=true]").waitFor();
    await p.waitForTimeout(940);
    if (process.env.CAPTURE)
      await p.screenshot({ path: "Slate-1.6.0-Connections.png" });
    assert.equal(requests.length, 0);
    await click("Zoom in preview");
    await click("Fit preview");
    await click("Collapse mini graph");
    await click("Expand mini graph");
    await click("Replay path");
    await p.locator(".mini-graph canvas[data-tracing=true]").waitFor();
    p.once("dialog", (d) => d.accept());
    await p.getByRole("button", { name: /^Link to / }).click();
    await p.getByText("Link added", { exact: true }).waitFor();
    await click("Close mini graph");
    await click("Toggle floating local graph");
    await p.locator(".mini-graph").waitFor();
    await click("Close mini graph");
    await click("New chat");
    await click("Chat settings");
    await click("OpenAI");
    await p.getByLabel("Pairing token", { exact: true }).fill(token);
    await click("Done");
    await p.getByLabel("Message Kettle").fill("Hello");
    await click("Send message");
    await p.getByText("Testing the bridge", { exact: true }).waitFor();
    assert.deepEqual(requests, [
      {
        auth: "Bearer " + token,
        body: {
          model: "gpt-4.1-mini",
          messages: [{ role: "user", content: "Hello" }],
        },
      },
    ]);
    assert.equal(
      await p.evaluate((t) => JSON.stringify(localStorage).includes(t), token),
      false,
    );
    await p
      .locator(".graph canvas[data-tracing=true]")
      .waitFor({ state: "hidden", timeout: 8000 });
    assert.deepEqual(errors, []);
    console.log(
      "PASS connection traces, mini graph, collapse, zoom, replay, neutral cleanup and paired OpenAI request with stub",
    );
  } finally {
    await b.close();
  }
})();
