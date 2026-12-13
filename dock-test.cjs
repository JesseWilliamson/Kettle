// Synthetic notes, native Chromium pointer drags and keyboard resize.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;

async function suite() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1600, height: 960 } });
    const errors = [];
    p.setDefaultTimeout(4200);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    const notes = {
      "Main.md": "core text",
      "Side.md": "side text",
      "Lower.md": "lower text",
      "Other.md": "other text",
    };
    await p.evaluate((files) => {
      localStorage.clear();
      localStorage.setItem("slate:notes", JSON.stringify(files));
      localStorage.setItem("slate:id", JSON.stringify("Main.md"));
      localStorage.setItem(
        "slate:session:demo",
        JSON.stringify({ tabs: ["Main.md", "Side.md"] }),
      );
    }, notes);
    await p.reload();
    const file = (k) => p.locator('.tree .file[title="' + k + '"]');
    const mainTab = (k) => p.locator('.note .tabs .tab[title="' + k + '"]');
    const dockTab = (k) => p.locator('.dock-tab[data-key="' + k + '"]');
    const cell = (k) => p.locator(".dock-cell").filter({ has: dockTab(k) });
    const main = p.locator(".dock-cell[data-pane=main]>.note");
    const grip = p.locator(".dock-grip.dock-x");
    const waitPanes = (n) =>
      p.waitForFunction(
        (n) => document.querySelectorAll(".dock-cell").length === n,
        n,
      );
    await mainTab("Side.md").waitFor();
    const stableMain = await main.elementHandle();
    async function drag(locator, target, edge) {
      const src = await locator.boundingBox(),
        dest = await target.boundingBox();
      assert(src && dest, locator + " -> " + target);
      const x =
        dest.x + dest.width * ({ left: 0.07, right: 0.94 }[edge] ?? 0.5);
      const y =
        dest.y + dest.height * ({ top: 0.15, bottom: 0.9 }[edge] ?? 0.5);
      await p.mouse.move(src.x + src.width * 0.42, src.y + src.height * 0.48);
      await p.mouse.down();
      await p.mouse.move(x, y, { steps: 12 });
      await p.mouse.move(x + 1, y + 1);
      const preview = p.locator(".dock-preview[data-edge=" + edge + "]");
      await preview.waitFor();
      await p.mouse.up();
      await preview.waitFor({ state: "hidden" });
    }
    await drag(mainTab("Side.md"), main, "right");
    await waitPanes(2);
    await dockTab("Side.md").waitFor();
    assert.equal(await mainTab("Side.md").count(), 0);
    await mainTab("Main.md").waitFor();
    const side = cell("Side.md");
    assert((await side.boundingBox()).x > (await main.boundingBox()).x);
    await drag(file("Lower.md"), side, "bottom");
    await waitPanes(3);
    const lower = cell("Lower.md");
    assert((await lower.boundingBox()).y > (await side.boundingBox()).y);
    await drag(file("Other.md"), lower.locator(".dock-tabs"), "center");
    await lower.locator('.dock-tab.current[data-key="Other.md"]').waitFor();
    assert.equal(await lower.locator(".dock-tab").count(), 2);
    await dockTab("Lower.md").click();
    await lower.locator('.dock-tab.current[data-key="Lower.md"]').waitFor();
    await drag(dockTab("Other.md"), dockTab("Lower.md"), "center");
    assert.equal(
      await lower.locator(".dock-tab").first().getAttribute("data-key"),
      "Other.md",
    );
    await dockTab("Other.md").press("ArrowRight");
    await lower.locator('.dock-tab.current[data-key="Lower.md"]').waitFor();
    assert(
      await dockTab("Lower.md").evaluate((el) => el === document.activeElement),
    );
    assert(await stableMain.evaluate((el) => el.isConnected));
    console.log(
      "PASS tab move, explorer splits, nested bottom, merge and stable main",
    );
    const r = await grip.boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + 90);
    await p.mouse.down();
    await p.mouse.move(r.x + 64, r.y + 90, { steps: 6 });
    await p.mouse.up();
    assert((await grip.boundingBox()).x > r.x + 50);
    const before = Number(await grip.getAttribute("aria-valuenow"));
    await grip.press("ArrowLeft");
    assert.equal(Number(await grip.getAttribute("aria-valuenow")), before - 3);
    await p.reload();
    await waitPanes(3);
    assert.equal(Number(await grip.getAttribute("aria-valuenow")), before - 3);
    await lower.locator('.dock-tab.current[data-key="Lower.md"]').waitFor();
    console.log("PASS pointer + keyboard resize and restored layout");
    await drag(dockTab("Other.md"), main, "left");
    await waitPanes(4);
    const other = cell("Other.md");
    assert((await other.boundingBox()).x < (await main.boundingBox()).x);
    await drag(dockTab("Other.md"), side, "top");
    await waitPanes(4);
    await p.waitForFunction(() => {
      const pos = (k) =>
        document
          .querySelector('.dock-tab[data-key="' + k + '"]')
          .closest(".dock-cell")
          .getBoundingClientRect().top;
      return pos("Other.md") < pos("Side.md");
    });
    await drag(dockTab("Other.md"), main, "center");
    await waitPanes(3);
    await mainTab("Other.md").waitFor();
    await side.getByRole("button", { name: "Pane tab menu" }).click();
    await p.getByRole("menuitem", { name: "Return to main pane" }).click();
    await mainTab("Side.md").waitFor();
    await waitPanes(2);
    await dockTab("Lower.md").locator("button").click();
    await waitPanes(1);
    await p.reload();
    await main.waitFor();
    assert.equal(await p.locator(".dock-grip").count(), 0);
    assert.deepEqual(
      await p.evaluate(() => JSON.parse(localStorage.getItem("slate:notes"))),
      notes,
    );
    const splitGraph = p.locator(".graphGroup .tab").first();
    await drag(splitGraph, main, "right");
    await cell(":graph").locator("canvas").waitFor();
    await splitGraph.waitFor({ state: "hidden" });
    await drag(dockTab(":graph"), main, "center");
    const graphTab = mainTab("Graph view");
    await graphTab.waitFor();
    await main.locator("canvas").waitFor();
    await drag(graphTab, main, "bottom");
    await graphTab.waitFor({ state: "hidden" });
    await cell(":graph").locator("canvas").waitFor();
    const outline = p.locator('.right button[aria-label="Outline"]');
    if (!(await outline.isVisible()))
      await p
        .getByRole("button", { name: "Toggle right sidebar", exact: true })
        .first()
        .click();
    await outline.click();
    await drag(outline, cell(":graph"), "center");
    await cell(":graph")
      .locator('.dock-tab.current[data-key=":Outline"]')
      .waitFor();
    assert.equal(await outline.count(), 0);
    assert.equal(await p.locator(".right").isVisible(), true);
    await cell(":Outline")
      .getByRole("button", { name: "Pane tab menu" })
      .click();
    await p.getByRole("menuitem", { name: "Return to main pane" }).click();
    await outline.waitFor();
    await cell(":graph").locator("canvas").waitFor();
    await dockTab(":graph").locator("button").click();
    await waitPanes(1);
    console.log("PASS graph and Outline moves, merge and restoration");
    await p.reload();
    const originalGraph = p.locator('[data-dock-target=":graph"]');
    await originalGraph.waitFor();
    await drag(mainTab("Side.md"), originalGraph, "bottom");
    await waitPanes(3);
    assert(
      (await cell(":graph").boundingBox()).y < (await side.boundingBox()).y,
    );
    await cell(":graph").locator("canvas").waitFor();
    await originalGraph.waitFor({ state: "hidden" });
    await dockTab(":graph").locator("button").click();
    await dockTab("Side.md").locator("button").click();
    await waitPanes(1);
    await file("Lower.md").click({ button: "right" });
    await p.getByRole("menuitem", { name: "Split down", exact: true }).click();
    const originalSecond = p.locator('[data-dock-target="Lower.md"]');
    await originalSecond.waitFor();
    await drag(file("Other.md"), originalSecond, "right");
    await waitPanes(3);
    await originalSecond.waitFor({ state: "hidden" });
    assert((await lower.boundingBox()).x < (await other.boundingBox()).x);
    assert((await lower.boundingBox()).y > (await main.boundingBox()).y);
    await lower.locator(".cm-content").waitFor();
    await other.locator(".cm-content").waitFor();
    await other.locator(".cm-content").focus();
    await p.keyboard.press("Control+End");
    await p.keyboard.insertText(" edited");
    await p.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem("slate:notes"))["Other.md"] ===
        "other text edited",
    );
    await p.reload();
    await other.locator(".cm-content").getByText("other text edited").waitFor();
    console.log(
      "PASS drops on existing graph and split editor, nested editing and persistence",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS left/top re-drag, center return, close, collapse and intact notes",
    );
  } finally {
    await browser.close();
  }
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
