// Usage: node editor-test.cjs [dist/index.html]. Uses only a disposable profile.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
async function run() {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1050, height: 1000 },
    });
    const errors = [],
      remote = [];
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.route(/^https?:/, (r) => {
      remote.push(r.request().url());
      return r.abort();
    });
    const file = "Notes/Proof.md";
    const source = [
      "---",
      "status: Draft",
      "completed: false",
      "tags: [one, two]",
      "---",
      "",
      "## Trial",
      "",
      "[[Home|A link]] and `[[untouched]]`, ==highlight==, **bold**, _italics_ and #tag.",
      "",
      "> [!warning]+ Carefully",
      "> Try **this**.",
      "",
      "- [ ] Toggle me",
      "",
      "## More",
      "",
      "![[Home#Start]]",
      "",
      "Math $x^2 + y^2$ and [local](../Home.md).",
      "",
      "```js",
      'let a = "[[Home]]";',
      "```",
      "",
      '<img src="https://example.invalid/leak">',
      "",
      "![remote](https://example.invalid/image.png)",
      "",
      "Tail ^id",
      "",
      "Source[^1].",
      "",
      "[^1]: My reference",
    ].join("\r\n");
    const grid = [
      "# Hello",
      "",
      "| Hello | Other |",
      "| --- | --- |",
      "| Lane | East |",
      "",
      "## Two",
      "",
      "[[Home|Link]] and **bold**",
      "",
      "![[audio.wav]]",
      "",
      "![[clip.mp4]]",
      "",
      "### Three",
      "",
      "End",
    ].join("\n");
    await page.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const open = async (text, slash = false) => {
      await page.evaluate(
        ([file, text, slash]) => {
          localStorage.clear();
          localStorage.setItem(
            "slate:preferences",
            JSON.stringify({
              light: false,
              accent: "#a88bfa",
              font: 16,
              limit: true,
              inline: true,
              slash,
            }),
          );
          localStorage.setItem(
            "slate:notes",
            JSON.stringify({
              [file]: text,
              "Home.md": "## Start\n\nEmbedded line\n\n## Next\nNope",
            }),
          );
          localStorage.setItem("slate:id", JSON.stringify(file));
        },
        [file, text, slash],
      );
      await page.reload();
      await page.locator(".note .cm-content").waitFor();
    };
    const stored = (expected) =>
      page.waitForFunction(
        ([file, expected]) =>
          JSON.parse(localStorage.getItem("slate:notes"))[file] === expected,
        [file, expected],
      );
    const toggle = async (selector) => {
      await page.keyboard.press("Control+e");
      await page
        .locator(".note " + selector)
        .first()
        .waitFor();
    };
    const find = (s) => page.locator(".note " + s);
    await open(source);
    await stored(source);
    assert.equal(
      await find(".cm-content .internal").first().innerText(),
      "A link",
    );
    await find(".cm-content input[type=checkbox]").click();
    const checked = source.replace("- [ ]", "- [x]");
    await stored(checked);
    await toggle(".reading");
    await find(".reading .slate-callout summary").click();
    assert.equal(await find(".reading details[open]").count(), 0);
    assert.equal(await find(".reading [data-block]").count(), 1);
    assert.equal(await find(".reading code [data-note]").count(), 0);
    assert.equal(await find(".reading .katex").count(), 1);
    assert.equal(
      await find(".reading .footnotes li")
        .innerText()
        .then((s) => s.includes("My reference")),
      true,
    );
    const embed = await find(".reading .note-embed").innerText();
    assert.match(embed, /Embedded line/);
    assert.doesNotMatch(embed, /Nope/);
    await toggle(".cm-content");
    await find(".cm-content").focus();
    await page.keyboard.press("Control+z");
    await stored(source);
    await toggle(".reading");
    await find(".reading input[type=checkbox]").click();
    await stored(checked);
    await page.getByLabel("completed", { exact: true }).click();
    await stored(checked.replace("completed: false", "completed: true"));
    console.log(
      "PASS CRLF, edit history across modes, callouts, embeds, literal code, math, footnotes, tasks and YAML",
    );
    await open(grid);
    await find(".slate-table td").first().click();
    await find(".slate-table input").fill("Changed");
    await page.keyboard.press("Tab");
    await stored(grid.replace("Lane", "Changed"));
    await find(".slate-table input").fill("West");
    await page.keyboard.press("Enter");
    await stored(grid.replace("Lane", "Changed").replace("East", "West"));
    await page.getByRole("button", { name: "+ Row" }).click();
    await find(".slate-table tr").nth(2).waitFor();
    await page.getByRole("button", { name: "+ Column" }).click();
    await find(".slate-table th").nth(2).waitFor();
    await find(".cm-foldGutter .fold-open").last().click();
    await page.waitForFunction(
      () =>
        !document.querySelector(".note .cm-content").innerText.includes("End"),
    );
    await find(".cm-foldGutter .fold-shut:visible").last().click();
    await page.waitForFunction(() =>
      document.querySelector(".note .cm-content").innerText.includes("End"),
    );
    await toggle(".reading");
    assert.equal(await find(".reading audio[controls]").count(), 1);
    assert.equal(await find(".reading video[controls]").count(), 1);
    await open("Linked [[Home]]", true);
    await page.keyboard.down("Control");
    await find(".internal").hover();
    const peek = page.getByRole("region", { name: "Page preview" });
    await peek.waitFor();
    assert.match(await peek.innerText(), /Embedded line/);
    await page.keyboard.up("Control");
    await page.keyboard.press("Escape");
    await peek.waitFor({ state: "hidden" });
    await page.mouse.move(5, 5);
    await toggle(".reading");
    await find(".reading [data-note]").hover();
    await peek.waitFor();
    await page.keyboard.press("Escape");
    await peek.waitFor({ state: "hidden" });
    await open("Before after", true);
    await find(".cm-content").focus();
    await page.keyboard.press("Control+Home");
    for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.type("/Show outline");
    await page
      .locator(".cm-tooltip-autocomplete .slash-command")
      .filter({ hasText: "Show outline" })
      .waitFor();
    await page.waitForTimeout(140);
    await page.keyboard.press("Enter");
    await stored("Before after");
    await page.locator(".right").waitFor();
    await page.keyboard.insertText("Test ");
    await stored("Before Test after");
    await open("", false);
    await find(".cm-content").focus();
    await page.keyboard.type("/Show outline");
    await page.waitForTimeout(230);
    assert.equal(await page.locator(".slash-command").count(), 0);
    await stored("/Show outline");
    console.log(
      "PASS page preview in live and reading views, slash command filtering, execution, cursor recovery and opt-out",
    );
    const a = "Open [[Home]]\r\nAlpha";
    const b = "## Start\n\nEmbedded line\n\n## Next\nNope";
    await open(a);
    const content = find(".cm-content");
    async function switchTab(label) {
      await find(".tabs .tab").filter({ hasText: label }).first().click();
      await content.focus();
    }
    await content.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("xyz");
    await stored(a + "xyz");
    await page.keyboard.press("Shift+ArrowLeft");
    await page.keyboard.press("Shift+ArrowLeft");
    await find(".internal").click({ modifiers: ["Control"] });
    await find(".cm-content").getByText("Nope", { exact: true }).waitFor();
    await content.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.insertText("!");
    await switchTab("Proof");
    await page.waitForFunction(
      () => window.getSelection()?.toString() === "yz",
    );
    await page.keyboard.press("Control+z");
    await stored(a);
    await switchTab("Home");
    await page.keyboard.press("Control+z");
    await page.waitForFunction(
      (expected) =>
        JSON.parse(localStorage.getItem("slate:notes"))["Home.md"] === expected,
      b,
    );
    await switchTab("Proof");
    await page.keyboard.press("Control+Shift+z");
    await stored(a + "xyz");
    console.log(
      "PASS selection and independent tab undo/redo across note switches",
    );
    assert.deepEqual(errors, []);
    assert.deepEqual(remote, []);
    console.log(
      "PASS editable table cells, Tab, added row and column, heading folds, media controls, no remote requests",
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
