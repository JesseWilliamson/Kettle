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
    const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
    p.setDefaultTimeout(2500);
    const errors = [];
    p.on("pageerror", (e) => {
      console.error(e);
      errors.push(e);
    });
    const btn = (n) =>
      p.getByRole("button", { name: n, exact: true }).first().click();
    const key = (k) => p.keyboard.press(k);
    const text = () => p.locator("article h1").first().innerText();
    const create = async (n) => {
      await p.locator("[role=dialog] input").fill(n);
      await key("Enter");
      await p.waitForTimeout(140);
    };
    await p.goto("file://" + process.cwd() + "/dist/index.html");
    await p.waitForSelector(".cm-line");
    await btn("Graph settings");
    assert.equal(
      await p.getByRole("switch", { name: "Local graph" }).count(),
      0,
    );
    await p.getByRole("switch", { name: "Tags" }).click();
    await p.getByRole("switch", { name: "Tags" }).click();
    await p.locator(".panel button").last().click();
    await p.locator(".internal").first().click();
    await p.waitForTimeout(200);
    assert.equal(await text(), "Visual hierarchy");
    await btn("Navigate back");
    assert.equal(await text(), "Designing for attention");
    await btn("Reading view");
    await p.locator(".reading [data-note]").first().click();
    await p.waitForTimeout(200);
    assert.equal(await text(), "Visual hierarchy");
    await key("Control+e");
    await btn("New note");
    await create("Notes/Verification");
    await p.locator(".cm-content").click();
    await p.keyboard.insertText("Hello [[Home]]\n\n- [ ] Do it\n\n");
    await p.locator(".cm-content input").click();
    await p.reload();
    assert.equal(await text(), "Verification");
    assert(await p.locator(".cm-content input").isChecked());
    await key("Control+p");
    await create("Show backlinks");
    await p.waitForSelector(".right");
    await btn("Outgoing links");
    await p.locator(".right .file").first().click();
    assert.equal(await text(), "Home");
    await btn("Backlinks");
    assert((await p.locator(".right").innerText()).includes("Verification"));
    await btn("Toggle right sidebar");
    await btn("Search");
    await p.locator(".query input").fill("Hello");
    await p.locator(".tree .file").first().click();
    assert.equal(await text(), "Verification");
    await key("F2");
    await create("Notes/Checked.md");
    assert.equal(await text(), "Checked");
    await btn("More options");
    await p.getByRole("menuitem", { name: "Split right" }).click();
    await p.waitForSelector(".graphGroup .reading");
    await btn("Switch split mode");
    await p.locator(".graphGroup .cm-content").click();
    await p.keyboard.insertText("SYNCED");
    await p.waitForTimeout(100);
    assert(
      (await p.locator(".note .cm-content").innerText()).includes("SYNCED"),
    );
    await btn("Close split");
    await key("Control+p");
    await create("Save workspace");
    await create("Test layout");
    await key("Control+p");
    await create("Load workspace");
    await btn("Create new canvas");
    await create("Sketch");
    await btn("Card");
    await p.locator("textarea").fill("Card text");
    await p.reload();
    assert.equal(await p.locator("textarea").inputValue(), "Card text");
    await btn("Create new base");
    await create("Index");
    await p.locator(".base .row input").fill("Checked");
    assert.equal(await p.locator("tbody tr").count(), 1);
    await btn("Settings");
    await p.getByText("Light theme").click();
    await key("Escape");
    assert(await p.locator("body.light").count());
    await p.setViewportSize({ width: 920, height: 650 });
    await p.screenshot({ path: "/tmp/slate-small.png" });
    assert.deepEqual(errors, []);
    console.log(
      "PASS graph controls, navigation, live and rendered links, tasks, persistence, commands, backlinks, search, canvas, table, theme",
    );
  } finally {
    await b.close();
  }
})();
