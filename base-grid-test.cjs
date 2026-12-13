const { chromium } = require("playwright-core");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
const { parse } = require("yaml");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1040, height: 830 } });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const note = "---\n# preserve\nstate: New\ncost: 2 # price\n---\nBody";
    const source = {
      "Grid.base":
        'filters: file.ext == "md"\nviews:\n  - type: table\n    name: Test\n    order: [file.name, state, cost]\n',
      "A.md": note,
      "B.md": note,
      "C.md": note,
    };
    await p.goto(
      pathToFileURL(path.join(process.env.VIEWS_DIST || "dist", "index.html"))
        .href,
    );
    await p.evaluate((source) => {
      localStorage.setItem("slate:id", JSON.stringify("Grid.base"));
      localStorage.setItem("slate:notes", JSON.stringify(source));
    }, source);
    await p.reload();
    await p.locator("tbody td").first().waitFor();
    const key = (k) => p.keyboard.press(k);
    const selected = () => p.locator("td[aria-selected=true]").count();
    const saved = () =>
      p.evaluate(() => JSON.parse(localStorage.getItem("slate:notes")));
    const paste = (text) =>
      p.evaluate((text) => {
        const data = new DataTransfer();
        data.setData("text/plain", text);
        document.activeElement.dispatchEvent(
          new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
      }, text);
    await p.getByLabel("state for A.md").click();
    await p.getByLabel("cost for B.md").click({ modifiers: ["Shift"] });
    assert.equal(await selected(), 4);
    assert.equal(
      await p.evaluate(() => {
        const data = new DataTransfer();
        document.activeElement.dispatchEvent(
          new ClipboardEvent("copy", {
            bubbles: true,
            cancelable: true,
            clipboardData: data,
          }),
        );
        return data.getData("text/plain");
      }),
      "New\t2\nNew\t2",
    );
    await paste("Done\t7\nActive\t9");
    assert.deepEqual(parse((await saved())["A.md"].split("---")[1]), {
      state: "Done",
      cost: 7,
    });
    assert.equal(
      (await saved())["B.md"],
      note.replace("New", '"Active"').replace("2", "9"),
    );
    await key("Control+z");
    assert.equal((await saved())["A.md"], note);
    await key("Control+Shift+z");
    assert.match((await saved())["A.md"], /Done/);
    await key("Backspace");
    assert.deepEqual(parse((await saved())["A.md"].split("---")[1]), {
      state: null,
      cost: null,
    });
    await key("Control+z");
    await paste("bad\t7\nbad\tbad");
    assert.match((await saved())["A.md"], /Done/);
    await key("Escape");
    assert.equal(await selected(), 0);
    await key("Control+a");
    assert.equal(await selected(), 9);
    await key("Control+Space");
    assert.equal(await selected(), 3);
    await key("Shift+Space");
    assert.equal(await selected(), 3);
    await key("Home");
    await key("Control+Shift+ArrowUp");
    assert.equal(await selected(), 3);
    await key("Tab");
    assert.equal(await selected(), 1);
    assert.deepEqual(errors, []);
    console.log(
      "PASS grid rectangular selection, copy/paste, validation, clear, undo/redo, navigation and row/column shortcuts",
    );
  } finally {
    await b.close();
  }
})();
