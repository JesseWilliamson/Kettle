// Isolate the model from the renderer. Local synthetic pages are intercepted in
// Playwright and use a disposable browser profile, including across restarts.
const { chromium } = require("playwright-core");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const assert = require("node:assert/strict");
async function modelBrowser(entry, exercise) {
  const { build } = await import("vite");
  const output = await build({
    configFile: false,
    logLevel: "error",
    build: {
      write: false,
      target: "es2022",
      lib: { entry: path.resolve(entry), name: "modelApi", formats: ["iife"] },
    },
  });
  const code = (Array.isArray(output) ? output[0] : output).output.find(
    (file) => file.type === "chunk",
  ).code;
  const executablePath =
    process.env.CHROME ||
    (await (await import("@sparticuz/chromium")).default.executablePath());
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "slate-model-test-"));
  let context;
  async function start() {
    if (context) await context.close();
    context = await chromium.launchPersistentContext(profile, {
      executablePath,
      args: ["--no-sandbox"],
    });
    const page = context.pages()[0] || (await context.newPage());
    await page.route("**/*", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Slate test</title>",
      }),
    );
    await page.goto("http://localhost/");
    await page.addScriptTag({ content: code });
    return page;
  }
  try {
    await exercise(start);
  } finally {
    if (context) await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
module.exports = { modelBrowser };
if (require.main === module)
  modelBrowser("journal.ts", async (start) => {
    const a = await start();
    await a.evaluate(async () => {
      const m = window.modelApi;
      const now = Date.now();
      Date.now = () => now - 8 * 86400000;
      await m.saveVersion("vault", "Old.md", "expired", "edit");
      await m.saveVersion("vault", "Old.md", "keep conflict", "conflict");
      Date.now = () => now;
      for (let i = 1; i <= 40; i++)
        await m.saveVersion("vault", "Old.md", "revision " + i, "conflict");
      await Promise.all(
        Array.from({ length: 40 }, (_, i) =>
          m.saveVersion("vault", "L.md", String(i), "edit"),
        ),
      );
      await m.saveVersion("vault", "L.md", "move copy", "move");
      await m.saveVersion("vault", "T.md", "trash copy", "trash");
      await m.saveVersion("other", "L.md", "different vault", "edit");
      await m.journalMove(
        "vault",
        { "A.md": "", "Z.md": "unchanged", "N.md": "[[A]]" },
        { "B.md": "", "Z.md": "unchanged", "N.md": "[[B]]" },
      );
    });
    const b = await start();
    const result = await b.evaluate(async () => {
      const m = window.modelApi;
      let blocked = false;
      try {
        await m.journalMove("vault", { "X.md": "old" }, { "Y.md": "new" });
      } catch (e) {
        blocked = /pending move/.test(e.message);
      }
      return {
        rows: await m.versions("vault"),
        single: await m.versions("vault", "L.md"),
        move: await m.pendingMove("vault"),
        blocked,
      };
    });
    assert.equal(result.rows.length, 34);
    assert.deepEqual(
      result.rows.filter((r) => r.kind === "conflict").map((r) => r.text),
      ["revision 40", "keep conflict"],
    );
    assert.equal(result.single.length, 31);
    assert.deepEqual(
      result.single.filter((r) => r.kind === "edit").map((r) => r.text),
      Array.from({ length: 30 }, (_, i) => String(39 - i)),
    );
    assert(result.rows.some((r) => r.text === "keep conflict"));
    assert(!result.rows.some((r) => r.text === "expired"));
    assert.equal(result.blocked, true);
    assert.deepEqual(result.move, {
      original: { "A.md": "", "N.md": "[[A]]" },
      planned: { "B.md": "", "N.md": "[[B]]" },
    });
    await b.evaluate(async () => window.modelApi.clearVersions("vault"));
    assert.deepEqual(
      await b.evaluate(() => window.modelApi.versions("vault")),
      [],
    );
    assert.deepEqual(
      await b.evaluate(() => window.modelApi.pendingMove("vault")),
      result.move,
    );
    assert.equal(
      (await b.evaluate(() => window.modelApi.versions("other")))[0].text,
      "different vault",
    );
    await b.evaluate(() => window.modelApi.finishMove("vault"));
    assert.equal(
      await b.evaluate(() => window.modelApi.pendingMove("vault")),
      undefined,
    );
    console.log(
      "PASS IndexedDB recovery after Chromium restart, pruning, cross-vault separation, pending move protection and acknowledgement",
    );
  });
