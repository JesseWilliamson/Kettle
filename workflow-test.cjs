const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: [
      "--no-sandbox",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
    ],
  });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  p.setDefaultTimeout(5000);
  p.on("pageerror", (e) => {
    console.log(e.message);
    errors.push(e.message);
  });
  p.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 250));
  });
  const btn = (n) =>
    p.getByRole("button", { name: n, exact: true }).first().click();
  const cmd = async (phrase) => {
    await p.keyboard.press("Control+p");
    const input = p.getByRole("dialog").locator("input").first();
    await input.fill(phrase);
    await input.press("Enter");
    await p.waitForTimeout(180);
  };
  const file = (name) => p.locator('.explorer .file[title="' + name + '"]');
  try {
    await p.route("http://localhost/slate", (route) =>
      route.fulfill({
        path: path.resolve("dist/index.html"),
        contentType: "text/html",
      }),
    );
    await p.goto("http://localhost/slate");
    await btn("Settings");
    await p.screenshot({ path: "/tmp/settings.png" });
    await btn("Daily notes");
    await p.getByLabel("Daily notes folder").fill("Journal");
    await p.getByLabel("Daily date format").fill("YYYY/MM/YYYY-MM-DD");
    await p.keyboard.press("Escape");
    await cmd("Open today’s daily note");
    assert.match(
      await p.locator(".note .tab.current").getAttribute("title"),
      /^Journal\/\d{4}\/\d{2}\/\d{4}-\d{2}-\d{2}\.md$/,
    );
    await p.locator(".note .cm-content").focus();
    await p.keyboard.insertText("Selection to extract");
    await p.keyboard.press("Control+a");
    await cmd("Extract selection");
    await p.locator("[role=dialog] input").fill("Quotes/Extracted");
    await p.keyboard.press("Enter");
    await p
      .locator(".graphGroup .reading")
      .getByText("Selection to extract")
      .waitFor();
    await p.locator(".note .internal").waitFor();
    console.log("PASS daily note folders and selection extraction");
    await p.evaluate(
      async (files) => {
        const root = await navigator.storage.getDirectory(),
          v = await root.getDirectoryHandle("Research", { create: true });
        window.showDirectoryPicker = async () => v;
        window.v = v;
        for (const [name, data] of Object.entries(files)) {
          const h = await v.getFileHandle(name, { create: true }),
            w = await h.createWritable();
          await w.write(
            name.endsWith(".pdf")
              ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
              : data,
          );
          await w.close();
        }
      },
      {
        "A.md": "A recording\n\n[[sample.pdf#page=2]]",
        "sample.pdf": fs.readFileSync("fixtures/sample.pdf").toString("base64"),
        "locked.pdf": fs.readFileSync("fixtures/locked.pdf").toString("base64"),
      },
    );
    await btn("Switch vault");
    await p.getByRole("menuitem", { name: "Open folder as vault" }).click();
    await file("A.md").waitFor();
    await p.locator(".note .internal").first().click();
    await p.locator(".pdfArea").getByText("Colour", { exact: true }).waitFor();
    await p.locator('[title="Next page"]').click();
    await p
      .locator(".pdfArea")
      .getByText("Contrast", { exact: true })
      .waitFor();
    await p.keyboard.press("Control+f");
    await p.locator(".pdfSearch input").fill("design note");
    await p.locator(".pdfCurrent").first().waitFor();
    await p.screenshot({ path: "/tmp/slate-pdf.png" });
    await file("locked.pdf").click();
    await p.locator("[type=password]").fill("apple");
    await p.keyboard.press("Enter");
    await p
      .locator(".pdfArea")
      .getByText("Attention", { exact: true })
      .waitFor();
    console.log("PASS PDF link, page, worker, search, password");
    await file("A.md").click();
    await btn("Start audio recording");
    await p.waitForTimeout(1500);
    await btn("Stop recording");
    await p.waitForFunction(async () => {
      const file = await window.v.getFileHandle("A.md");
      return (await (await file.getFile()).text()).includes(
        "![[Attachments/Recording ",
      );
    });
    await p.locator('.file[title^="Attachments/Recording "]').click();
    await p.locator(".media-stage audio").waitFor();
    console.log("PASS fake microphone capture and local attachment");
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error((await p.locator("body").innerText()).slice(-600));
    throw e;
  } finally {
    await b.close();
  }
})();
