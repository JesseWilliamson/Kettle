const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
(async () => {
  const { harbour } = await import("./harbour.mjs");
  const data = harbour(),
    files = Object.keys(data);
  const targets = new Set(
    files.map((k) => k.split("/").at(-1).replace(/\.md$/, "")),
  );
  assert.equal(files.length, 972);
  assert.equal(targets.size, files.length);
  for (const text of Object.values(data))
    for (const m of text.matchAll(/\[\[([^\]|#]+)/g))
      assert.ok(targets.has(m[1]), m[1]);
  for (const node of JSON.parse(data["Atlas desk.canvas"]).nodes)
    assert.ok(data[node.file]);
  const browser = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1550, height: 960 } });
    p.setDefaultTimeout(14000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const choose = async (name) => {
      await p.getByRole("button", { name: "Switch vault" }).first().click();
      await p.getByRole("menuitem", { name, exact: true }).click();
    };
    const sample = () => p.evaluate(() => localStorage.getItem("slate:notes"));
    const original = await sample();
    assert.ok(original);
    await choose("Open large sample vault");
    await p
      .locator(".note .inline-title")
      .getByText("Home", { exact: true })
      .waitFor();
    const graph = p.locator("canvas[data-graph-type=global]").first();
    await graph.waitFor();
    const count = Number(await graph.getAttribute("data-nodes"));
    console.log(
      "Graph nodes",
      count,
      "links",
      await graph.getAttribute("data-links"),
    );
    assert.ok(count >= 970);
    await graph.focus();
    await p.keyboard.press("0");
    await p.waitForTimeout(700);
    await p.screenshot({ path: "/tmp/harbour122.png" });
    const editor = p.locator(".note .cm-content").first();
    await editor.click();
    await p.keyboard.press("Control+End");
    await p.keyboard.insertText(" edited in sample");
    await choose("Return to Field notes");
    await p
      .locator(".note .inline-title")
      .getByText("Designing for attention", { exact: true })
      .waitFor();
    assert.equal(await sample(), original);
    await choose("Open large sample vault");
    await p
      .locator(".note .cm-content")
      .getByText("edited in sample", { exact: false })
      .first()
      .waitFor({ state: "attached" });
    assert.equal(await sample(), original);
    await p.locator('.tree .file[title="Field index.base"]').first().click();
    await p.waitForTimeout(800);
    await p.screenshot({ path: "/tmp/catalogue122.png" });
    assert.match(await p.locator(".note").innerText(), /432/);
    await p.locator('.tree .file[title="Atlas desk.canvas"]').first().click();
    await p.locator(".cv.board").waitFor();
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(350);
    await p.screenshot({ path: "/tmp/harbour-phone122.png" });
    assert.deepEqual(errors, []);
    console.log(
      "PASS sample graph, wiki links, canvas paths and isolated edits",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
