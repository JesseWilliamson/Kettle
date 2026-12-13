const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  { pathToFileURL } = require("node:url"),
  { resolve } = require("node:path");
(async () => {
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1490, height: 880 } });
    p.setDefaultTimeout(5500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.addInitScript(() => {
      if (localStorage.getItem("slate:notes")) return;
      for (const [k, v] of Object.entries({
        notes: {
          "Draft.md":
            "[[Other]] [[Missing topic]]\n\n" +
            "A test paragraph.\n\n".repeat(75),
          "Other.md": "---\naliases: [An alternate title]\n---\n[[Draft]]",
          "Third.md": "Another note",
        },
        id: "Draft.md",
        "session:demo": { tabs: ["Draft.md", "Other.md"] },
        preferences: { keybindings: "helix" },
      }))
        localStorage.setItem("slate:" + k, JSON.stringify(v));
    });
    const key = (k) => p.keyboard.press(k),
      btn = (name) =>
        p.getByRole("button", { name, exact: true }).first().click(),
      middle = async (selector) => {
        const tab = p.locator(selector).first();
        await tab.click({ button: "middle" });
        await tab.waitFor({ state: "hidden" });
      };
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const status = p.locator(".note .editor-status .cm-helix");
    await status.waitFor();
    const top = (await status.boundingBox()).y;
    const scroller = p.locator(".note .scroll.view-content");
    await scroller.evaluate((e) => (e.scrollTop = e.scrollHeight));
    await p.waitForTimeout(240);
    assert(await scroller.evaluate((e) => e.scrollTop > 500));
    assert.equal((await status.boundingBox()).y, top);
    await middle('.tabs .tab[data-key="Other.md"]');
    assert.equal(
      await p.locator(".tabs .current").getAttribute("data-key"),
      "Draft.md",
    );
    await middle(".graphGroup .tab");
    await p.locator('.left .file[title="Other.md"]').click({ button: "right" });
    await p.getByRole("menuitem", { name: "Split right" }).click();
    await middle(".graphGroup .tab");
    await btn("Settings");
    await p
      .locator(".prefs-nav")
      .getByRole("button", { name: "Command palette", exact: true })
      .click();
    await p
      .getByRole("textbox", { name: "Find a command to pin" })
      .fill("Open local graph");
    await btn("Pin Open local graph");
    await p
      .getByRole("button", { name: "Unpin Open local graph", exact: true })
      .waitFor();
    await key("Escape");
    await p.reload();
    await status.waitFor();
    await key("Control+p");
    const active = p.locator(".prompt-results .active");
    await active.waitFor();
    assert.match(await active.innerText(), /^Open local graph/);
    await key("Enter");
    await p.locator(".mini-graph canvas").waitFor();
    await btn("Close mini graph");
    await key("Control+o");
    await p.locator(".prompt input").fill("Third");
    await key("Control+Alt+Enter");
    await p.locator('.dock-tab.current[data-key="Third.md"]').waitFor();
    await btn("Open file in pane");
    await p.locator(".prompt input").fill("An alternate title");
    await key("Enter");
    await p.locator('.dock-tab.current[data-key="Other.md"]').waitFor();
    await middle('.dock-tab[data-key="Other.md"]');
    await middle('.dock-tab[data-key="Third.md"]');
    await key("Control+o");
    await p.locator(".prompt input").fill("Missing topic");
    assert.match(await active.innerText(), /Unresolved link/);
    await key("Escape");
    await p.locator(".prompt").waitFor({ state: "hidden" });
    await key("Control+o");
    await p.locator(".prompt input").fill("An alternate title");
    await key("Control+Alt+Enter");
    await p.locator('.dock-tab.current[data-key="Other.md"]').waitFor();
    await middle('.dock-tab[data-key="Other.md"]');
    await btn("Open file in graph pane");
    await p.locator(".prompt input").fill("An alternate title");
    await key("Enter");
    await p.locator('.dock-tab.current[data-key="Other.md"]').waitFor();
    await p.locator('.dock-tab[data-key=":graph"]').click();
    await p.locator(".dock-body canvas").waitFor();
    await btn("Start timelapse animation");
    await btn("Stop animation");
    await btn("Settings");
    await p
      .locator(".prefs-nav")
      .getByRole("button", { name: "Quick switcher", exact: true })
      .click();
    await p.getByRole("switch", { name: "Show existing files only" }).click();
    await key("Escape");
    await key("Control+o");
    await p.locator(".prompt input").fill("Missing topic");
    await p.locator(".suggestion-empty").waitFor();
    assert.deepEqual(errors, []);
    console.log(
      "PASS status stays fixed, middle click in four tab groups, pin persistence, local tools, pane switcher, alias and unresolved suggestions, split shortcut",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
