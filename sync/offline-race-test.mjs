// Exercise the browser UI, OPFS, cryptography, retry loop and hosted Worker.
// Only the identity gateway and object store are simulated. No remote traffic.
import { chromium } from "playwright-core";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import worker from "../hosted/worker.mjs";

const html = (await readFile(process.argv[2] || "dist/index.html", "utf8"))
  .replace("<head>", '<head><meta name="slate-site" content="private">')
  .replace("connect-src blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat;", "connect-src 'self' blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat;");
const origin = "https://offline-test.invalid";
const browser = await chromium.launch({
  executablePath:
    process.env.CHROME ||
    (await (await import("@sparticuz/chromium")).default.executablePath()),
  args: ["--no-sandbox"],
});
const errors = [],
  rows = new Map();
let writes = 0,
  collisions = 0,
  barrier;
const env = {
  VAULTS: {
    get: (key) => rows.get(key) ?? null,
    async head(key) {
      const old = rows.get(key) ?? null;
      // Block both concurrent writes after reading the same revision.
      if (barrier) {
        const gate = barrier;
        if (++gate.arrivals === 2) {
          barrier = null;
          gate.resolve();
        }
        await gate.promise;
      }
      return old;
    },
    put(key, body, { onlyIf, customMetadata }) {
      const old = rows.get(key);
      if (
        old
          ? old.httpEtag !== onlyIf.get("If-Match")
          : onlyIf.get("If-None-Match") !== "*"
      ) {
        ++collisions;
        return null;
      }
      const row = { body, customMetadata, httpEtag: '"' + ++writes + '"' };
      rows.set(key, row);
      return row;
    },
  },
};
const btn = (p, name) =>
  p.getByRole("button", { name, exact: true }).first().click();
async function showSync(p) {
  await btn(p, "Settings");
  await btn(p, "Sync");
  await btn(p, "Encrypted sync");
  await p.locator("#slate-recovery-key").waitFor();
}
async function submit(p, message = /Sync complete/) {
  await p.locator(".syncSubmit").click();
  await p
    .locator(".syncDialog [role=status],.syncDialog [role=alert]")
    .filter({ hasText: message })
    .first()
    .waitFor();
}
async function client(seed) {
  const p = await browser.newPage({
    viewport: { width: 1270, height: 800 },
    serviceWorkers: "block",
  });
  p.setDefaultTimeout(9500);
  p.on("pageerror", (e) => errors.push(e.message));
  const session = { p, user: "first", dropAck: false, vaultRequests: 0 };
  await p.route("**/*", async (route) => {
    const req = route.request(),
      target = new URL(req.url());
    if (target.origin !== origin) return route.abort();
    if (target.pathname === "/")
      return route.fulfill({ contentType: "text/html", body: html });
    if (!target.pathname.startsWith("/v1/")) return route.abort();
    if (target.pathname.startsWith("/v1/vaults/")) session.vaultRequests++;
    const headers = new Headers(req.headers());
    headers.delete("oai-authenticated-user-id");
    if (session.user) headers.set("oai-authenticated-user-id", session.user);
    const response = await worker.fetch(
      new Request(req.url(), {
        headers,
        method: req.method(),
        body: req.postDataBuffer(),
      }),
      env,
    );
    if (session.dropAck && req.method() === "PUT" && response.ok) {
      session.dropAck = false;
      return route.abort("connectionreset");
    }
    return route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: await response.text(),
    });
  });
  await p.goto(origin);
  await p.evaluate(async (seed) => {
    const folder = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("Journal", { create: true });
    window.showDirectoryPicker = async () => folder;
    if (seed) {
      const file = await folder.getFileHandle("Shared.md", { create: true });
      const stream = await file.createWritable();
      await stream.write("Starting point");
      await stream.close();
    }
  }, seed);
  await btn(p, "Settings");
  await btn(p, "Files & links");
  await btn(p, "Open folder as vault");
  await p
    .locator('[aria-label="Switch vault"]')
    .filter({ hasText: "Journal" })
    .waitFor();
  await showSync(p);
  return session;
}
async function files(p) {
  return p.evaluate(async () => {
    const dir = await window.showDirectoryPicker(),
      result = {};
    for await (const [name, file] of dir.entries())
      if (file.kind === "file")
        result[name] = await (await file.getFile()).text();
    return result;
  });
}
async function edit(p, value) {
  await btn(p, "Close sync");
  await p.locator('.left .file[title="Shared.md"]').click();
  await p.locator(".note .cm-content").first().click();
  await p.keyboard.press("Control+a");
  await p.keyboard.insertText(value);
  await p.waitForFunction(async (text) => {
    const dir = await window.showDirectoryPicker();
    return (
      (await (
        await (await dir.getFileHandle("Shared.md")).getFile()
      ).text()) === text
    );
  }, value);
  await showSync(p);
}

try {
  const a = await client(true),
    b = await client(false);
  await btn(a.p, "Create new");
  await a.p.locator(".syncCheck input").check();
  const secret = await a.p.locator("#slate-recovery-key").inputValue();
  await submit(a.p);
  await b.p.locator("#slate-recovery-key").fill(secret);
  await submit(b.p);
  assert.deepEqual(await files(b.p), { "Shared.md": "Starting point" });
  for (const device of [a, b]) await device.p.context().setOffline(true);
  const edits = ["First client’s offline edit", "Second client’s offline edit"];
  await Promise.all([edit(a.p, edits[0]), edit(b.p, edits[1])]);
  assert.equal(writes, 1);
  for (const device of [a, b]) await device.p.context().setOffline(false);
  barrier = { ...Promise.withResolvers(), arrivals: 0 };
  await Promise.all([submit(a.p), submit(b.p)]);
  assert.equal(collisions, 1);
  assert.equal(writes, 3);
  await Promise.all([submit(a.p), submit(b.p)]);
  const merged = await files(a.p);
  assert.deepEqual(merged, await files(b.p));
  assert.deepEqual(Object.values(merged).sort(), edits);
  assert.equal(
    Object.keys(merged).filter((k) => k.includes("(conflict ")).length,
    1,
  );
  assert.equal(writes, 3);
  console.log(
    "PASS OPFS clients edited offline, reconnected together, hit a conditional write conflict and converged without losing either edit",
  );

  const firstReads = a.vaultRequests;
  a.user = "";
  await submit(a.p, /sign-in expired/i);
  assert.equal(a.vaultRequests, firstReads);
  a.user = "second";
  await submit(a.p, /moved backwards|different.*account|account.*changed/i);
  assert.equal(rows.size, 1);
  assert.equal(writes, 3);
  assert.deepEqual(await files(a.p), merged);
  a.user = "first";
  await edit(a.p, "Saved despite lost acknowledgement");
  a.dropAck = true;
  await submit(a.p, /could not be reached/);
  assert.equal(writes, 4);
  await submit(a.p);
  await submit(b.p);
  assert.equal(writes, 4);
  assert.deepEqual(await files(a.p), await files(b.p));
  assert.equal(
    (await files(b.p))["Shared.md"],
    "Saved despite lost acknowledgement",
  );
  const storage = JSON.stringify([...rows]);
  for (const value of [
    secret,
    ...edits,
    ...Object.keys(merged),
    "Saved despite lost acknowledgement",
  ])
    assert(!storage.includes(value));
  assert.deepEqual(errors, []);
  console.log(
    "PASS expired and mismatched account rejected, lost acknowledgement recovered without duplicate upload, ciphertext-only object store",
  );
} finally {
  if (barrier) barrier.resolve();
  await browser.close();
}
