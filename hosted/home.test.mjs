import assert from "node:assert/strict";
import { test, after } from "node:test";
import {
  mkdtempSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  readFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

// Build with the real client if present, or a small editor fixture in a source checkout.
// The temporary directory needs neither hosting credentials nor a live bucket.
const dir = mkdtempSync(join(tmpdir(), "kettle-web-"));
after(() => rmSync(dir, { recursive: true, force: true }));
const here = (name) => new URL(name, import.meta.url);
for (const file of ["sw.js", "worker.mjs", "slate.svg"])
  copyFileSync(here(file), join(dir, file));
mkdirSync(join(dir, ".openai"));
writeFileSync(join(dir, ".openai/hosting.json"), "{}");
writeFileSync(join(dir, "package.json"), '{"type":"module"}');
if (existsSync(here("client.html")))
  copyFileSync(here("client.html"), join(dir, "client.html"));
else
  writeFileSync(
    join(dir, "client.html"),
    `<html><head><meta content="connect-src blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat; worker-src blob:"></head></html>`,
  );
execFileSync(process.execPath, [join(import.meta.dirname, "build.mjs")], {
  cwd: dir,
});
const { default: worker } = await import(
  pathToFileURL(join(dir, "dist/server/index.js"))
);
const origin = "https://kettle.invalid";
const get = (path, method = "GET") =>
  worker.fetch(new Request(origin + path, { method }), {});

test("public pages, links and icons resolve without opening a notebook", async () => {
  for (const path of ["/", "/privacy", "/help"]) {
    const response = await get(path);
    assert.equal(response.status, 200);
    assert.match(
      response.headers.get("Content-Security-Policy"),
      /script-src 'self'/,
    );
    const html = await response.text();
    assert.ok(html.includes('href="/app"'));
    assert.ok(!html.includes("slate-site") && !html.includes("{{"));
    for (const [, target] of html.matchAll(/(?:href|src)="(\/[^"#]*)/g)) {
      assert.equal((await get(target, "HEAD")).status, 200, target);
    }
    for (const [, id] of html.matchAll(/<use href="#([^"]+)"/g))
      assert.ok(html.includes('id="' + id + '"'), id);
  }
});

test("editor routes and installed app identity survive the homepage change", async () => {
  const manifest = await (await get("/manifest.webmanifest")).json();
  assert.equal(manifest.id, "/");
  assert.equal(manifest.start_url, "/app");
  const original = await (await get("/app")).text();
  assert.ok(original.includes("slate-site"));
  for (const path of ["/app/", "/?sample=1", "/app?sample=1#harbour"]) {
    assert.ok((await (await get(path)).text()) === original, path);
  }
});

test("self-hosted images and fonts survive embedding byte for byte", async () => {
  for (const file of ["inter.woff2", "coast.webp", "kettle.webp"]) {
    const result = await get("/home/" + file);
    assert.equal(
      result.headers.get("Content-Type"),
      file.endsWith(".webp") ? "image/webp" : "font/woff2",
    );
    assert.ok(
      Buffer.from(await result.arrayBuffer()).equals(
        readFileSync(here("home/" + file)),
      ),
    );
    assert.equal((await get("/home/" + file, "HEAD")).body, null);
  }
});

test("static pages do not replace the sync API or unknown URLs", async () => {
  for (const path of ["/v1/session", "/v1/vaults/" + "a".repeat(43)])
    assert.equal((await get(path)).status, 401);
  assert.equal((await get("/missing")).status, 404);
  assert.equal((await get("/privacy", "POST")).status, 405);
});

test("offline startup uses the editor and leaves sync and help requests alone", async () => {
  const events = {},
    store = new Map();
  const self = {
    location: { origin },
    addEventListener: (type, fn) => (events[type] = fn),
    skipWaiting() {},
  };
  const cache = {
    put: (path, resp) => store.set(path, resp),
    match: (path) => store.get(path)?.clone(),
  };
  runInNewContext(await (await get("/sw.js")).text(), {
    self,
    URL,
    Response,
    caches: { open: async () => cache },
    fetch: (path) =>
      typeof path === "string" ? get(path) : Promise.reject(Error("offline")),
  });
  let pending;
  events.install({ waitUntil: (p) => (pending = p) });
  await pending;
  assert.ok(store.has("/app") && !store.has("/"));
  for (const path of [
    "/",
    "/app",
    "/app/",
    "/app?sample=1",
    "/help",
    "/v1/session",
  ]) {
    pending = undefined;
    events.fetch({
      request: new Request(origin + path),
      respondWith: (p) => (pending = p),
    });
    if (path === "/help" || path.startsWith("/v1"))
      assert.equal(pending, undefined);
    else assert.ok((await (await pending).text()).includes("slate-site"));
  }
});
