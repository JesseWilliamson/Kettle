const { chromium } = require("playwright-core"),
  fs = require("fs"),
  assert = require("node:assert/strict");
(async () => {
  const { serve, engine } = await import("./server.mjs");
  const dir = fs.mkdtempSync("/tmp/mob-"),
    r = engine(
      dir,
      require("crypto").randomBytes(32),
      undefined,
      Date.now,
      () => false,
    );
  const srv = serve(
    r,
    fs.readFileSync("dist/index.html", "utf8"),
    "test-only",
    14782,
  );
  srv.listen(14782, "127.0.0.1");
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
  p.setDefaultTimeout(4500);
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const row = (name) =>
    p.locator(".kc summary").filter({ hasText: name }).click();
  try {
    await p.addInitScript(() =>
      localStorage.setItem("kettle-chatgpt-plan-welcome", "seen"),
    );
    await p.goto("http://127.0.0.1:14782/");
    await click("AI chat");
    await click("Chat settings");
    await click("Bot computer");
    await p.getByLabel("Connection key").fill("test-only");
    await click("Connect");
    await p.getByLabel("Assignment").fill("Prepare my project digest");
    await row("Schedule");
    await click("6 hr");
    await row("Schedule");
    await row("Bot vault");
    await p
      .getByLabel("Working file")
      .fill(
        "- [ ] Review the mobile navigation\n- [ ] Check the release notes",
      );
    await row("Bot vault");
    await click("Save");
    await click("Run now");
    await row("Run history");
    await p
      .locator(".kc-report")
      .filter({ hasText: "Review the mobile navigation" })
      .waitFor();
    await p
      .locator(".kc")
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await p.waitForTimeout(400);
    await p.screenshot({ path: "/tmp/botmobile.png" });
    await row("Run history");
    await click("Pause");
    await row("Secrets");
    await p.getByLabel("Repository", { exact: true }).fill("owner/name");
    await p.getByLabel("GitHub token").fill("private-test-123");
    await click("Save");
    await p.getByText("GitHub linked").waitFor();
    assert.equal(await p.getByLabel("GitHub token").inputValue(), "");
    await click("Remove access and pause");
    await p.getByText("None", { exact: true }).first().waitFor();
    await row("Secrets");
    await row("Execution");
    assert(await p.getByRole("button", { name: "Modal microVM" }).isDisabled());
    await p
      .locator(".kc")
      .evaluate((el) => el.scrollIntoView({ block: "start" }));
    await p.waitForTimeout(400);
    await p.screenshot({ path: "/tmp/modal-mobile.png" });
    console.log("PASS");
  } catch (e) {
    await p.screenshot({ path: "/tmp/botfail.png" });
    throw e;
  } finally {
    await browser.close();
    srv.close();
    r.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
