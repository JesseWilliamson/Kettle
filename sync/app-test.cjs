// Execute after npm run build. Playwright intercepts all requests from two
// isolated browser profiles. No user folders or remote services are accessed.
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
    async function page(name, first) {
      const p = await b.newPage({
        viewport: { width: 1300, height: 900 },
        serviceWorkers: "block",
      });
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
          if (r.request().method() === "GET")
            return data ? reply(200, data) : reply(404, {});
          const { payload, revision } = r.request().postDataJSON();
          data = { payload, revision: revision + 1 };
          return reply(200, { revision: data.revision });
        }
        return r.abort();
      });
      await p.goto("https://fixture.invalid/");
      await p.evaluate(
        async ({ name, first }) => {
          const dir = await (
            await navigator.storage.getDirectory()
          ).getDirectoryHandle(name, { create: true });
          if (first) {
            const file = await dir.getFileHandle("Test.md", { create: true });
            const w = await file.createWritable();
            await w.write("Hello, this should arrive.");
            await w.close();
            const pdf = await dir.getFileHandle("Test.pdf", { create: true }),
              wp = await pdf.createWritable();
            await wp.write("%PDF-1.5\n%%EOF");
            await wp.close();
          }
          window.showDirectoryPicker = async () => dir;
        },
        { name, first },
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
    const a = await page("One", true);
    await btn(a, "Create new");
    await a.locator(".syncCheck input").check();
    const secret = await a.locator("#slate-recovery-key").inputValue();
    await btn(a, "Create encrypted vault");
    await a
      .locator(".syncDialog [role=status]")
      .filter({ hasText: "Sync complete" })
      .waitFor();
    assert(data);
    const d = await page("Two", false);
    await d.locator("#slate-recovery-key").fill(secret);
    await btn(d, "Join and sync");
    await d
      .locator(".syncDialog [role=status]")
      .filter({ hasText: "Sync complete" })
      .waitFor();
    const got = await d.evaluate(async () => {
      const dir = await window.showDirectoryPicker();
      return await Promise.all(
        ["Test.md", "Test.pdf"].map(async (n) =>
          (await (await dir.getFileHandle(n)).getFile()).text(),
        ),
      );
    });
    assert.deepEqual(got, ["Hello, this should arrive.", "%PDF-1.5\n%%EOF"]);
    assert.deepEqual(errors, []);
    console.log("PASS two-client hosted UI sync via OPFS and mock network");
  } finally {
    await b.close();
  }
})();
