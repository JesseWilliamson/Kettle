const { chromium } = require("playwright-core");
const assert = require("node:assert/strict");
const { mkdtemp, readFile, rm } = require("node:fs/promises");
const { resolve, join } = require("node:path");
const { tmpdir } = require("node:os");
const { pathToFileURL } = require("node:url");

(async () => {
  const temp = await mkdtemp(join(tmpdir(), "kettle-handoff-"));
  const { build } = await import("vite");
  await build({
    configFile: resolve("kettlebot/vite.config.ts"),
    build: { outDir: join(temp, "bot") },
    logLevel: "error",
  });
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  const errors = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    page.on("pageerror", (e) => errors.push(e.message));
    // Synthetic data only. A task must never contain this note or its title.
    await page.addInitScript(() =>
      localStorage.setItem(
        "slate:notes",
        JSON.stringify({ "Confidential.md": "PRIVATE VAULT MARKER" }),
      ),
    );
    await page.goto(pathToFileURL(resolve("dist/index.html")).href);
    await page
      .getByRole("button", { name: "AI chat", exact: true })
      .first()
      .click();
    await page
      .getByRole("button", { name: "Export task to Fillamentbot" })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Export task to Fillamentbot",
    });
    await dialog.getByLabel("Task title").fill("Keep search focus visible");
    await dialog
      .getByLabel("What should pass?")
      .fill("Keyboard focus remains visible.");
    await dialog.getByLabel("Repository files").fill("ui/Chat.tsx");
    const capture = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download task JSON" }).click();
    const taskPath = join(temp, "task.json");
    await (await capture).saveAs(taskPath);
    const raw = await readFile(taskPath, "utf8");
    assert(
      !raw.includes("PRIVATE VAULT MARKER") && !raw.includes("Confidential"),
    );
    const task = JSON.parse(raw);
    assert.deepEqual(Object.keys(task).sort(), [
      "destination",
      "id",
      "issue",
      "version",
    ]);

    // Use a separate origin/storage boundary for the standalone Fillamentbot build.
    const bot = await browser.newPage({
      viewport: { width: 430, height: 860 },
    });
    bot.on("pageerror", (e) => errors.push(e.message));
    await bot.goto(pathToFileURL(join(temp, "bot", "index.html")).href);
    const file = bot.getByLabel("Import task JSON", { exact: true });
    await file.setInputFiles(taskPath);
    await bot
      .getByRole("heading", { name: "Keep search focus visible" })
      .waitFor();
    const on = bot.getByRole("checkbox", {
      name: "I reviewed this task and its allowed files.",
    });
    const exportIssue = bot.getByRole("button", {
      name: "Download Factory issue",
    });
    assert(await exportIssue.isDisabled());
    await bot.reload();
    await bot
      .getByRole("heading", { name: "Keep search focus visible" })
      .waitFor();
    assert(await exportIssue.isDisabled());
    await file.setInputFiles(taskPath);
    await bot.getByText("Task already in the inbox.").waitFor();
    assert.equal(
      await bot.getByRole("navigation").getByRole("button").count(),
      1,
    );
    await on.check();
    const issueDownload = bot.waitForEvent("download");
    await exportIssue.click();
    const out = join(temp, "issue.json");
    await (await issueDownload).saveAs(out);
    const { factoryIssue } = await import("../pilot/issue-policy.mjs");
    const issue = JSON.parse(await readFile(out, "utf8"));
    assert.deepEqual(factoryIssue(issue), task.issue);
    assert.deepEqual(issue, task.issue);
    assert(await exportIssue.isDisabled());
    const screenshot = process.env.KETTLEBOT_SCREENSHOT;
    if (screenshot) await bot.screenshot({ path: screenshot, fullPage: true });
    assert.deepEqual(errors, []);
    await bot.getByRole("button", { name: "Remove from inbox" }).click();
    await bot.reload();
    assert.equal(
      await bot.getByRole("navigation").getByRole("button").count(),
      0,
    );
    console.log(
      "Fillament → standalone Fillamentbot → Factory issue verified, including scoped export and durable inbox.",
    );
  } finally {
    await browser.close();
    await rm(temp, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
