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
    const p = await b.newPage({ viewport: { width: 1050, height: 820 } });
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on("pageerror", (e) => {
      console.error(e);
      errors.push(e);
    });
    const btn = (n) =>
      p.getByRole("button", { name: n, exact: true }).first().click();
    const base = `filters:
  and:
    - file.inFolder("Notes")
    - file.hasTag("book")
formulas:
  sum: "(price * 2).toFixed(2)"
properties:
  note.price:
    displayName: Price
views:
  - type: table
    name: Books
    filters: 'status != "done"'
    order: [file.name, note.price, note.tags, note.read, formula.sum]
    sort:
      - property: note.price
        direction: DESC
    summaries:
      note.price: Sum
  - type: cards
    name: Cards
    groupBy:
      property: note.status
      direction: ASC
  - type: kanban
    name: Board
    groupBy:
      property: note.status
      direction: ASC
`;
    const canvas = JSON.stringify({
      nodes: [
        {
          id: "n1",
          x: 0,
          y: 0,
          width: 210,
          height: 150,
          type: "text",
          text: "First",
        },
        {
          id: "n2",
          x: 410,
          y: 40,
          width: 230,
          height: 140,
          type: "file",
          file: "Notes/A.md",
        },
      ],
      edges: [{ id: "e1", fromNode: "n1", toNode: "n2", label: "Label" }],
      custom: "keep",
    });
    const a =
      '---\r\n# Keep comment\r\nprice: 3 # keep\r\nread: false\r\nstatus: "open"\r\ntags:\r\n  - book\r\n  - other\r\n---\r\nBody\r\n';
    const source = {
      "Index.base": base,
      "Notes/A.md": a,
      "Notes/B.md": a.replace("price: 3", "price: 11"),
      "Notes/C.md": a.replace("open", "done"),
      "Notes/D.md": "---\ntags: [invalid\n---\n",
      "Board.canvas": canvas,
    };
    await p.goto(
      "file://" +
        (process.env.VIEWS_DIST || process.cwd() + "/dist") +
        "/index.html",
    );
    const seed = async (id) => {
      await p.evaluate(
        ({ source, id }) => {
          localStorage.setItem("slate:notes", JSON.stringify(source));
          localStorage.setItem("slate:id", JSON.stringify(id));
        },
        { source, id },
      );
      await p.reload();
    };
    const stored = async (k) =>
      p.evaluate((k) => JSON.parse(localStorage.getItem("slate:notes"))[k], k);
    await seed("Index.base");
    await p.locator("tbody tr").first().waitFor();
    assert.equal(await p.locator("tbody tr").count(), 2);
    assert.equal(
      await p.locator("tbody tr").first().locator("button").innerText(),
      "B",
    );
    assert.equal(
      await p.locator("tbody tr").first().locator("td").last().innerText(),
      "22.00",
    );
    assert.match(await p.locator("tfoot").innerText(), /Sum 14/);
    await p.getByRole("button", { name: "Price" }).click();
    assert.equal(
      await p.locator("tbody tr").first().locator("button").innerText(),
      "A",
    );
    const price = p.getByLabel("Price for Notes/A.md");
    await price.focus();
    await price.press("ArrowDown");
    assert.equal(
      await p.evaluate(() => document.activeElement.getAttribute("aria-label")),
      "Price for Notes/B.md",
    );
    await price.click({ button: "right" });
    await p.getByRole("menuitem", { name: "Copy file path" }).waitFor();
    await p.keyboard.press("Escape");
    await price.fill("5");
    await price.press("Enter");
    assert.equal(await stored("Notes/A.md"), a.replace("price: 3", "price: 5"));
    await price.fill("NaN");
    await price.press("Enter");
    assert.equal(await stored("Notes/A.md"), a.replace("price: 3", "price: 5"));
    await p.locator(".baseWarning button").click();
    await p.getByLabel("tags for Notes/A.md").fill("book, classic");
    await p.getByLabel("tags for Notes/A.md").press("Enter");
    assert.match(await stored("Notes/A.md"), /\["book","classic"\]/);
    await p.getByLabel("View", { exact: true }).selectOption("1");
    assert.equal(await p.locator(".baseCard").count(), 3);
    await p.getByLabel("View", { exact: true }).selectOption("2");
    assert.equal(await p.locator(".baseGrid.kanban section").count(), 2);
    if (process.env.VIEWS_DIST)
      await p.screenshot({ path: "/tmp/Views-Base.png" });
    await btn("Layout");
    await p.getByLabel("View name").fill("Copied");
    await btn("Duplicate current view");
    await p.keyboard.press("Escape");
    assert.match(await stored("Index.base"), /name: Copied/);
    await seed("Board.canvas");
    await p.locator(".cvCard").first().waitFor();
    if (process.env.VIEWS_DIST)
      await p.screenshot({ path: "/tmp/Views-Canvas.png" });
    await p.locator("[data-edge] text").dblclick();
    await p.getByLabel("Edge label").fill("Updated");
    await p.getByLabel("Edge label").press("Enter");
    const data = async () => JSON.parse(await stored("Board.canvas"));
    assert.equal((await data()).edges[0].label, "Updated");
    await btn("Undo");
    assert.equal((await data()).edges[0].label, "Label");
    await btn("Redo");
    assert.equal((await data()).edges[0].label, "Updated");
    const card = p.locator('[data-card="n1"]');
    await card.dblclick();
    assert(
      await card
        .locator("textarea")
        .evaluate((element) => element === document.activeElement),
    );
    await p.keyboard.press("Escape");
    await card.click({ position: { x: 6, y: 6 } });
    await btn("Color 2");
    assert.equal((await data()).nodes[0].color, "2");
    const drag = async (locator, dx, dy) => {
      const b = await locator.boundingBox(),
        x = b.x + b.width / 2,
        y = b.y + b.height / 2;
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x + dx, y + dy, { steps: 10 });
      await p.mouse.up();
    };
    await drag(p.locator("[data-resize=se]"), 50, 20);
    assert((await data()).nodes[0].width > 220);
    await drag(p.locator("[data-card=n1] [data-handle=right]"), 250, 0);
    assert.equal((await data()).edges.length, 2);
    await p
      .locator("[data-card=n2]")
      .click({ position: { x: 8, y: 8 }, modifiers: ["Shift"] });
    await card.click({ position: { x: 6, y: 6 }, modifiers: ["Shift"] });
    await btn("Group selection");
    const result = await data();
    assert.equal(result.nodes[0].type, "group");
    assert(result.nodes[0].width > 600);
    assert.equal(result.custom, "keep");
    await btn("Card");
    await p.locator("textarea").last().fill("Third");
    assert.equal((await data()).nodes.at(-1).text, "Third");
    assert.deepEqual(errors, []);
    console.log(
      "PASS Bases YAML preservation, typed edits, filters, formula, summaries, grouping, sort, Canvas labels, history, colors, resize, connect, multi-select, groups and unknown fields",
    );
  } finally {
    await b.close();
  }
})();
