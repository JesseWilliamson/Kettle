// Synthetic vault only. Intercept all inference so this test never needs a model.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const files = {
  "Hub.md": "Public hub text #editable",
  "Private/Finance/Budget.md": "SECRET FOLDER [[Hub]] [[Indirect]]",
  "Inline.md": "SECRET INLINE #Sensitive/family [[Hub]]",
  "Metadata.md": "---\ntags:\n  - sensitive/health\n---\nSECRET YAML [[Hub]]",
  "Indirect.md": "Reachable only through a private note",
  "Privateer/Allowed.md": "Harmless #sensitiveish [[Hub]]",
  "Public.md": "Public text [[Hub]]",
};
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({ viewport: { width: 1512, height: 960 } });
    p.setDefaultTimeout(6500);
    const requests = [],
      errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.route("**/api/chat", async (route) => {
      requests.push(
        route
          .request()
          .postDataJSON()
          .messages.filter((m) => m.role !== "system"),
      );
      await route.fulfill({
        json: { message: { content: "Mock answer " + requests.length } },
      });
    });
    await p.addInitScript((v) => {
      if (!localStorage.getItem("slate:notes")) {
        localStorage.setItem("slate:notes", JSON.stringify(v));
        localStorage.setItem("slate:id", JSON.stringify("Hub.md"));
      }
      // A connected local agent can independently read a vault and must not
      // be available to profiles promising restricted context.
      window.slate = {
        acp: { status: async () => ({ name: "Local test agent" }) },
      };
      window.traces = [];
      window.addEventListener("slate:trace", (e) =>
        window.traces.push(e.detail),
      );
    }, files);
    const chat = p.locator(".right .slate-chat:visible");
    const btn = (name, root = chat) =>
      root.getByRole("button", { name, exact: true }).first();
    const click = (name, root) => btn(name, root).click();
    const file = (path) => p.locator('.left .tree .file[title="' + path + '"]');
    const rule = async (label, value) => {
      const input = chat.getByRole("textbox", { name: label, exact: true });
      await input.fill(value);
      await input.press("Enter");
    };
    const ask = async (q) => {
      const reply = "Mock answer " + (requests.length + 1);
      await chat.locator("textarea").fill(q);
      await click("Send message");
      await chat.getByText(reply, { exact: true }).waitFor();
    };
    async function excluded(path) {
      await file(path).click();
      await chat
        .getByText(/Excluded by this bot/i)
        .first()
        .waitFor();
      for (const label of [
        "Attach current note",
        "Detach note",
        "Find connections",
        "Summarise this note",
      ]) {
        assert.equal(
          await btn(label).count(),
          0,
          path + " must not offer " + label,
        );
      }
    }
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    await click("AI chat", p);
    await click("Chat settings");
    await btn("ACP").waitFor();
    await click("New bot");
    await chat
      .getByRole("textbox", { name: "Bot name", exact: true })
      .fill("Research");
    await click("Create bot");
    await rule("Exclude folder", "Private");
    await rule("Exclude tag", "#sensitive");
    if (process.env.BOTSHOT)
      await chat.screenshot({ path: process.env.BOTSHOT });
    await click("Chat settings");
    await click("Find connections");
    const answer = await chat.locator(".sc-answer").last().innerText();
    assert.match(answer, /Public/);
    assert.match(answer, /Allowed/);
    assert.doesNotMatch(answer, /Budget|Inline|Metadata|Indirect/);
    await p.waitForFunction(() => window.traces.some((t) => t.paths.length));
    const paths = await p.evaluate(
      () => window.traces.find((t) => t.paths.length).paths,
    );
    assert.deepEqual(paths.map((p) => p.at(-1)).sort(), [
      "Privateer/Allowed.md",
      "Public.md",
    ]);
    assert.equal(requests.length, 0);
    await click("Chat settings");
    assert.equal(await btn("ACP").count(), 0);
    await chat.getByLabel("Ollama model").fill("fixture");
    await click("Done");
    await click("Attach current note");
    await ask("What can you see?");
    assert.equal(
      JSON.parse(requests.at(-1).at(-1).content).attachedNote,
      files["Hub.md"],
    );
    // Any rule change must start a fresh model context, even when the attached
    // note itself stays allowed. Removing the rule must not revive older turns.
    await click("Chat settings");
    await rule("Exclude folder", "Privateer");
    await click("Chat settings");
    if (await btn("Attach current note").isVisible())
      await click("Attach current note");
    await ask("New scope");
    assert.equal(requests.at(-1).length, 1);
    await click("Chat settings");
    await click("Remove Privateer");
    await click("Chat settings");
    if (await btn("Attach current note").isVisible())
      await click("Attach current note");
    await ask("Fresh again");
    assert.equal(requests.at(-1).length, 1);
    // Excluding the active attachment withdraws it from the next inference.
    await click("Chat settings");
    await rule("Exclude tag", "editable");
    await click("Chat settings");
    await chat
      .getByText(/Excluded by this bot/i)
      .first()
      .waitFor();
    assert.equal(await btn("Detach note").count(), 0);
    assert.equal(await btn("Replay path").count(), 0);
    await ask("Plain question");
    assert.deepEqual(requests.at(-1), [
      { role: "user", content: "Plain question" },
    ]);
    if (!(await file("Private/Finance").isVisible()))
      await file("Private").click();
    if (!(await file("Private/Finance/Budget.md").isVisible()))
      await file("Private/Finance").click();
    await excluded("Private/Finance/Budget.md");
    await excluded("Inline.md");
    await excluded("Metadata.md");
    assert.doesNotMatch(JSON.stringify(requests), /SECRET/);
    await p.reload();
    await p.locator(".note .cm-content").first().waitFor();
    if (!(await chat.isVisible())) await click("AI chat", p);
    await chat.getByText("Research", { exact: true }).first().waitFor();
    await excluded("Metadata.md");
    await click("Switch bot");
    await p.getByRole("menuitem", { name: "Default bot", exact: true }).click();
    await btn("Attach current note").waitFor();
    await click("Find connections");
    assert.match(await chat.locator(".sc-answer").last().innerText(), /Hub/);
    await click("Switch bot");
    await p.getByRole("menuitem", { name: "Research", exact: true }).click();
    await excluded("Inline.md");
    assert.deepEqual(errors, []);
    console.log(
      "PASS bot creation, folder and nested tag exclusions, filtered traversal, context isolation, reload and switching",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
