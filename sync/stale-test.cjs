// Multiple tabs share one temporary browser profile and OPFS directory.
// All HTTP requests are intercepted. Disable the optional watch API so a stale
// tab must verify the directory itself, even after another tab saved a checkpoint.
const { chromium } = require("playwright-core"),
  fs = require("node:fs"),
  assert = require("node:assert/strict");
(async () => {
  const html = fs
    .readFileSync(process.argv[2] || "dist/index.html", "utf8")
    .replace("<head>", '<head><meta name="slate-site" content="private">')
    .replace("connect-src blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat;", "connect-src 'self' blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat;");
  const b = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  let data;
  const errors = [];
  try {
    const btn = (p, name) =>
      p.getByRole("button", { name, exact: true }).first().click();
    const context = await b.newContext({
      serviceWorkers: "block",
      viewport: { width: 1300, height: 900 },
    });
    await context.addInitScript(() => {
      delete window.FileSystemObserver;
    });
    let writes = 0,
      reads = 0;
    async function page(name, seed = false, changeDuringRead = false) {
      const p = await context.newPage();
      p.setDefaultTimeout(3500);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("**/*", async (r) => {
        const u = new URL(r.request().url());
        const reply = (status, json) =>
          r.fulfill({ status, json, headers: { "X-Slate-Sync": "1" } });
        if (u.pathname === "/")
          return r.fulfill({ contentType: "text/html", body: html });
        if (u.pathname === "/v1/session") return reply(200, { signedIn: true });
        if (u.pathname.startsWith("/v1/vaults/")) {
          if (r.request().method() === "GET") {
            ++reads;
            if (changeDuringRead) {
              changeDuringRead = false;
              await p.evaluate(async () => {
                const dir = await window.showDirectoryPicker();
                const file = await dir.getFileHandle("External.md", {
                  create: true,
                });
                const writer = await file.createWritable();
                await writer.write("external");
                await writer.close();
              });
            }
            return data ? reply(200, data) : reply(404, {});
          }
          ++writes;
          const { payload, revision } = r.request().postDataJSON();
          data = { payload, revision: revision + 1 };
          return reply(200, { revision: data.revision });
        }
        return r.abort();
      });
      await p.goto("https://fixture.invalid/");
      await p.evaluate(
        async ({ name, seed }) => {
          const dir = await (
            await navigator.storage.getDirectory()
          ).getDirectoryHandle(name, { create: true });
          if (seed) {
            const file = await dir.getFileHandle("Test.md", { create: true });
            const w = await file.createWritable();
            await w.write("Hello, this should arrive.");
            await w.close();
          }
          window.showDirectoryPicker = async () => dir;
        },
        { name, seed },
      );
      await btn(p, "Settings");
      await btn(p, "Files & links");
      await btn(p, "Open folder as vault");
      await p
        .locator('[aria-label="Switch vault"]')
        .filter({ hasText: name })
        .waitFor();
      await btn(p, "Settings");
      await btn(p, "Sync");
      await btn(p, "Encrypted sync");
      await p.locator(".syncDialog").waitFor();
      return p;
    }
    const stale = await page("One", false);
    const a = await page("One", true);
    await btn(a, "Create new");
    await a.locator(".syncCheck input").check();
    const secret = await a.locator("#slate-recovery-key").inputValue();
    await btn(a, "Create encrypted vault");
    await a
      .locator(".syncDialog [role=status]")
      .filter({ hasText: "Sync complete" })
      .waitFor();
    assert.equal(data.revision, 1);
    const firstReads = reads;
    async function attempt(tab, ok = false) {
      await tab.locator("#slate-recovery-key").fill(secret);
      await tab.locator(".syncSubmit").click();
      await tab
        .locator(".syncDialog [role=status],.syncDialog [role=alert]")
        .filter({
          hasText: ok ? /Sync complete/ : /changed outside this window/,
        })
        .first()
        .waitFor();
    }
    await attempt(stale);
    assert.equal(
      reads,
      firstReads,
      "The stale tab reached the snapshot service",
    );
    assert.equal(writes, 1, "A stale directory caused an upload");
    const { open, deriveKeys } = await import("./crypto.ts");
    const snap = await open(
      await deriveKeys(secret),
      data.revision,
      "snapshot",
      data.payload,
    );
    assert.deepEqual(snap.files, { "Test.md": "Hello, this should arrive." });
    assert.deepEqual(snap.deleted, {});
    const fresh = await page("One");
    await attempt(fresh, true);
    assert.equal(reads, firstReads + 1);
    assert.equal(writes, 1);
    console.log(
      "PASS stale tab refused before publication, checkpoint and remote note intact, fresh tab converges",
    );
    const receiver = await page("Receiver", false, true);
    await attempt(receiver);
    const files = await receiver.evaluate(async () => {
      const folder = await window.showDirectoryPicker();
      const files = {};
      for await (const [key, handle] of folder.entries())
        files[key] = await (await handle.getFile()).text();
      return files;
    });
    assert.deepEqual(files, { "External.md": "external" });
    assert.equal(writes, 1);
    assert.deepEqual(errors, []);
    console.log(
      "PASS file created during download detected before local application",
    );
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
