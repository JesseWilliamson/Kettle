const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url"),
  { resolve } = require("node:path");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1320, height: 875 } });
    p.setDefaultTimeout(5500);
    const errors = [];
    p.on("pageerror", (e) => {
      errors.push(e.message);
      console.error(e.message.slice(0, 150));
    });
    p.on("console", (m) => {
      if (m.type() === "error") console.log(m.text().slice(0, 220));
    });
    const header = "---\nstatus: Draft\ntags: [notes, writing]\n---\n",
      body = "alpha beta gamma\nsecond row\nthird row";
    await p.addInitScript(
      ({ header, body }) => {
        if (!localStorage.getItem("slate:notes")) {
          localStorage.setItem(
            "slate:notes",
            JSON.stringify({ "Draft.md": header + body }),
          );
          localStorage.setItem("slate:id", '"Draft.md"');
        }
      },
      { header, body },
    );
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const btn = (name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const ed = p.locator(".note .cm-content").first();
    const press = (key) => p.keyboard.press(key),
      type = (text) => p.keyboard.type(text, { delay: 15 });
    const text = () =>
      p.evaluate(
        () => JSON.parse(localStorage.getItem("slate:notes"))["Draft.md"],
      );
    const change = async (name) => {
      await btn("Settings");
      await btn("Editor");
      await p.getByRole("combobox", { name: "Editor keybindings" }).click();
      await p.getByRole("option", { name, exact: true }).click();
      await press("Escape");
      await p.locator("[role=dialog]").waitFor({ state: "hidden" });
      await ed.focus();
    };
    await ed.waitFor();
    assert.equal(await ed.innerText(), body);
    await p.getByRole("textbox", { name: "status", exact: true }).fill("Ready");
    await press("Enter");
    const prefix = header.replace("Draft", '"Ready"');
    assert.equal(await text(), prefix + body);
    await change("Vim");
    const vim = p.locator(".cm-vim-panel");
    await vim.waitFor();
    await type("ggdd");
    assert.equal(await text(), prefix + "second row\nthird row");
    await type("u");
    assert.equal(await text(), prefix + body);
    await type("ggiHello ");
    await press("Escape");
    assert.equal(await text(), prefix + "Hello " + body);
    await type(":w");
    await press("Enter");
    await p.reload();
    await vim.waitFor();
    await ed.focus();
    assert.equal(await text(), prefix + "Hello " + body);
    console.log(
      "PASS Vim gg dd u i Esc :w, persistence and separate frontmatter",
    );
    await change("Helix");
    const hx = p.locator(".cm-helix");
    await hx.waitFor();
    await type("ggwd");
    assert.equal(await text(), prefix + body);
    await type("%s");
    await type("row");
    await press("Enter");
    await type("cline");
    await press("Escape");
    assert.equal(await text(), prefix + body.replaceAll("row", "line"));
    console.log(
      "PASS Helix selection-first deletion, regex multicursor and insert",
    );
    await p.screenshot({ path: "/tmp/modes123.png" });
    await change("Standard");
    await press("Control+End");
    await type("!!!");
    assert.ok((await text()).endsWith("line!!!"));
    await press("Control+Home");
    await type("Before ");
    assert.ok((await text()).startsWith(prefix + "Before alpha"));
    await btn("Add inline property");
    await p.getByLabel("Property name", { exact: true }).fill("priority");
    await p.getByRole("combobox", { name: "Property type" }).click();
    await p.getByRole("option", { name: "Number", exact: true }).click();
    await p.getByLabel("Property value", { exact: true }).fill("3");
    await btn("Save property");
    assert.match(await text(), /priority: 3/);
    const rect = await ed.boundingBox();
    await p.mouse.click(rect.x + 30, rect.y + rect.height + 32);
    await type(" end");
    assert.ok((await text()).endsWith("line!!! end"));
    assert.deepEqual(errors, []);
    console.log("PASS Standard editing resumes with YAML preserved");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
