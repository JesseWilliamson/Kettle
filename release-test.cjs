// Run after npm run build. Only a temporary Chromium profile and synthetic notes are used.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const url = pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href;
const filter = process.env.SLATE_CHECK || "";
async function suite() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  const tests = [];
  function test(name, files, exercise) {
    if (name.includes(filter)) tests.push([name, files, exercise]);
  }
  const fixture = {
    "Field/Notes.md": "A colour study\n\n[[Paper]]\n\n#design",
    "Paper.md": "Café Stripe\n\nUpperCase",
    "Drafts/Sketch.md": "cafe stripe\n\nuppercase",
  };
  test(
    "search, case, accents, bookmarks",
    fixture,
    async ({ p, btn, file }) => {
      await btn("Search");
      const box = p.locator(".query input").first();
      await box.fill("cafe");
      await file("Paper.md").waitFor();
      await file("Drafts/Sketch.md").waitFor();
      await file("Field/Notes.md").waitFor({ state: "hidden" });
      await box.fill("UpperCase");
      await file("Drafts/Sketch.md").waitFor();
      await btn("Match case");
      await file("Drafts/Sketch.md").waitFor({ state: "hidden" });
      await file("Paper.md").waitFor();
      await btn("Bookmark search");
      await box.fill("colour");
      await btn("Bookmarks");
      await p
        .locator(".left")
        .getByText(/UpperCase/)
        .first()
        .click();
      await box.waitFor();
      assert.equal(await box.inputValue(), "UpperCase");
      await file("Paper.md").waitFor();
    },
  );
  test(
    "active explorer row and pinned tab",
    fixture,
    async ({ p, file, menu }) => {
      await p
        .locator('.left .tree .selected[title="Field/Notes.md"]')
        .waitFor();
      const initial = p.locator('.note .tabs .tab[title="Field/Notes.md"]');
      await initial.click({ button: "right" });
      await menu("Pin");
      await p.locator(".tabs .tab[data-pinned=true]").waitFor();
      await file("Paper.md").click();
      await p.locator('.tabs .current[title="Paper.md"]').waitFor();
      assert.equal(await p.locator(".tabs .tab").count(), 2);
      await initial.click({ button: "right" });
      await menu("Unpin");
      await p
        .locator(".tabs .tab[data-pinned=true]")
        .waitFor({ state: "hidden" });
    },
  );
  test(
    "move by drag then rename and reload",
    fixture,
    async ({ p, file, stored }) => {
      const folder = p.locator('.file.folder[title="Drafts"]');
      await file("Paper.md").dragTo(folder);
      await stored("Drafts/Paper.md", fixture["Paper.md"]);
      await stored("Paper.md", undefined);
      if (!(await file("Drafts/Paper.md").isVisible())) await folder.click();
      await file("Drafts/Paper.md").click();
      await p.keyboard.press("F2");
      const input = p.locator("[role=dialog] input").first();
      await input.fill("Drafts/Letter.md");
      await input.press("Enter");
      await stored("Drafts/Letter.md", fixture["Paper.md"]);
      await stored("Drafts/Paper.md", undefined);
      await p.reload();
      await file("Drafts/Letter.md").waitFor();
      await stored("Drafts/Letter.md", fixture["Paper.md"]);
      const referring = await p.evaluate(
        () => JSON.parse(localStorage.getItem("slate:notes"))["Field/Notes.md"],
      );
      assert.match(referring, /\[\[(?:Drafts\/)?Letter(?:\.md)?\]\]/);
    },
  );
  test(
    "heading in different document",
    {
      "From.md": "Lead\n[[To#Destination]]\n\n## Destination",
      "To.md":
        "Heading test\n\n" +
        "Other content\n\n".repeat(65) +
        "## Destination\n\nHere",
    },
    async ({ p }) => {
      await p.locator(".note [data-note]").first().click();
      await p.locator('.tabs .current[title="To.md"]').waitFor();
      await p.waitForFunction(() => {
        const area = document.querySelector(".note .scroll");
        const heading = [...document.querySelectorAll(".note .cm-line")].find(
          (n) => n.textContent.endsWith("Destination"),
        );
        if (!heading || !area) return false;
        const target = heading.getBoundingClientRect(),
          pane = area.getBoundingClientRect();
        return target.top >= pane.top - 1 && target.bottom <= pane.bottom + 1;
      });
    },
  );
  test(
    "opening and editing CRLF",
    {
      "Line endings.md": "First\r\nSecond\r\n",
    },
    async ({ p, stored }) => {
      await p.locator(".cm-content").first().focus();
      await p.keyboard.press("Control+Home");
      await p.keyboard.insertText("Edited ");
      await stored("Line endings.md", "Edited First\r\nSecond\r\n");
    },
  );
  test(
    "literal code in reading view",
    {
      "Source.md": "`[[One]]`\n\n~~~\n[[One]]\n~~~\n\n[[One]]",
      "One.md": "body",
    },
    async ({ p, btn }) => {
      await btn("Reading view");
      await p.locator(".reading").first().waitFor();
      assert.equal(await p.locator(".reading code a").count(), 0);
      assert.equal(await p.locator(".reading [data-note]").count(), 1);
    },
  );
  test("graph wheel zoom", fixture, async ({ p }) => {
    const graph = p.locator("canvas").first();
    await graph.waitFor();
    assert(
      (await graph.getAttribute("aria-label")) ||
        (await graph.getAttribute("aria-labelledby")),
    );
    const before = await graph.screenshot();
    await graph.hover();
    await p.mouse.wheel(0, -420);
    await p.evaluate(
      () =>
        new Promise((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        ),
    );
    assert.notEqual(Buffer.compare(await graph.screenshot(), before), 0);
  });
  test("keyboard navigation in the file tree", fixture, async ({ p, file }) => {
    const tree = p.getByRole("tree", { name: "Files" });
    const start = file("Field/Notes.md");
    await tree.waitFor();
    assert.equal(await start.getAttribute("aria-selected"), "true");
    await start.focus();
    await p.keyboard.press("ArrowUp");
    const field = tree.locator('[role=treeitem][title="Field"]');
    await p.waitForFunction(
      () => document.activeElement?.getAttribute("title") === "Field",
    );
    await p.keyboard.press("ArrowLeft");
    await start.waitFor({ state: "hidden" });
    assert.equal(await field.getAttribute("aria-expanded"), "false");
    await p.keyboard.press("ArrowRight");
    await start.waitFor();
    await p.keyboard.press("End");
    await p.waitForFunction(
      () => document.activeElement?.getAttribute("title") === "Paper.md",
    );
    await p.keyboard.press("Enter");
    await p.locator('.tabs .current[title="Paper.md"]').waitFor();
  });
  test("graph filters and pointer hit target", fixture, async ({ p, btn }) => {
    const graph = p.locator('canvas[aria-label="Knowledge graph"]').first();
    await p.locator('canvas[data-nodes="3"][data-links="1"]').waitFor();
    await btn("Graph settings");
    await p.getByRole("switch", { name: "Orphans" }).click();
    await p.locator('canvas[data-nodes="2"][data-links="1"]').waitFor();
    await btn("Close graph settings");
    // Sample the painted centre of an ordinary node. No simulation internals or fixed positions.
    // Both global nodes are neutral. Find each painted disk separately.
    const candidates = await p.waitForFunction(() => {
      const canvas = document.querySelector(
        'canvas[aria-label="Knowledge graph"]',
      );
      const { width: w, height: h } = canvas;
      const pixels = canvas.getContext("2d").getImageData(0, 0, w, h).data;
      const r = canvas.getBoundingClientRect();
      const points = [];
      function take(i) {
        if (
          pixels[i + 3] !== 255 ||
          pixels[i] !== 179 ||
          pixels[i + 1] !== 179 ||
          pixels[i + 2] !== 179
        )
          return false;
        pixels[i + 3] = 0;
        return true;
      }
      for (let i = 0; i < pixels.length; i += 4) {
        if (!take(i)) continue;
        const queue = [i];
        let x = 0,
          y = 0;
        for (let k = 0; k < queue.length; k++) {
          const j = queue[k];
          x += (j / 4) % w;
          y += Math.floor(j / 4 / w);
          for (const next of [j - 4, j + 4, j - 4 * w, j + 4 * w])
            if (take(next)) queue.push(next);
        }
        if (queue.length >= 4)
          points.push({
            x: r.x + (r.width * (x / queue.length + 0.5)) / w,
            y: r.y + (r.height * (y / queue.length + 0.5)) / h,
            area: queue.length,
          });
      }
      return points.length >= 2
        ? points.sort((a, b) => b.area - a.area).slice(0, 2)
        : null;
    });
    let x, y;
    for (const point of await candidates.jsonValue()) {
      ({ x, y } = point);
      await p.mouse.move(x, y);
      if (/Paper/.test(await graph.getAttribute("title"))) break;
      await p.mouse.move(0, 0);
    }
    await p.waitForFunction(
      () => document.querySelector("canvas")?.style.cursor === "pointer",
    );
    assert.match(await graph.getAttribute("title"), /Paper/);
    await p.mouse.click(x, y);
    await p.locator('.tabs .current[title="Paper.md"]').waitFor();
  });
  test(
    "theme import, persistence and emergency reset",
    fixture,
    async ({ p, btn }) => {
      await btn("Settings");
      const chooser = p.waitForEvent("filechooser");
      await btn("Import theme");
      await (
        await chooser
      ).setFiles({
        name: "QA Styles.css",
        mimeType: "text/css",
        buffer: Buffer.from("body { --qa-test: verified }"),
      });
      await p.waitForFunction(
        () =>
          getComputedStyle(document.body)
            .getPropertyValue("--qa-test")
            .trim() === "verified",
      );
      await p.reload();
      await p.waitForFunction(
        () =>
          getComputedStyle(document.body)
            .getPropertyValue("--qa-test")
            .trim() === "verified",
      );
      await p.keyboard.press("Control+Shift+Digit0");
      await p.waitForFunction(
        () =>
          document.body.dataset.theme === "Default" &&
          !getComputedStyle(document.body).getPropertyValue("--qa-test").trim(),
      );
    },
  );
  test(
    "duplicate note names, protected code and canvas rename",
    {
      "Work/Start.md":
        "Jump\n\n[[Target]] [[Target#Topic|Label]] [Title](Target.md)\n\n`[[Target]]`",
      "Target.md": "Root copy",
      "Work/Target.md": "## Topic\n\nLocal copy",
      "Diagram.canvas": JSON.stringify({
        nodes: [
          {
            type: "file",
            id: "ref",
            x: 0,
            y: 0,
            width: 200,
            height: 120,
            file: "Work/Target.md",
          },
        ],
        edges: [],
      }),
    },
    async ({ p, stored }) => {
      await p.locator(".note [data-note]").first().click();
      await p.locator('.tabs .current[title="Work/Target.md"]').waitFor();
      await p.keyboard.press("F2");
      const input = p.locator("[role=dialog] input").first();
      await input.fill("Work/Renamed.md");
      await input.press("Enter");
      await stored("Work/Renamed.md", "## Topic\n\nLocal copy");
      await stored("Target.md", "Root copy");
      await stored(
        "Work/Start.md",
        "Jump\n\n[[Renamed]] [[Renamed#Topic|Label]] [Title](Renamed.md)\n\n`[[Target]]`",
      );
      const canvas = await p.evaluate(() =>
        JSON.parse(
          JSON.parse(localStorage.getItem("slate:notes"))["Diagram.canvas"],
        ),
      );
      assert.equal(canvas.nodes[0].file, "Work/Renamed.md");
    },
  );
  test(
    "two browser vaults, conflict recovery and isolation",
    fixture,
    async ({ p, btn, menu }) => {
      // A synthetic secure origin enables real private filesystem handles without accessing the host.
      await p.route("http://localhost/slate-qa", (route) =>
        route.fulfill({
          contentType: "text/html",
          path: require("node:url").fileURLToPath(url),
        }),
      );
      await p.goto("http://localhost/slate-qa");
      await p.evaluate(async () => {
        const fs = await navigator.storage.getDirectory();
        const a = await fs.getDirectoryHandle("Vault A", { create: true }),
          b = await fs.getDirectoryHandle("Vault B", { create: true });
        const write = async (d, t) => {
          const f = await d.getFileHandle("Same.md", { create: true });
          const w = await f.createWritable();
          await w.write(t);
          await w.close();
        };
        const read = async (d) =>
          await (await (await d.getFileHandle("Same.md")).getFile()).text();
        await write(a, "First vault");
        await write(b, "Second vault");
        window.showDirectoryPicker = async () => (window.first ? a : b);
        window.first = true;
        window.fixture = { a, b, read, write };
      });
      const open = async () => {
        await btn("Switch vault");
        await menu("Open folder as vault");
      };
      const editor = p.locator(".note .cm-content").first();
      await open();
      await p
        .locator(".note .cm-content")
        .getByText("First vault", { exact: true })
        .waitFor();
      await editor.focus();
      await p.keyboard.press("Control+End");
      await p.keyboard.insertText(" edited");
      await p.waitForFunction(
        async () =>
          (await window.fixture.read(window.fixture.a)) ===
          "First vault edited",
      );
      await p.evaluate(() => {
        window.first = false;
      });
      await open();
      await p
        .locator(".note .cm-content")
        .getByText("Second vault", { exact: true })
        .waitFor();
      await editor.focus();
      await p.keyboard.press("Control+z");
      await p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          ),
      );
      assert.equal(await editor.innerText(), "Second vault");
      await p.evaluate(async () => {
        await window.fixture.write(window.fixture.b, "Changed elsewhere");
      });
      await p.keyboard.press("Control+End");
      await p.keyboard.insertText(" unsaved");
      await p.locator(".conflict").waitFor();
      assert.equal(
        await p.evaluate(() => window.fixture.read(window.fixture.b)),
        "Changed elsewhere",
      );
      assert.equal(
        await p.evaluate(() => window.fixture.read(window.fixture.a)),
        "First vault edited",
      );
      assert((await editor.innerText()).includes("unsaved"));
      p.once("dialog", (d) => d.accept());
      await p
        .locator(".conflict")
        .getByRole("button", { name: "Reload from disk" })
        .click();
      await p
        .locator(".note .cm-content")
        .getByText("Changed elsewhere", { exact: true })
        .waitFor();
      await p.locator(".conflict").waitFor({ state: "hidden" });
      await btn("Settings");
      await btn("File recovery");
      await btn("View snapshots");
      await p
        .locator(".version-text pre")
        .filter({ hasText: "Second vault unsaved" })
        .first()
        .waitFor();
      await btn("Restore as a copy");
      await p.waitForFunction(async () => {
        try {
          const file = await window.fixture.b.getFileHandle(
            "Same recovered 1.md",
          );
          return (
            (await (await file.getFile()).text()) === "Second vault unsaved"
          );
        } catch {
          return false;
        }
      });
      assert.equal(
        await p.evaluate(() => window.fixture.read(window.fixture.b)),
        "Changed elsewhere",
      );
    },
  );
  test(
    "malformed session metadata leaves notes accessible",
    { "Start.md": "Intact" },
    async ({ p, stored }) => {
      await p.evaluate(() =>
        localStorage.setItem(
          "slate:session:demo",
          JSON.stringify({ tabs: 32, pinned: 1, stars: {} }),
        ),
      );
      await p.reload();
      await p
        .locator(".note .cm-content")
        .getByText("Intact", { exact: true })
        .waitFor();
      await stored("Start.md", "Intact");
    },
  );
  test(
    "concurrent demo windows preserve the other writer",
    { "A.md": "Alpha", "B.md": "Bravo" },
    async ({ p, stored }) => {
      const second = await p.context().newPage();
      second.setDefaultTimeout(4000);
      try {
        await second.goto(url);
        await second.locator('.tree .file[title="B.md"]').first().click();
        await second
          .locator(".note .cm-content")
          .getByText("Bravo", { exact: true })
          .waitFor();
        const append = async (page, text) => {
          await page.locator(".note .cm-content").first().focus();
          await page.keyboard.press("Control+End");
          await page.keyboard.insertText(text);
        };
        await append(p, " first");
        await stored("A.md", "Alpha first");
        await second.waitForFunction(
          () =>
            JSON.parse(localStorage.getItem("slate:notes"))["A.md"] ===
            "Alpha first",
        );
        await append(second, " second");
        await second.locator(".conflict").waitFor();
        assert.match(
          await second.locator(".note .cm-content").first().innerText(),
          /Bravo second/,
        );
        await stored("A.md", "Alpha first");
        await stored("B.md", "Bravo");
      } finally {
        await second.close();
      }
    },
  );
  test(
    "extract selection, navigate a footnote and create unique notes",
    {
      "Source.md":
        "Keep this passage\n\nA reference[^one].\n\n" +
        "Text\n\n".repeat(50) +
        "[^one]: Footnote at the bottom",
    },
    async ({ p, stored }) => {
      async function command(name) {
        // Radix keeps the previous dialog mounted through its exit animation.
        // Never type into that stale form while the palette is opening.
        await p.locator("[role=dialog]").waitFor({ state: "hidden" });
        await p.keyboard.press("Control+p");
        const palette = p.getByRole("dialog", {
          name: "Commands",
          exact: true,
        });
        const input = palette.locator("input").first();
        await input.fill(name);
        await palette
          .locator(".results .active")
          .filter({ hasText: name })
          .waitFor();
        await input.press("Enter");
      }
      const editor = p.locator(".note .cm-content").first();
      await editor.focus();
      await p.keyboard.press("Control+Home");
      await p.keyboard.press("Shift+End");
      await command("Extract selection to new note");
      await p
        .getByRole("heading", { name: "Extract selection", exact: true })
        .waitFor();
      const name = p.locator("[role=dialog] input").first();
      await name.fill("Extracted");
      await name.press("Enter");
      await stored("Extracted.md", "Keep this passage");
      await stored(
        "Source.md",
        "[[Extracted]]\n\nA reference[^one].\n\n" +
          "Text\n\n".repeat(50) +
          "[^one]: Footnote at the bottom",
      );
      await command("Show footnotes");
      await p
        .locator(".right .foot-link")
        .filter({ hasText: "Footnote at the bottom" })
        .first()
        .click();
      await p.waitForFunction(
        () => document.querySelector(".note .scroll").scrollTop > 400,
      );
      for (const count of [1, 2]) {
        await command("Create unique note");
        await p.waitForFunction(
          (count) =>
            Object.keys(JSON.parse(localStorage.getItem("slate:notes"))).filter(
              (k) => /^\d{14}(?: \d+)?\.md$/.test(k),
            ).length === count,
          count,
        );
      }
    },
  );
  try {
    assert(tests.length > 0, "No matching release checks");
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const p = await context.newPage();
    p.setDefaultTimeout(4000);
    if (process.env.SLATE_BENCH) {
      p.setDefaultTimeout(30000);
      await p.goto(url);
      return await benchTyping(p);
    }
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    for (const [name, files, exercise] of tests) {
      try {
        await p.goto(url);
        await p.evaluate((files) => {
          localStorage.clear();
          localStorage.setItem("slate:notes", JSON.stringify(files));
          localStorage.setItem(
            "slate:id",
            JSON.stringify(Object.keys(files)[0]),
          );
        }, files);
        errors.length = 0;
        await p.reload();
        await p.locator(".note .cm-content").first().waitFor();
        const btn = (name) =>
          p.getByRole("button", { name, exact: true }).first().click();
        const menu = (name) =>
          p.getByRole("menuitem", { name, exact: true }).first().click();
        const file = (k) => p.locator('.left .tree .file[title="' + k + '"]');
        const stored = (k, v) =>
          p.waitForFunction(
            ([key, value]) =>
              JSON.parse(localStorage.getItem("slate:notes"))[key] === value,
            [k, v],
          );
        await exercise({ p, btn, menu, file, stored });
        assert.deepEqual(errors, []);
        console.log("PASS", name);
      } catch (e) {
        process.exitCode = 1;
        console.error("FAIL", name, e.stack, errors);
      }
    }
  } finally {
    await browser.close();
  }
}
async function benchTyping(p) {
  await p.setViewportSize({ width: 1024, height: 820 });
  const go = async (n) => {
    await p.evaluate((n) => {
      const files = {};
      for (let i = 0; i < n; i++) {
        const num = (j) => String((i + j) % n).padStart(4, "0");
        files["Folder" + Math.floor(i / 100) + "/Note " + num(0) + ".md"] =
          "---\ntags: [study]\nstatus: draft\n---\n\nParagraph " +
          i +
          " with several links. [[Note " +
          num(1) +
          "]] and [[Note " +
          num(232) +
          "]]\n\n## More ideas\n\n- [ ] Read one more page #study\n";
      }
      localStorage.clear();
      localStorage.setItem("slate:notes", JSON.stringify(files));
      localStorage.setItem("slate:id", JSON.stringify(Object.keys(files)[0]));
      console.log("size", localStorage.getItem("slate:notes").length);
    }, n);
    const start = performance.now();
    await p.reload();
    await p.waitForSelector(".note .cm-content");
    const ms = performance.now() - start;
    console.log(
      "notes",
      n,
      "first render ms",
      Math.round(ms),
      "explorer nodes",
      await p.locator(".tree .file").count(),
    );
    await p.waitForTimeout(300);
  };
  async function bench(name, iterations = 10) {
    const box = p.locator(".note .cm-content").first();
    await box.focus();
    await p.keyboard.press("Control+End");
    const timed = [];
    for (let i = 0; i < iterations; i++) {
      const start = performance.now();
      await p.keyboard.insertText(String.fromCharCode(97 + (i % 26)));
      await p.evaluate(
        () =>
          new Promise((r) =>
            requestAnimationFrame(() => requestAnimationFrame(() => r())),
          ),
      );
      timed.push(Math.round(performance.now() - start));
    }
    console.log(
      name,
      JSON.stringify(timed),
      "median",
      (() => {
        timed.sort((a, b) => a - b);
        return (timed[timed.length / 2 - 1] + timed[timed.length / 2]) / 2;
      })(),
      "ms",
    );
  }
  await go(100);
  await bench("100 explorer");
  await go(3000);
  await bench("3000 explorer");
  await p.getByRole("button", { name: "Toggle left sidebar" }).first().click();
  await bench("3000 left collapsed");
  await p.getByRole("button", { name: "Toggle right sidebar" }).first().click();
  await bench("3000 right backlinks");
  await p.getByRole("button", { name: "Toggle right sidebar" }).first().click();
  await p.setViewportSize({ width: 1440, height: 900 });
  const t = performance.now();
  await p.keyboard.press("Control+g");
  await p.waitForSelector('canvas[data-nodes="3000"]');
  console.log("graph startup", Math.round(performance.now() - t));
  await p.waitForTimeout(500);
  await bench("3000 graph", 6);
}
suite().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
