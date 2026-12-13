const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  fs = require("node:fs");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({
      viewport: { width: 1380, height: 900 },
      serviceWorkers: "block",
    });
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/*", (r) =>
      r.fulfill({
        contentType: "text/html",
        body: fs.readFileSync(process.argv[2] || "dist/index.html", "utf8"),
      }),
    );
    await p.goto("https://folder-check.invalid/");
    const first =
        "\ufeff# Córdoba\r\n\r\n[[./Nest/B]]\r\n[File](../Root.md)\r\n![](../cover.png)\r\n",
      root = "[[Group/A#Córdoba|read]]\n\n`[[Group/A]]`\n",
      board =
        '{"nodes":[{"type":"file","file":"Group/Nest/B.md","x":1.00}],"extra":42}\n';
    await p.evaluate(
      async ({ first, root, board }) => {
        const dir = await (
          await navigator.storage.getDirectory()
        ).getDirectoryHandle("Fixture", { create: true });
        window.showDirectoryPicker = async () => dir;
        window.snapshot = async () => {
          const out = {};
          async function scan(d, name) {
            for await (const e of d.values()) {
              if (e.name === ".trash") continue;
              if (e.kind === "directory") {
                out[name + e.name + "/"] = true;
                await scan(e, name + e.name + "/");
              } else
                out[name + e.name] = new TextDecoder("utf-8", {
                  ignoreBOM: true,
                }).decode(await (await e.getFile()).arrayBuffer());
            }
          }
          await scan(dir, "");
          return out;
        };
        for (const [k, v] of Object.entries({
          "Group/A.md": first,
          "Group/Nest/B.md": "[[../A]]",
          "Group/Empty/": "",
          "Dest/": "",
          "Root.md": root,
          "board.canvas": board,
          "cover.png": "opaque",
          "Hidden/.private": "private",
          "Hidden/Test.md": "file",
          "Other/Group/": "",
          "Media/pic.png": "raw",
        })) {
          const parts = k.split("/"),
            file = parts.pop();
          let d = dir;
          for (const sub of parts)
            d = await d.getDirectoryHandle(sub, { create: true });
          if (file) {
            const stream = await (
              await d.getFileHandle(file, { create: true })
            ).createWritable();
            await stream.write(v);
            await stream.close();
          }
        }
      },
      { first, root, board },
    );
    const item = (k) => p.locator('.left .file[title="' + k + '"]'),
      snapshot = () => p.evaluate(() => window.snapshot()),
      btn = (name) =>
        p.getByRole("button", { name, exact: true }).first().click();
    await btn("Settings");
    await btn("Files & links");
    await btn("Open folder as vault");
    await item("Group/A.md").waitFor();
    const before = await snapshot();
    await item("Group/A.md").click();
    await item("Group").dragTo(item("Group/Nest"));
    await item("Group").dragTo(item("Other"));
    await p
      .getByText(/with this name already exists/)
      .first()
      .waitFor();
    await item("Media").dragTo(item("Dest"));
    await p
      .getByText(/containing attachments/)
      .first()
      .waitFor();
    await item("Hidden").dragTo(item("Dest"));
    await p
      .getByText(/hidden, unsupported/)
      .first()
      .waitFor();
    assert.deepEqual(await snapshot(), before);
    console.log(
      "PASS cycle, collision, media and hidden entries refused without disk changes",
    );
    await item("Group").dragTo(item("Dest"));
    await item("Dest/Group/A.md").waitFor();
    await p.locator("main:not([inert])").waitFor();
    await p.waitForFunction(async () => !(await window.snapshot())["Group/"]);
    const expected = { ...before };
    for (const k of Object.keys(before)) {
      if (k.startsWith("Group/")) {
        expected["Dest/" + k] = before[k];
        delete expected[k];
      }
    }
    expected["Dest/Group/A.md"] = first.replaceAll("(../", "(../../");
    expected["Root.md"] = root.replace("[[Group", "[[Dest/Group");
    expected["board.canvas"] = board.replace("Group/", "Dest/Group/");
    assert.deepEqual(await snapshot(), expected);
    assert.equal(
      await p.locator(".tabs .current").getAttribute("data-key"),
      "Dest/Group/A.md",
    );
    await item("Dest/Group").press("F2");
    await p.getByPlaceholder("Name or folder/name").fill("Group");
    await p.keyboard.press("Enter");
    await item("Group/A.md").waitFor();
    await p.locator("main:not([inert])").waitFor();
    await p.waitForFunction(
      async () => !(await window.snapshot())["Dest/Group/"],
    );
    assert.deepEqual(await snapshot(), before);
    assert.deepEqual(errors, []);
    console.log(
      "PASS browser OPFS drag, F2 rename, link rewrite, empty folders, canvas metadata, BOM/CRLF, exact round trip",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
