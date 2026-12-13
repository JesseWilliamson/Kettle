const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1770, height: 800 } });
    p.setDefaultTimeout(3500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("file://" + process.cwd() + "/dist/index.html");
    const button = (name) =>
      p.getByRole("button", { name, exact: true }).first();
    await button("Graph tab menu").click();
    await p.getByRole("menuitem", { name: "Move graph to main tabs" }).click();
    await p.locator(".note canvas").waitFor();
    const open = button("New tab");
    const tabs = p.locator(".tabs .tab");
    for (let i = 0; i < 14; i++) await open.click();
    assert.equal(await tabs.count(), 16);
    await p.waitForTimeout(200);
    await p.screenshot({
      path: "/tmp/tabstrip.png",
      clip: { x: 0, y: 0, width: 1770, height: 125 },
    });
    const rect = await tabs.first().boundingBox();
    assert(rect.width < 100 && rect.width > 65);
    await tabs.first().click();
    await p.locator(".note .cm-content").waitFor();
    await p.keyboard.press("Control+Tab");
    await p.locator(".note canvas").waitFor();
    await p.keyboard.press("Control+w");
    assert.equal(await tabs.count(), 15);
    await p.keyboard.press("Control+Shift+t");
    await p.locator(".note canvas").waitFor();
    for (let i = 0; i < 45; i++) await p.keyboard.press("Control+t");
    assert.equal(await tabs.count(), 61);
    const current = p.locator(".tabs .current");
    assert(
      await current.evaluate(
        (e) =>
          e.getBoundingClientRect().right <=
          e.parentNode.getBoundingClientRect().right + 1,
      ),
    );
    await p.reload();
    await p.locator(".tabs .current").waitFor();
    assert.equal(await tabs.count(), 61);
    await p.locator(".tabs .current").press("Home");
    await p.locator(".note .cm-content").waitFor();
    await p.locator(".tabs .current").press("End");
    assert.equal(
      await p.locator(".tabs .current").getAttribute("title"),
      "New tab",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS graph tab, 61 tabs, keyboard traversal, closing and reopening, dense overflow and restoration",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
