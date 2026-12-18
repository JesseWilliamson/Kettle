// Real pointer drags and inference requests against a synthetic vault. No live provider.
const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");

const notes = {
  "Home.md": "Current page",
  "Itinerary.md": "Visit Hobart in May",
  "Research.md": "x".repeat(21000) + "Starling lands on Friday",
  "Log.md": "Gate 17",
  "Private/Hidden.md": "SECRET FOLDER Starling",
  "Payroll.md": "SECRET TAG #Private/team Starling",
  "Medical.md": "---\ntags: [private/health]\n---\nSECRET YAML Starling",
  "Table.base": "SECRET BASE Starling",
};
(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 1640, height: 1024 },
    });
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.setDefaultTimeout(5500);
    await p.addInitScript((files) => {
      localStorage.setItem("slate:notes", JSON.stringify(files));
      localStorage.setItem("slate:id", JSON.stringify("Home.md"));
      localStorage.setItem("kettle-chatgpt-plan-welcome", "seen");
      window.calls = [];
      window.slate = {
        chatgpt: {
          status: async () => ({
            connected: true,
            sharing: true,
            profileId: "fixture",
            profiles: [{ id: "fixture", label: "Account" }],
            models: [{ slug: "model", label: "Example" }],
          }),
          prompt: async ({ input }) => {
            window.calls.push(input);
            const { question, vault } = JSON.parse(input);
            const step = vault?.results.length;
            if (question === "Look up Starling") {
              if (step === 1) return '{"kettleNotes":{"list":true}}';
              if (step === 2)
                return '{"kettleNotes":{"read":"Private/Hidden.md"}}';
              if (step === 3) return '{"kettleNotes":{"read":"Log.md"}}';
              return "Starling, Gate 17";
            }
            if (question === "Change itinerary")
              return JSON.stringify({
                kettleEdits: [
                  { path: "Itinerary.md", find: "May", replace: "June" },
                ],
              });
            if (question === "Forbidden")
              return JSON.stringify({
                kettleEdits: [{ path: "Payroll.md", append: "forbidden" }],
              });
            if (question === "Stale" || question === "Withdraw")
              return JSON.stringify({
                kettleEdits: [{ path: "Home.md", append: "proposed" }],
              });
            if (question === "Repeat")
              return '{"kettleNotes":{"search":"Starling"}}';
            return "Done reading";
          },
        },
      };
    }, notes);
    await p.goto(
      pathToFileURL(resolve(process.argv[2] || "dist/index.html")).href,
    );
    const side = p.locator(".right .slate-chat");
    const button = (name, root = side) =>
      root.getByRole("button", { name, exact: true }).first();
    const click = (name, root) => button(name, root).click();
    const file = (k) => p.locator('.left .explorer .file[title="' + k + '"]');
    const tab = (k) => p.locator('.tabs .tab[data-key="' + k + '"]');
    const stored = (k) =>
      p.evaluate(
        (key) => JSON.parse(localStorage.getItem("slate:notes"))[key],
        k,
      );
    const ask = async (q, reply) => {
      await side.locator("textarea").fill(q);
      await click("Send message");
      if (reply) await side.getByText(reply, { exact: true }).last().waitFor();
    };
    const rule = async (label, value) => {
      const input = side.getByLabel(label, { exact: true });
      await input.fill(value);
      await input.press("Enter");
    };
    const drag = async (from, to = side.locator("textarea")) => {
      await from.dragTo(to);
    };
    await click("AI chat", p);
    await click("Chat settings");
    await click("New bot");
    await side.getByLabel("Bot name", { exact: true }).fill("Travel");
    await click("Create bot");
    await rule("Exclude folder", "Private");
    await rule("Exclude tag", "private");
    await click("ChatGPT");
    await click("Done");
    await ask("Look up Starling", "Starling, Gate 17");
    const calls = await p.evaluate(() =>
      window.calls.map((s) => JSON.parse(s)),
    );
    assert.equal(calls.length, 4);
    const { totalNotes, results } = calls.at(-1).vault;
    assert.equal(totalNotes, 4);
    assert.ok(results[0].matches[0].text.includes("lands on Friday"));
    assert.deepEqual(results[1].paths, [
      "Home.md",
      "Itinerary.md",
      "Log.md",
      "Research.md",
    ]);
    assert.equal(results[2].error, "Note unavailable.");
    assert.equal(results[3].text, "Gate 17");
    assert.doesNotMatch(
      JSON.stringify(calls),
      /SECRET|Private\/Hidden|Payroll|Medical|Table.base/,
    );
    console.log("PASS deep search, vault listing, read by path and exclusions");
    await ask("Change itinerary", "Proposed edits for Itinerary.md.");
    assert.equal(await stored("Itinerary.md"), notes["Itinerary.md"]);
    await click("Apply edit");
    await side.getByText("Applied", { exact: true }).waitFor();
    assert.equal(await stored("Itinerary.md"), "Visit Hobart in June");
    await ask("Forbidden", /Each edit needs/);
    assert.equal(await stored("Payroll.md"), notes["Payroll.md"]);
    const beforeRepeat = await p.evaluate(() => window.calls.length);
    await ask("Repeat", /Vault lookup limit/);
    // A repeated identical lookup stops on its second request.
    assert.equal(await p.evaluate(() => window.calls.length), beforeRepeat+2);
    await drag(file("Payroll.md"));
    await side.getByText(/Skipped excluded/).waitFor();
    assert.equal(await side.locator(".sc-file").count(), 0);
    await drag(tab("Home.md"));
    await button("Detach note").waitFor();
    await drag(file("Itinerary.md"), side.locator(".sc-body"));
    await drag(file("Itinerary.md"));
    assert.equal(await side.locator(".sc-file").count(), 2);
    assert.equal(await tab("Home.md").count(), 1);
    assert.equal(await side.locator("textarea").inputValue(), "");
    await click("Vault access");
    await ask("Two attachments", "Done reading");
    const focused = await p.evaluate(() => JSON.parse(window.calls.at(-1)));
    assert.deepEqual(focused.attachedPaths, ["Home.md", "Itinerary.md"]);
    assert.match(focused.attachedNote, /Current page/);
    assert.match(focused.attachedNote, /Visit Hobart in June/);
    assert.equal(focused.vault, undefined);
    assert.equal(focused.history, undefined);
    console.log(
      "PASS reviewed change, blocked edit, bounded lookups, native tab and Files drops, duplicate and scope checks",
    );
    await click("Detach Itinerary.md");
    await ask("Stale", "Proposed edits for Home.md.");
    await p.locator(".note .cm-content").first().click();
    await p.keyboard.press("Control+End");
    await p.keyboard.type(" changed");
    await side
      .getByText(/note or access changed/)
      .first()
      .waitFor();
    assert.equal(await button("Apply edit").count(), 0);
    await ask("Withdraw");
    await button("Apply edit").waitFor();
    await click("Chat settings");
    await rule("Exclude folder", "Home.md");
    await click("Chat settings");
    assert.equal(await button("Apply edit").count(), 0);
    assert.equal(await side.locator(".sc-file").count(), 0);
    assert.equal(await stored("Home.md"), "Current page changed");
    console.log(
      "PASS stale text and changed exclusions withdraw pending edits",
    );
    await click("Move AI chat");
    await p
      .getByRole("menuitem", { name: "New AI chat tab", exact: true })
      .click();
    const main = p.locator(".note .slate-chat");
    await main.waitFor();
    await file("Itinerary.md").click({ modifiers: ["Alt"] });
    await file("Log.md").click({ modifiers: ["Alt"] });
    await drag(file("Log.md"), main.locator("textarea"));
    await button("Detach Log.md", main).waitFor();
    await button("Detach Itinerary.md", main).waitFor();
    await main.locator("textarea").fill("/append Trip confirmed");
    await click("Send message", main);
    await button("Apply edit", main).waitFor();
    assert.equal(await main.locator(".sc-edit").count(), 2);
    if (process.env.SHOT) await main.screenshot({ path: process.env.SHOT });
    await click("Apply edit", main);
    await click("Dismiss", main);
    assert.equal(
      await stored("Itinerary.md"),
      "Visit Hobart in June\nTrip confirmed",
    );
    assert.equal(await stored("Log.md"), "Gate 17");
    await click("Detach Itinerary.md", main);
    await main.locator("textarea").fill("/replace Gate 17 => Gate 20");
    await click("Send message", main);
    await click("Apply edit", main);
    assert.equal(await stored("Log.md"), "Gate 20");
    await click("Switch bot", side);
    await p.getByRole("menuitem", { name: "Default bot", exact: true }).click();
    const requests = [];
    await p.route("**/api/chat", async (route) => {
      requests.push(route.request().postDataJSON().messages.at(-1).content);
      const content = JSON.stringify({
        kettleEdits: [{ path: "Log.md", find: "20", replace: "23" }],
      });
      await route.fulfill({ json: { message: { content } } });
    });
    await click("Chat settings");
    await side.getByLabel("Ollama model").fill("fixture");
    await click("Done");
    assert.equal(
      await button("Vault access").getAttribute("aria-pressed"),
      "false",
    );
    await click("Vault access");
    await ask("Update Gate");
    await click("Apply edit");
    assert.equal(await stored("Log.md"), "Gate 23");
    assert.match(requests[0], /Gate 20/);
    console.log(
      "PASS local replacement and default bot edit with Ollama vault access enabled",
    );
    assert.deepEqual(errors, []);
    console.log(
      "PASS Files multi-selection in a main chat tab and separate offline apply/dismiss",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
