const { chromium } = require("playwright-core"),
  fs = require("fs"),
  assert = require("node:assert/strict");
(async () => {
  const { serve, engine } = await import("./server.mjs");
  const dir = fs.mkdtempSync("/tmp/mob-"),
    r = engine(
      dir,
      require("crypto").randomBytes(32),
      async (job) => {
        assert.equal(job.dev, true);
        assert.equal(job.vm, true);
        assert.equal(job.note, "");
        const { develop } = await import("./develop.mjs");
        return develop(
          job,
          null,
          async () => JSON.stringify({ exit: 0, log: "1 test passed" }),
          async () => ({
            message: {
              content: JSON.stringify({
                edits: [{ path: "sum.js", find: "a - b", replace: "a + b" }],
              }),
            },
          }),
          async () => ({
            sha: "76dc012ebd".repeat(4),
            files: {
              "sum.js": "export function sum(a, b) {\n  return a - b\n}\n",
              "sum.test.js": "// synthetic",
            },
          }),
        );
      },
      Date.now,
      () => true,
    );
  const srv = serve(
    r,
    fs.readFileSync("dist/index.html", "utf8"),
    "test-only",
    14783,
  );
  srv.listen(14783, "127.0.0.1");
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
    await p.goto("http://127.0.0.1:14783/");
    await click("AI chat");
    await click("Chat settings");
    await click("Bot computer");
    await p.getByLabel("Connection key").fill("test-only");
    await click("Connect");
    await p.getByLabel("Assignment").fill("Fix addition in sum.js");
    await row("Execution");
    await click("Remote development");
    await p
      .getByLabel("Repository", { exact: true })
      .fill("example/calculator");
    await p.getByLabel("Branch or commit SHA").fill("main");
    await p.getByLabel("Repository files").fill("sum.js\nsum.test.js");
    await p.locator(".kc").getByLabel("Ollama model").fill("qwen");
    await row("Execution");
    await click("Save");
    await click("Run now");
    await row("Run history");
    await row("Review patch");
    const article = p.locator(".kc article").first();
    await article.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(350);
    await p.screenshot({ path: "/tmp/remote-review.png" });
    const [download] = await Promise.all([
      p.waitForEvent("download"),
      click("Download patch"),
    ]);
    assert.match(
      fs.readFileSync(await download.path(), "utf8"),
      /return a \+ b/,
    );
    assert(
      await article.evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.querySelector("pre").clientHeight > 100,
      ),
    );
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
