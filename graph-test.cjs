// Run "node graph-test.cjs [path-to-built-index.html]" with a fresh local Chromium profile.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const app = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;
const files = {
  "Index.md": "[[A]] [[B]] [[C]] [[D]]",
  "D.md": "![[Photo.png]] [[ghost]]",
  "A.md": "#Tag",
  "B.md": "~~~\n[[notlink]]\n~~~",
  "C.md": "---\naliases: [see]\n---\n[[Index]]",
  "A/E.md": "[[see#Title]] [](<../B.md>)",
};
async function suite() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "no-preference",
    });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript((v) => {
      if (!localStorage.getItem("slate:notes")) {
        localStorage.setItem("slate:notes", JSON.stringify(v));
        localStorage.setItem("slate:id", JSON.stringify("Index.md"));
      }
    }, files);
    await p.goto(app);
    const graph = p.locator('canvas[aria-label="Knowledge graph"]');
    const btn = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const toggle = (name) =>
      p.getByRole("switch", { name, exact: true }).click();
    const count = async (nodes, links) => {
      await p
        .locator(
          'canvas[data-nodes="' +
            nodes +
            '"]' +
            (links === undefined ? "" : '[data-links="' + links + '"]'),
        )
        .waitFor();
    };
    const frame = () =>
      p.evaluate(
        () =>
          new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
          ),
      );
    await count(7, 8);
    await btn("Graph settings");
    await toggle("Existing files only");
    await count(6, 7);
    await toggle("Tags");
    await count(7, 8);
    await toggle("Tags");
    await toggle("Existing files only");
    await toggle("Attachments");
    await count(8, 9);
    await toggle("Attachments");
    assert.equal(await p.getByRole("slider", { name: "Depth" }).count(), 0);
    assert.equal(
      await p.getByRole("switch", { name: "Local graph" }).count(),
      0,
    );
    assert.equal(await graph.getAttribute("data-graph-type"), "global");
    const search = p.getByLabel("Search files", { exact: true });
    await search.fill("tag:#tag");
    await count(1, 0);
    await search.fill("path:A/ OR file:Index");
    await count(2, 0);
    await search.fill("");
    await count(7, 8);
    await btn("Groups");
    await btn("New group");
    await p.getByLabel("Group 1 search").fill("path:A/");
    await btn("Display");
    await toggle("Arrows");
    await btn("Close graph settings");
    await p.reload();
    await count(7, 8);
    await btn("Graph settings");
    await btn("Groups");
    assert.equal(await p.getByLabel("Group 1 search").inputValue(), "path:A/");
    await btn("Display");
    assert(await p.getByRole("switch", { name: "Arrows" }).isChecked());
    await btn("Animate");
    await p.locator('canvas[data-nodes="1"]').waitFor();
    await btn("Pause animation");
    await btn("Stop animation");
    await count(7);
    await btn("Graph settings");
    await btn("Restore default settings");
    await btn("Close graph settings");
    console.log(
      "PASS graph queries, aliases, hidden code samples, global filters, group persistence, arrows, animation, reset",
    );
    // A global graph has no automatic root colour. Use an explicit group as a
    // tracking marker for pointer tests and keep its hover colour identical.
    await p.mouse.move(1, 1);
    await p.evaluate(() => {
      document.body.style.setProperty("--graph-node-focused", "#fa32ae");
      window.dispatchEvent(new Event("slate:theme"));
    });
    await p.waitForTimeout(650);
    assert.equal(
      await graph.evaluate((el) => {
        const data = el
          .getContext("2d")
          .getImageData(0, 0, el.width, el.height).data;
        for (let i = 0; i < data.length; i += 4)
          if (
            data[i] === 250 &&
            data[i + 1] === 50 &&
            data[i + 2] === 174 &&
            data[i + 3] > 200
          )
            return true;
        return false;
      }),
      false,
      "No automatic accent on the global graph",
    );
    await p.evaluate(() =>
      localStorage.setItem(
        "slate:graph:demo",
        JSON.stringify({
          forceVersion: 3,
          groups: [{ query: "file:Index", color: "#fa32ae" }],
        }),
      ),
    );
    await p.reload();
    await count(7, 8);
    await p.evaluate(() => {
      document.body.style.setProperty("--graph-node-focused", "#fa32ae");
      window.dispatchEvent(new Event("slate:theme"));
    });
    async function center() {
      await frame();
      return graph.evaluate((el) => {
        const r = el.getBoundingClientRect(),
          w = el.width,
          h = el.height;
        const arr = el.getContext("2d").getImageData(0, 0, w, h).data;
        let x = 0,
          y = 0,
          t = 0;
        for (let n = 0; n < arr.length; n += 4)
          if (
            arr[n] === 250 &&
            arr[n + 1] === 50 &&
            arr[n + 2] === 174 &&
            arr[n + 3] === 255
          ) {
            x += (n / 4) % w;
            y += Math.floor(n / 4 / w);
            t++;
          }
        if (!t) throw Error("Focused node was not rendered in theme color");
        return [
          r.left + ((x / t) * r.width) / w,
          r.top + ((y / t) * r.height) / h,
        ];
      });
    }
    // The focused node fades in after the reset. Wait for its exact solid colour.
    await p.mouse.move(1, 1);
    await p.waitForFunction(
      () => {
        const canvas = document.querySelector(".graph canvas");
        const pixels = canvas
          .getContext("2d")
          .getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 0; i < pixels.length; i += 4)
          if (
            pixels[i] === 250 &&
            pixels[i + 1] === 50 &&
            pixels[i + 2] === 174 &&
            pixels[i + 3] === 255
          )
            return true;
        return false;
      },
      null,
      { polling: 100, timeout: 6500 },
    );
    const [x, y] = await center();
    await p.mouse.move(x, y);
    await p.mouse.down();
    await p.mouse.move(x + 100, y + 80, { steps: 10 });
    const [u, z] = await center();
    assert(
      Math.abs(u - x - 100) < 4 && Math.abs(z - y - 80) < 4,
      "node drag should track pointer",
    );
    await p.waitForTimeout(110);
    await p.mouse.up();
    await p.mouse.move(1, 1);
    await p.waitForTimeout(600);
    const [fx, fy] = await center();
    assert(Math.hypot(fx - u, fy - z) > 2, "node should settle after release");
    await p.mouse.click(fx, fy, { button: "right" });
    await p
      .getByRole("menuitem", { name: "Open in new tab", exact: true })
      .waitFor();
    await p.keyboard.press("Escape");
    await graph.focus();
    await p.keyboard.press("ArrowRight");
    const [kx] = await center();
    assert(kx < fx - 25, "right arrow should pan viewport");
    await p.keyboard.press("0");
    await frame();
    const bounds = await graph.boundingBox();
    // Pan towards the middle so the colour probe stays in view even when
    // the focused node settles on the right edge of the fitted graph.
    const [fittedX] = await center();
    const direction = fittedX > bounds.x + bounds.width / 2 ? -1 : 1;
    const panX = bounds.x + bounds.width / 2;
    await p.mouse.move(panX, bounds.y + 55);
    await p.mouse.down();
    await p.mouse.move(panX + direction * 43, bounds.y + 75, { steps: 5 });
    await p.mouse.up();
    const [start] = await center();
    await p.waitForTimeout(210);
    const [end] = await center();
    assert(
      (end - start) * direction > 1,
      "fast pan should coast after release",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS theme repaint, node drag, spring relaxation, context menu, keyboard pan, pointer inertia",
    );
    await graph.focus();
    await p.keyboard.press("Enter");
    const picker = p.getByRole("combobox", { name: "Find graph nodes" });
    await picker.waitFor();
    assert(
      await picker.evaluate((el) => el === document.activeElement),
      "search receives focus",
    );
    const options = p
      .getByRole("listbox", { name: "Graph results" })
      .getByRole("option");
    assert.equal(await options.count(), 7);
    await p.keyboard.press("ArrowDown");
    assert.equal(
      await picker.getAttribute("aria-activedescendant"),
      await options.nth(1).getAttribute("id"),
    );
    await p.getByLabel("Linked to current note").check();
    assert.equal(await options.count(), 4);
    await picker.fill("ghost");
    assert.equal(await options.count(), 0);
    await p.keyboard.press("Escape");
    await picker.waitFor({ state: "hidden" });
    await p.waitForFunction(
      () => document.activeElement === document.querySelector("canvas"),
    );
    await graph.focus();
    await p.keyboard.press("Enter");
    await picker.fill("A/E");
    assert.equal(await options.count(), 1);
    await p.keyboard.press("Enter");
    await p.locator('.tabs .current[title="A/E.md"]').waitFor();
    console.log(
      "PASS graph keyboard node browser, accessible focus, current neighbors and path search",
    );
    // Synthetic desktop bridge. This exercises attachment lookup and navigation
    // without reading any actual files or asking for folder permission.
    await p.addInitScript(() => {
      window.slate = {
        open: async () => ({
          name: "Images",
          key: "test-graph",
          token: "fixture",
          themes: [],
          snippets: [],
          folders: ["Media"],
          files: {
            "A.md": "![[Photo.png]]\n[[B]]\n![[Unknown.jpg]]",
            "B.md": "[link](Media/Photo.png)",
          },
          attachments: ["Media/Photo.png", "Orphan.mp3"],
          created: {},
          modified: {},
        }),
        attachment: async () => undefined,
      };
    });
    await p.reload();
    await btn("Settings");
    await btn("Files & links");
    await p.getByText("Open folder as vault", { exact: true }).first().click();
    await p.locator('.tabs .current[title="A.md"]').waitFor();
    await p.keyboard.press("Control+g");
    await count(2, 1);
    await btn("Graph settings");
    await toggle("Attachments");
    await count(5, 4);
    await toggle("Existing files only");
    await count(4, 3);
    await toggle("Orphans");
    await count(3, 3);
    await search.fill("file:Photo");
    await toggle("Orphans");
    await count(1, 0);
    await btn("Close graph settings");
    await frame();
    await graph.click();
    await p.locator('.tabs .current[title="Media/Photo.png"]').waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS image filename and path resolution, orphan and missing assets, asset activation",
    );
  } finally {
    await browser.close();
  }
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
