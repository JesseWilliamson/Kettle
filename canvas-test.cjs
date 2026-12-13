// Runs against the packaged HTML with a fresh, synthetic local vault.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const app = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;
const fixture = {
  nodes: [
    {
      type: "text",
      x: 0,
      y: 0,
      width: 200,
      height: 130,
      id: "a",
      text: "**One**",
      future: { retained: true },
    },
    {
      type: "file",
      x: 350,
      y: 45,
      width: 210,
      height: 170,
      id: "b",
      file: "Note.md",
      subpath: "#Second",
    },
    {
      type: "text",
      x: 0,
      y: 330,
      width: 210,
      height: 140,
      id: "c",
      text: "Three",
    },
  ],
  edges: [
    {
      id: "e",
      fromNode: "a",
      toNode: "b",
      label: "First link",
      fromSide: "right",
      toSide: "left",
      metadata: 42,
    },
  ],
  version: 7,
};
const files = {
  "Map.canvas": JSON.stringify(fixture),
  "List.base":
    "views:\n  - type: table\n    name: Default\n  - type: list\n    name: Alternate\n",
  "Note.md": "# First\n\nA paragraph\n\n# Second\n\nAnother paragraph ^end",
};
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const errors = [];
    const p = await browser.newPage({
      viewport: { width: 1050, height: 850 },
      hasTouch: true,
      acceptDownloads: true,
    });
    p.setDefaultTimeout(4000);
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript((v) => {
      if (localStorage.getItem("slate:notes")) return;
      localStorage.setItem("slate:notes", JSON.stringify(v));
      localStorage.setItem("slate:id", JSON.stringify("Map.canvas"));
    }, files);
    await p.goto(app);
    const board = p.locator(".cv.board"),
      card = (id) => board.locator('[data-card="' + id + '"]');
    const btn = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const stored = (key) =>
      p.evaluate(
        (key) => JSON.parse(localStorage.getItem("slate:notes"))[key],
        key,
      );
    const data = async () => {
      await p.waitForTimeout(290);
      return JSON.parse(await stored("Map.canvas"));
    };
    const key = (k) => p.keyboard.press(k);
    const right = async (id) =>
      card(id).click({ button: "right", position: { x: 19, y: 25 } });
    const drag = async (locator, dx, dy, modifier) => {
      const b = await locator.boundingBox(),
        x = b.x + b.width / 2,
        y = b.y + b.height / 2;
      await p.mouse.move(x, y);
      await p.mouse.down();
      if (modifier) await p.keyboard.down(modifier);
      await p.mouse.move(x + dx, y + dy, { steps: 10 });
      await p.mouse.up();
      if (modifier) await p.keyboard.up(modifier);
    };
    await board.waitFor();
    assert(!(await card("b").innerText()).includes("A paragraph"));
    assert((await card("b").innerText()).includes("Another paragraph"));
    await right("b");
    await btn("Narrow to heading or block");
    await btn("#First");
    assert.equal((await data()).nodes[1].subpath, "#First");
    await card("b").dblclick();
    await p.getByLabel("Note content").fill("# First\n\nEdited");
    await key("Escape");
    await p.waitForTimeout(290);
    assert.equal(await stored("Note.md"), "# First\n\nEdited");
    await card("a").dblclick();
    const field = card("a").locator("textarea");
    await field.selectText();
    await key("Control+i");
    await key("Escape");
    assert.equal((await data()).nodes[0].text, "***One***");
    await btn("Undo");
    await board.locator("[data-edge=e] text").click();
    const end = await board.locator('[data-end="to"]').boundingBox(),
      dest = await card("c").boundingBox();
    await p.mouse.move(end.x + end.width / 2, end.y + end.height / 2);
    await p.mouse.down();
    await p.mouse.move(dest.x + 30, dest.y + 30, { steps: 10 });
    await p.mouse.up();
    assert.equal((await data()).edges[0].toNode, "c");
    await btn("Undo");
    await board.getByLabel("Add note").selectOption("List.base");
    await board.locator(".cvBase").waitFor();
    await btn("Selection actions");
    await btn("Pin view");
    await btn("Alternate");
    assert.equal((await data()).nodes.at(-1).subpath, "#Alternate");
    await btn("Undo");
    await btn("Undo");
    await right("a");
    await btn("Convert to file…");
    await p.getByLabel("New note path").fill("Converted");
    await btn("Save");
    assert.equal((await data()).nodes[0].file, "Converted.md");
    assert.equal(await stored("Converted.md"), "**One**");
    await btn("Undo");
    await card("a").click();
    await card("b").click({ modifiers: ["Shift"] });
    await btn("Align");
    await btn("Align top");
    assert.equal((await data()).nodes[1].y, 0);
    await btn("Undo");
    assert.equal((await data()).nodes[1].y, 45);
    await btn("Redo");
    assert.equal((await data()).nodes[1].y, 0);
    await card("a").click();
    await card("b").click({ modifiers: ["Shift"] });
    const copiedFormat = await board.evaluate((el) => {
      const transfer = new DataTransfer();
      el.dispatchEvent(
        new ClipboardEvent("copy", {
          clipboardData: transfer,
          bubbles: true,
          cancelable: true,
        }),
      );
      const fromReference = new DataTransfer();
      const encoded = transfer.getData("obsidian/canvas");
      fromReference.setData("obsidian/canvas", encoded);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: fromReference,
          bubbles: true,
          cancelable: true,
        }),
      );
      return JSON.parse(encoded);
    });
    assert.deepEqual(copiedFormat.center, { x: 280, y: 85 });
    assert.equal(copiedFormat.edges[0].metadata, 42);
    const pasted = await data();
    assert.equal(pasted.nodes.length, 5);
    assert.deepEqual(pasted.nodes[3].future, { retained: true });
    assert.deepEqual(pasted.edges[0], fixture.edges[0]);
    assert.equal(pasted.nodes[4].subpath, "#First");
    assert.equal(pasted.edges[1].metadata, 42);
    assert.equal(pasted.edges.length, 2);
    assert(pasted.nodes.slice(3).some((n) => n.id === pasted.edges[1].toNode));
    await btn("Undo");
    await card("a").click();
    await card("b").click({ modifiers: ["Shift"] });
    await btn("Group selection");
    await p.getByLabel("Group name").fill("Box");
    await key("Enter");
    await btn("Duplicate");
    const copied = await data();
    assert.equal(copied.nodes.length, 7);
    assert.equal(copied.edges.length, 2);
    assert.equal(copied.edges[1].metadata, 42);
    assert.notEqual(copied.edges[1].fromNode, "a");
    await btn("Undo");
    const restored = await data();
    assert.equal(restored.nodes.length, 4);
    assert.equal(restored.version, 7);
    assert(restored.nodes.find((n) => n.id === "a").future.retained);
    const group = restored.nodes[0];
    assert.equal(group.type, "group");
    assert.equal(group.x, -20);
    assert.equal(group.y, -20);
    await card(group.id).locator(".cvLabel").click();
    await btn("Align");
    await btn("Align bottom");
    const aligned = await data();
    assert.equal(aligned.nodes[1].y, 40);
    assert.deepEqual(aligned.nodes[0], group);
    await btn("Undo");
    const afterAlignment = await data();
    assert.deepEqual(afterAlignment, restored);
    await drag(card(group.id).locator(".cvLabel"), 40, 36, "Control");
    const clone = await data();
    assert.equal(clone.nodes.length, 7);
    assert.equal(clone.edges.length, 2);
    assert.deepEqual(clone.nodes.slice(0, 4), restored.nodes);
    assert.equal(clone.edges[1].metadata, 42);
    await btn("Undo");
    assert.deepEqual(await data(), restored);
    const border = await board.boundingBox(),
      bottom = await card("c").boundingBox();
    const x = bottom.x + bottom.width + 30,
      y = bottom.y + 12;
    assert(x + 155 < border.x + border.width);
    const draw = async (modifier) => {
      await p.mouse.move(x, y);
      await p.keyboard.down(modifier);
      await p.mouse.down();
      await p.mouse.move(x + 155, y + 89, { steps: 8 });
      await p.mouse.up();
      await p.keyboard.up(modifier);
    };
    await draw("Control");
    await board
      .getByRole("dialog", { name: "Create in selection" })
      .getByRole("button", { name: "Add card", exact: true })
      .click();
    const added = (await data()).nodes.at(-1);
    assert.equal(added.type, "text");
    const dimensions = await card(added.id).boundingBox();
    assert.ok(
      Math.abs(dimensions.width - 155) < 2 &&
        Math.abs(dimensions.height - 89) < 2,
    );
    await key("Escape");
    await key("Control+z");
    assert.deepEqual(await data(), restored);
    console.log(
      "PASS reference clipboard format, preserved extensions, group alignment, Ctrl-drag clone and sized marquee creation",
    );
    await board.locator("[data-edge=e] text").click({ button: "right" });
    await btn("Bidirectional");
    assert.equal((await data()).edges[0].fromEnd, "arrow");
    await btn("Undo");
    await btn("Canvas options");
    await p.getByLabel("Snap to grid").check();
    await p.getByLabel("Snap to objects").uncheck();
    await btn("Close canvas menu");
    await drag(card("c"), 44, 22);
    const moved = (await data()).nodes.find((n) => n.id === "c");
    assert.equal(Math.abs(moved.x % 24) + Math.abs(moved.y % 24), 0);
    await drag(card("c").locator("[data-resize=se]"), 55, 20, "Shift");
    const resized = (await data()).nodes.find((n) => n.id === "c");
    assert(Math.abs(resized.width / resized.height - 1.5) < 0.02);
    await btn("Canvas options");
    await btn("Export as PNG");
    await p.getByLabel("Hide text").check();
    const pending = p.waitForEvent("download");
    await btn("Full canvas");
    const download = await pending;
    const png = require("node:fs").readFileSync(await download.path());
    assert.equal(png.toString("ascii", 1, 4), "PNG");
    await btn("Close canvas menu");
    await btn("Lock");
    await board.focus();
    await key("Control+a");
    await key("Delete");
    assert.equal((await data()).nodes.length, 4);
    await btn("Unlock");
    console.log(
      "PASS Canvas note edits, subpaths, conversion, pinned Bases, formatting, endpoint reconnection, clipboard, align, undo, redo, grouped duplication, JSON extensions, direction, snapping, proportional resize, private PNG and lock",
    );
    await p.setViewportSize({ width: 393, height: 852 });
    await p.reload();
    await board.waitFor();
    await btn("Zoom to fit");
    const box = await board.boundingBox();
    const world = () =>
      board
        .locator(".cvWorld")
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
    const z = await world();
    const input = await p.context().newCDPSession(p);
    const touch = async (type, points) =>
      input.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: points.map(([x, y], i) => ({
          x: x + box.x,
          y: y + box.y,
          id: i + 1,
        })),
      });
    const cy = box.height * 0.6;
    const tx = () =>
      board
        .locator(".cvWorld")
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).e);
    const originalX = await tx();
    await touch("touchStart", [[85, 125]]);
    await touch("touchMove", [[135, 140]]);
    await touch("touchEnd", []);
    await p.waitForTimeout(100);
    assert((await tx()) > originalX + 35);
    await btn("Zoom to fit");
    await touch("touchStart", [
      [80, cy],
      [210, cy],
    ]);
    await touch("touchMove", [
      [45, cy],
      [245, cy],
    ]);
    await touch("touchEnd", []);
    await p.waitForTimeout(150);
    assert((await world()) > z * 1.25);
    await btn("Canvas options");
    await p.locator(".cvOptions").waitFor();
    const menu = await p.locator(".cvOptions").boundingBox();
    assert(menu.x >= box.x - 1 && menu.x + menu.width <= box.x + box.width + 1);
    await btn("Close canvas menu");
    assert.deepEqual(errors, []);
    console.log("PASS Canvas touch pinch and compact tools");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
