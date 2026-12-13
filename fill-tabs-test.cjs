const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const { resolve } = require("node:path");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1450, height: 900 } });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(pathToFileURL(resolve("dist/index.html")).href);
    const current = (k) =>
      p.locator('.tabs .tab.current[data-key="' + k + '"]');
    const main = p.locator(".tabs .tab");
    const close = async () =>
      main.first().getByRole("button", { name: "Close tab" }).click();
    const filled = async () => {
      assert.equal(await p.locator(".studio-empty").count(), 0);
      assert(
        Math.abs(
          (await p.locator(".area").boundingBox()).width -
            (await p.locator(".note").boundingBox()).width,
        ) < 3,
      );
    };
    await p.locator('[data-dock-target=":graph"]').waitFor();
    await close();
    await current(":graph").waitFor();
    await p.locator(".note canvas").waitFor();
    await filled();
    await p.keyboard.press("Control+Shift+t");
    assert.equal(await main.count(), 2);
    const load = async (layout) => {
      await p.evaluate((layout) => {
        localStorage.clear();
        localStorage.setItem(
          "slate:notes",
          JSON.stringify({
            "A.md": "A",
            "B.md": "B",
            "C.md": "C",
            "D.md": "D",
          }),
        );
        localStorage.setItem("slate:id", JSON.stringify("A.md"));
        if (layout)
          localStorage.setItem("slate:dock:demo", JSON.stringify(layout));
      }, layout);
      await p.reload();
      await current("A.md").waitFor();
    };
    const group = { id: "right", tabs: ["B.md", "C.md"], active: "C.md" };
    const tree = {
      id: "root",
      axis: "x",
      ratio: 0.45,
      first: { id: "main" },
      second: group,
    };
    await load(tree);
    await main.first().click({ button: "middle" });
    await current("C.md").waitFor();
    await filled();
    assert.deepEqual(
      await main.evaluateAll((nodes) => nodes.map((n) => n.dataset.key)),
      group.tabs,
    );
    await load({
      ...tree,
      second: {
        id: "sub",
        axis: "y",
        ratio: 0.56,
        first: group,
        second: { id: "low", tabs: ["D.md"], active: "D.md" },
      },
    });
    await p.keyboard.press("Control+w");
    await current("C.md").waitFor();
    await p.locator('.dock-tab[data-key="D.md"]').waitFor();
    assert.equal(await p.locator(".dock-cell").count(), 2);
    await current("C.md").click({ button: "right" });
    await p.getByRole("menuitem", { name: "Close all unpinned tabs" }).click();
    await current("D.md").waitFor();
    await filled();
    await close();
    await p.locator(".studio-empty").waitFor();
    await load(null);
    await p.locator('.tree .file[title="B.md"]').click({ button: "right" });
    await p.getByRole("menuitem", { name: "Split right", exact: true }).click();
    await p.locator('[data-dock-target="B.md"]').waitFor();
    await close();
    await current("B.md").waitFor();
    await filled();
    assert.deepEqual(errors, []);
    console.log(
      "PASS close, reopen, middle-click, Ctrl+W, close all, nested splits, full-width graph and editor",
    );
  } finally {
    await b.close();
  }
})();
