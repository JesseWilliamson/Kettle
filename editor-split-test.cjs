const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
(async () => {
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const prefix = "---\r\nstatus: Trial\r\n---\r\n",
      source = "aaaa\r\nsecond row";
    await p.addInitScript((text) => {
      localStorage.setItem("slate:notes", JSON.stringify({ "Twin.md": text }));
      localStorage.setItem("slate:id", JSON.stringify("Twin.md"));
    }, prefix + source);
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const first = p.locator(".note .cm-content"),
      other = p.locator(".graphGroup .cm-content");
    const key = (k) => p.keyboard.press(k),
      type = (t) => p.keyboard.insertText(t);
    const command = async (name) => {
      await key("Control+p");
      await p.locator(".prompt-input").fill(name);
      await p.getByRole("option").filter({ hasText: name }).first().click();
      await p.locator(".prompt").waitFor({ state: "hidden" });
    };
    // Native focus is synchronous, but CodeMirror restores its selection
    // during a later focus transaction. Insert only once that has completed.
    const focus = async (el) => {
      await el.evaluate((node) => node.focus({ preventScroll: true }));
      await el
        .locator("xpath=ancestor::*[contains(@class,'cm-focused')]")
        .waitFor();
    };
    async function check(text) {
      await p
        .waitForFunction(
          (t) =>
            JSON.parse(localStorage.getItem("slate:notes"))["Twin.md"] === t,
          prefix + text,
          { timeout: 2200 },
        )
        .catch(async () => {
          assert.equal(
            await p.evaluate(
              () => JSON.parse(localStorage.getItem("slate:notes"))["Twin.md"],
            ),
            prefix + text,
          );
        });
    }
    await first.waitFor();
    await p.locator('.left .file[title="Twin.md"]').click({ button: "right" });
    await p.getByRole("menuitem", { name: "Split right" }).click();
    // Radix restores focus to the explorer item at the end of its exit animation.
    await p.locator('[role="menu"]').waitFor({ state: "detached" });
    await p.getByRole("button", { name: "Switch split mode" }).click();
    await other.waitFor();
    // Inserting an identical character at the start is indistinguishable from
    // appending it by comparing strings. Only the actual change maps both cursors.
    await focus(first);
    await key("Control+Home");
    await key("ArrowRight");
    await type("a");
    await check("a" + source);
    await focus(other);
    await key("Control+Home");
    await type("a");
    await check("aa" + source);
    await focus(first);
    await p.waitForFunction(() => {
      const sel = window.getSelection();
      return (
        sel.anchorOffset === 3 &&
        document.querySelector(".note .cm-content").contains(sel.anchorNode)
      );
    });
    await type("X");
    await check("aaaXaaa\r\nsecond row");
    await key("Control+z");
    await check("aa" + source);
    await key("Control+z");
    await check("a" + source);
    await focus(other);
    await key("Control+z");
    await check(source);
    await focus(first);
    await key("Control+y");
    await check("a" + source);
    await focus(other);
    await key("Control+y");
    await check("aa" + source);
    console.log(
      "PASS two live panes keep separate undo, redo and cursor mapping through repeated text",
    );
    await command("Source mode");
    await p.locator(".note .note-properties").waitFor({ state: "detached" });
    await focus(first);
    await key("Control+End");
    await type("!");
    await check("aa" + source + "!");
    await focus(other);
    await key("Control+Home");
    await type("B");
    await check("Baa" + source + "!");
    await focus(first);
    await key("Control+z");
    await check("Baa" + source);
    await focus(other);
    await key("Control+z");
    await check("aa" + source);
    await focus(first);
    await key("Control+End");
    await type("end");
    await check("aa" + source + "end");
    await command("Live preview");
    await p.locator(".note .note-properties").waitFor();
    await focus(first);
    await key("Control+z");
    await check("aa" + source);
    await command("Source mode");
    await p.locator(".note .note-properties").waitFor({ state: "detached" });
    await focus(first);
    await key("Control+Shift+z");
    await check("aa" + source + "end");
    assert.deepEqual(errors, []);
    console.log(
      "PASS Source and Live modes preserve body history, YAML and CRLF across panes and mode changes",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
