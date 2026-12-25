// Two isolated browser profiles, fake sessions, and a loopback ciphertext store.
import { createServer } from "node:http";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import chromiumBin from "@sparticuz/chromium";
import { zipSync, strToU8 } from "fflate";

import { fakeS3, fakeVectors, fakeSign, storageRequest } from "./fakes.mjs";

const page = readFileSync("bundle/client.html", "utf8");
Object.assign(process.env, {
  VAULT_BUCKET: "kettle-test-only",
  VECTOR_BUCKET: "kettle-test-vectors",
  AWS_REGION: "ap-southeast-2",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  AWS_EC2_METADATA_DISABLED: "true",
  AI_SECRET: "test-secret",
  ALLOWED_ACCOUNTS: "a".repeat(64) + ":" + createHash("sha256").update("alice").digest("hex"),
});
let useClients, notesRequest, chatStream;
// Per-note storage runs the real Lambda handlers over an in-memory bucket.
const bucket = fakeS3();
const users = new Map(),
  objects = new Map();
const server = createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const account = req.headers.cookie?.match(/test=([a-f0-9]{64})/)?.[1];
  const path = url.pathname;
  const reply = (status, json) => {
    res.writeHead(status, {
      "content-type": "application/json",
      "x-slate-sync": "1",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(json));
  };
  if (path === "/notes-sw.js") {
    res.setHeader("content-type", "text/javascript");
    return res.end(readFileSync("notes-sw.js"));
  }
  if (path.startsWith("/s3/")) {
    const target = new URL(url);
    target.pathname = path.slice(3);
    const chunks = [];
    for await (const data of req) chunks.push(data);
    const r = storageRequest(bucket, req.method, target, req.headers, Buffer.concat(chunks));
    res.writeHead(r.status, { "access-control-allow-origin": "*" });
    return res.end(r.body);
  }
  if (path.startsWith("/mock/")) {
    const id = path.slice(6);
    const stored = objects.get(id);
    if (req.method === "GET") {
      if (!stored || req.headers["if-match"] !== stored.tag)
        return reply(412, {});
      return res.end(stored.blob);
    }
    if (
      stored
        ? req.headers["if-match"] !== stored.tag
        : req.headers["if-none-match"] !== "*"
    )
      return reply(412, {});
    let blob = "";
    for await (const data of req) blob += data;
    assert(!blob.includes("Private"));
    objects.set(id, {
      blob,
      revision: (stored?.revision || 0) + 1,
      tag: '"' + randomBytes(6).toString("hex") + '"',
    });
    return res.end();
  }
  // Stands in for the chat function URL: token auth, no cookies.
  if (path === "/chat") {
    let body = "";
    for await (const part of req) body += part;
    return chatStream(
      { requestContext: { http: { method: req.method } }, headers: req.headers, body },
      null,
      (_out, meta) => {
        res.writeHead(meta.statusCode, meta.headers);
        return { write: (chunk) => res.write(chunk), end: () => res.end() };
      },
    );
  }
  if (!account) return reply(401, {});
  if (path === "/") {
    res.writeHead(200, {
      "content-type": "text/html",
      "x-kettle-account": account,
      "cache-control": "private, no-store",
    });
    return res.end(
      page
        .replace(
          "<head>",
          '<head><meta name="slate-site" content="accounts"><meta name="fillament-ai" content="1"><meta name="slate-account" content="' +
            account +
            '"><meta name="kettle-s3" content="' +
            origin +
            '">',
        )
        .replace("connect-src blob:", "connect-src 'self' blob:")
        .replace("worker-src blob:", "worker-src 'self' blob:"),
    );
  }
  if (path === "/v1/session")
    return reply(200, {
      account,
      email: "test@example.invalid",
      signedIn: true,
    });
  if (
    account !== req.headers["x-slate-account"] ||
    req.headers.origin !== origin
  )
    return reply(403, {});
  if (path === "/v1/notes-key") {
    if (!users.has(account))
      users.set(account, randomBytes(32).toString("base64url"));
    return reply(200, { account, secret: users.get(account) });
  }
  if (path === "/auth/logout") {
    res.setHeader("set-cookie", "test=; Max-Age=0; Path=/");
    return reply(200, { location: origin + "/auth/login" });
  }
  let body = "";
  for await (const part of req) body += part;
  if (path.startsWith("/v2/")) {
    const r = await notesRequest(path, account, JSON.parse(body || "{}"));
    res.writeHead(r.statusCode, r.headers);
    return res.end(r.body);
  }
  if (path !== "/v1/vault") return reply(404, {});
  const input = JSON.parse(body);
  const key = account + "/" + input.id;
  const stored = objects.get(key);
  const revision = stored?.revision || 0;
  if (input.action === "check") return reply(200, { revision });
  const write = input.action === "write";
  if (write && input.revision !== revision) return reply(409, {});
  if (!write && !stored) return reply(404, {});
  return reply(200, {
    revision: revision + Number(write),
    url: origin + "/mock/" + key,
    condition: stored ? { "If-Match": stored.tag } : { "If-None-Match": "*" },
  });
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
Object.assign(process.env, { APP_ORIGIN: origin, CHAT_URL: origin + "/chat" });
process.chdir("bundle");
({ useClients, notesRequest, chatStream } = await import("./bundle/index.cjs"));
process.chdir("..");
// Scripted model: edits a note through the same tools Claude gets on Bedrock.
const usage = { input_tokens: 1200, output_tokens: 80 };
const script = [
  {
    stop_reason: "tool_use",
    usage,
    content: [{ type: "tool_use", id: "t1", name: "edit_note", input: { path: "Private.md", old_text: "Alice only", new_text: "Alice and Bob" } }],
  },
  { stop_reason: "end_turn", usage, content: [{ type: "text", text: "Updated [[Private]]." }] },
];
const claude = {
  beta: {
    messages: {
      stream() {
        const message = script.shift();
        const listeners = [];
        return {
          on(event, fn) {
            if (event === "text") listeners.push(fn);
            return this;
          },
          async finalMessage() {
            for (const b of message.content) if (b.type === "text") listeners.forEach((fn) => fn(b.text));
            return message;
          },
        };
      },
    },
  },
};
useClients({ s3: bucket, vectors: fakeVectors(), sign: fakeSign(origin + "/s3"), ai: claude });
const browser = await chromium.launch({
  executablePath: await chromiumBin.executablePath(),
  args: ["--no-sandbox"],
});
const errors = [];
const id = createHash("sha256").update("alice").digest("hex");
const login = (p, account) =>
  p.context().addCookies([{ url: origin, name: "test", value: account }]);
const status = (p, text) =>
  p
    .locator(".notes-sync-status")
    .filter({ hasText: text })
    .waitFor({ state: "attached" });
const click = (p, name) =>
  p.getByRole("button", { name, exact: true }).first().click();
// Account tools live in Settings → Account; there is no sync dialog to open.
async function offlineLaunch(p) {
  await click(p, "Settings");
  await p.getByRole("button", { name: "Account" }).first().click();
  await click(p, "Enable offline launch");
  await p.getByRole("button", { name: "Turn off offline launch" }).waitFor();
  await p.keyboard.press("Escape");
}
async function device() {
  const p = await browser.newPage({ viewport: { width: 1320, height: 880 } });
  p.setDefaultTimeout(9000);
  p.on("pageerror", (e) => {
    errors.push(e.message);
    console.error(e.message);
  });
  await login(p, id);
  await p.goto(origin + "/?sample=1#harbour");
  await status(p, "Synced");
  return p;
}
async function files(p, folder = "Account notes") {
  return p.evaluate(async (folder) => {
    const root = await navigator.storage.getDirectory();
    const account = document.querySelector(
      'meta[name="slate-account"]',
    ).content;
    const dir = await (
      await root.getDirectoryHandle("account-" + account)
    ).getDirectoryHandle(folder);
    const out = {};
    async function visit(d, prefix) {
      for await (const item of d.values()) {
        if (item.kind === "directory")
          await visit(item, prefix + item.name + "/");
        else out[prefix + item.name] = await (await item.getFile()).text();
      }
    }
    await visit(dir, "");
    return out;
  }, folder);
}
const fixture = (name, text) => ({
  name,
  mimeType: "application/octet-stream",
  buffer: Buffer.from(text),
});
async function create(p, title) {
  await click(p, "Write new note");
  await p.getByPlaceholder("Name or folder/name").fill(title);
  await p.getByPlaceholder("Name or folder/name").press("Enter");
  await p.locator(".cm-content").first().waitFor();
}
async function type(p, text) {
  const editor = p.locator(".cm-content").first();
  await editor.click();
  await p.keyboard.press("Control+End");
  await p.keyboard.insertText(text);
  await p.waitForTimeout(200);
}
try {
  const a = await device();
  assert.deepEqual(await files(a), {});
  if (process.env.KETTLE_SCREENSHOTS)
    await a.screenshot({ path: "../empty-notes.png" });
  await create(a, "Private");
  await type(a, "Alice only");
  await status(a, "Synced");
  assert.equal((await files(a))["Private.md"], "Alice only");
  await click(a, "Import files");
  const picker = a.getByLabel("Choose files to import");
  await picker.setInputFiles(
    fixture("bad.zip", zipSync({ "../escape.md": strToU8("Blocked") })),
  );
  await a.getByText(/Unsafe archive path/).waitFor();
  assert.equal(Object.keys(await files(a)).length, 1);
  await picker.setInputFiles([
    fixture("Private.txt", "Duplicate"),
    fixture(
      "archive.zip",
      zipSync({
        "Research/Paper.markdown": strToU8("Research data"),
        "Research/Document.pdf": strToU8("%PDF-1.5\n%%EOF"),
        ".hidden.md": strToU8("skip"),
      }),
    ),
  ]);
  if (process.env.KETTLE_SCREENSHOTS) {
    await a.getByText("Import 3 files").waitFor();
    await a.screenshot({ path: "../import-notes.png" });
  }
  await click(a, "Import 3 files");
  await status(a, "Synced");
  const first = await files(a);
  assert.deepEqual(first, {
    "Private.md": "Alice only",
    "Private (2).md": "Duplicate",
    "Research/Paper.md": "Research data",
    "Research/Document.pdf": "%PDF-1.5\n%%EOF",
  });
  await a
    .getByLabel("Attach a file to this note")
    .setInputFiles(fixture("Receipt.pdf", "%PDF-1.5\n%%EOF"));
  await a.waitForFunction(() =>
    document.querySelector(".cm-content")?.textContent.includes("Receipt.pdf"),
  );
  await status(a, "Synced");
  first["Attachments/Receipt.pdf"] = "%PDF-1.5\n%%EOF";
  first["Private (2).md"] = (await files(a))["Private (2).md"];
  assert(first["Private (2).md"].includes("Receipt.pdf"));
  await click(a, "Import files");
  await a.getByLabel("Choose folder to import").evaluate((input) => {
    const dt = new DataTransfer();
    const file = new File(["Directory"], "Nested.md");
    Object.defineProperty(file, "webkitRelativePath", {
      value: "Folder/Child/Nested.md",
    });
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await click(a, "Import 1 file");
  await status(a, "Synced");
  first["Folder/Child/Nested.md"] = "Directory";
  assert.deepEqual(await files(a), first);
  const stored = [...bucket.objects.keys()];
  assert(stored.includes("v2/" + id + "/manifest.json"));
  assert(
    [...bucket.objects.values()].some((o) => o.body.toString() === "Alice only"),
    "notes are stored per file and readable by the service",
  );
  assert.equal(objects.size, 0, "no legacy snapshot is written");
  const b = await device();
  assert.deepEqual(await files(b), first);
  console.log(
    "PASS blank account, create, safe ZIP, duplicate file, PDF and second-device pull",
  );
  await click(b, "AI chat");
  const chat = b.locator(".slate-chat");
  // The full chat, with the bot character, uses Claude for synced notes.
  await chat.locator(".sc-mascot").waitFor();
  const box = chat.locator("textarea");
  await box.fill("Add Bob to the private note");
  await box.press("Enter");
  await chat.getByText("Updated [[Private]].").waitFor();
  await chat.locator(".sc-edit").filter({ hasText: "Private.md" }).waitFor();
  for (let i = 0; (await files(b))["Private.md"] !== "Alice and Bob"; i++) {
    assert(i < 50, "the edit syncs back to the open device");
    await b.waitForTimeout(300);
  }
  await chat.getByText(/^Claude · \$0\.\d\d of \$20\.00 this month$/).waitFor();
  await click(b, "Close chat");
  await click(b, "Settings");
  await b.getByRole("button", { name: "Usage & limits" }).first().click();
  await b.getByText("AI budget this month").waitFor();
  await b.getByText("1 of 200", { exact: true }).waitFor();
  await b.getByText(/^6 of 50,000$/).waitFor();
  if (process.env.KETTLE_SCREENSHOTS) await b.screenshot({ path: "../usage-limits.png" });
  await b.keyboard.press("Escape");
  first["Private.md"] = "Alice and Bob";
  console.log("PASS Claude edits notes directly, edits sync back, usage shows in Settings");
  await offlineLaunch(b);
  await b.context().setOffline(true);
  await b.goto(origin + "/");
  await status(b, "Offline");
  assert.deepEqual(await files(b), first);
  console.log("PASS trusted offline launch and local files");
  await type(b, " offline");
  const edited = await files(b);
  const active = Object.keys(edited).find((k) =>
    edited[k].includes(" offline"),
  );
  assert(active);
  await b.context().setOffline(false);
  await status(b, "Synced");
  await a.reload();
  await status(a, "Synced");
  assert.deepEqual(await files(a), edited);
  console.log("PASS offline save, reconnect, automatic sync and reload");
  for (const device of [a, b]) {
    await click(device, "Write new note");
    await device.getByPlaceholder("Name or folder/name").fill("Private");
    await device.getByPlaceholder("Name or folder/name").press("Enter");
    await device.locator(".cm-content").first().waitFor();
  }
  await a.context().setOffline(true);
  await b.context().setOffline(true);
  await type(a, " left");
  await type(b, " right");
  await a.context().setOffline(false);
  await status(a, "Synced");
  await b.context().setOffline(false);
  await status(b, "Review conflict copies");
  const both = Object.values(await files(b));
  assert(
    both.some((s) => s.includes(" left")) &&
      both.some((s) => s.includes(" right")),
  );
  console.log("PASS simultaneous offline edits preserve both versions");
  // My notes is the only vault: no on-device or folder vaults are offered.
  await click(a, "Switch vault");
  await a.getByRole("menuitem").first().waitFor();
  for (const name of ["On this device", "Open folder as vault", "Use device vault"])
    assert.equal(await a.getByRole("menuitem", { name, exact: true }).count(), 0);
  await a.keyboard.press("Escape");
  await a.reload();
  await status(a, "Synced");
  await offlineLaunch(a);
  await login(a, "b".repeat(64));
  await a.reload();
  await status(a, "Synced");
  assert.deepEqual(await files(a), {});
  assert(!(await a.locator("body").innerText()).includes("Private"));
  assert.equal(users.size, 2);
  assert.equal(
    await a.evaluate(
      async () => !!(await caches.match("/", { cacheName: "kettle-shell-v1" })),
    ),
    false,
  );
  await a.setViewportSize({ width: 390, height: 844 });
  await a.reload();
  await a
    .locator(".notes-start")
    .getByRole("button", { name: "Import files" })
    .click();
  await a
    .getByLabel("Choose files to import")
    .setInputFiles(fixture("large.md", Buffer.alloc(12 * 1024 * 1024, 65)));
  await click(a, "Import 1 file");
  await a.getByRole("alert").filter({ hasText: "12 MiB" }).waitFor();
  assert.deepEqual(await files(a), {});
  await a
    .getByLabel("Choose files to import")
    .setInputFiles(fixture("Phone.txt", "From phone"));
  await click(a, "Import 1 file");
  await a.locator(".cm-content").first().waitFor();
  assert.deepEqual(await files(a), { "Phone.md": "From phone" });
  if (process.env.KETTLE_SCREENSHOTS)
    await a.screenshot({ path: "../mobile-notes.png" });
  assert.deepEqual(errors, []);
  console.log(
    "PASS no local vaults, and a second account on the same profile",
  );
} catch (e) {
  for (const p of browser.contexts().flatMap((c) => c.pages())) {
    console.error((await p.locator("body").innerText()).slice(0, 650));
    if (process.env.KETTLE_SCREENSHOTS)
      await p.screenshot({ path: "../failed-notes.png" });
  }
  throw e;
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
}
