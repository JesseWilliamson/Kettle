// Lazily loaded libraries end to end: built, packed, served by the handler and
// loaded in a browser under the page's own content policy.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { build } from "esbuild";
import { buildLibraries } from "../lazy/build.mjs";
import { allowLibraries, lazyFiles, packLibraries } from "./lazy.mjs";

const here = new URL(".", import.meta.url).pathname;
const origin = "https://test.invalid";
Object.assign(process.env, {
  APP_ORIGIN: origin,
  SITE_DOMAIN: "fillament.xyz",
  VAULT_BUCKET: "kettle-test-only",
  AWS_REGION: "ap-southeast-2",
  AWS_EC2_METADATA_DISABLED: "true",
  NEON_AUTH_URL: "https://auth.example.invalid/neondb/auth",
});
const tmp = mkdtempSync(join(tmpdir(), "lazy-test-"));
const client = readFileSync(join(here, "bundle/client.html"), "utf8");
let handler, manifest;
const get = (path, headers = {}, domainName) =>
  handler({ rawPath: path, requestContext: { domainName, http: { method: "GET" } }, headers });

before(async () => {
  const write = (path, text) => {
    mkdirSync(dirname(join(tmp, path)), { recursive: true });
    writeFileSync(join(tmp, path), text);
  };
  write("src/probe/index.ts", 'import "./probe.css";\nexport const hello = async (who: string) => (await import("./later")).greet(who);\n');
  write("src/probe/later.ts", "export const greet = (who: string) => `Hello ${who}`;\n");
  write("src/probe/probe.css", '@font-face { font-family: Probe; src: url("./probe.woff2") format("woff2"); }\n.probe { color: rgb(1, 2, 3); font-family: Probe; }\n');
  writeFileSync(join(tmp, "src/probe/probe.woff2"), readFileSync(join(here, "../node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2")));
  manifest = await buildLibraries({ from: join(tmp, "src"), to: join(tmp, "built") });
  // The Lambda's folder, with this library packed into it.
  for (const f of ["client.html", "login.html", "notes-sw.js"]) writeFileSync(join(tmp, f), readFileSync(join(here, "bundle", f)));
  for (const { name, body } of packLibraries(join(tmp, "built"))) {
    mkdirSync(dirname(join(tmp, "lazy", name)), { recursive: true });
    writeFileSync(join(tmp, "lazy", name), body);
  }
  process.chdir(tmp);
  ({ handler } = await import("./bundle/index.cjs"));
});
after(() => {
  process.chdir(here);
  rmSync(tmp, { recursive: true, force: true });
});

test("A library builds to one script, its CSS and its fonts, with hashed names", () => {
  assert.match(manifest.probe.js, /^probe\/probe-[\w-]{8}\.js$/);
  assert.equal(manifest.probe.css.length, 1);
  const names = packLibraries(join(tmp, "built")).map((f) => f.name).sort();
  assert.equal(names.length, 4);
  assert(names.includes("manifest.json"));
  assert(names.includes(manifest.probe.js + ".br"));
  assert(names.some((n) => /^probe\/probe-[\w-]{8}\.woff2$/.test(n)));
});

test("The server sends hashed files to keep, compressed, and only files it has", async () => {
  const js = await get("/lazy/" + manifest.probe.js, { "accept-encoding": "gzip, br" });
  assert.equal(js.statusCode, 200);
  assert.equal(js.headers["content-type"], "text/javascript; charset=utf-8");
  assert.equal(js.headers["cache-control"], "public, max-age=31536000, immutable");
  assert.equal(js.headers["content-encoding"], "br");
  const plain = readFileSync(join(tmp, "built", manifest.probe.js));
  assert.deepEqual(brotliDecompressSync(Buffer.from(js.body, "base64")), plain);
  const zipped = await get("/lazy/" + manifest.probe.js, {});
  assert.equal(zipped.headers["content-encoding"], "gzip");
  assert.deepEqual(gunzipSync(Buffer.from(zipped.body, "base64")), plain);
  const list = await get("/lazy/manifest.json");
  assert.equal(list.headers["cache-control"], "no-store");
  assert.deepEqual(JSON.parse(Buffer.from(list.body, "base64")), manifest);
  for (const path of ["/lazy/", "/lazy/probe/missing.js", "/lazy/../client.html", "/lazy/probe/../../client.html", "/lazy/%2e%2e/client.html", "/lazy/probe/.hidden.js", "/lazy/" + manifest.probe.js + ".br"])
    assert.equal((await get(path)).statusCode, 404, path);
  assert.equal((await get("/lazy/manifest.json", { origin: "https://evil.example" })).statusCode, 403);
  // The staging password covers these files too.
  process.env.SITE_PASSWORD_HASH = "0".repeat(64);
  assert.equal((await get("/lazy/manifest.json")).statusCode, 401);
  delete process.env.SITE_PASSWORD_HASH;
  // An unpacked build is served as it is, for local development.
  const raw = lazyFiles(join(tmp, "built"))("/lazy/" + manifest.probe.js, {});
  assert.equal(raw.headers["content-encoding"], undefined);
  assert.deepEqual(raw.body, plain);
});

test("The page may load libraries from /lazy/ on its own origin and nowhere else", () => {
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(allowLibraries(client, origin))[1];
  assert.match(policy, /script-src 'unsafe-inline' https:\/\/test\.invalid\/lazy\/;/);
  assert.match(policy, /style-src 'unsafe-inline' https:\/\/test\.invalid\/lazy\/;/);
  assert.match(policy, /font-src https:\/\/test\.invalid\/lazy\/ data:;/);
});

test("The browser loads one on demand, and again after a failure", async () => {
  const { outputFiles } = await build({
    stdin: { contents: 'import { loadLibrary } from "../ui/app/lazy"; window.loadLibrary = loadLibrary;', resolveDir: here },
    bundle: true,
    format: "iife",
    write: false,
  });
  const policy = /<meta http-equiv="Content-Security-Policy"[^>]*>/.exec(allowLibraries(client, origin))[0].replace("connect-src blob:", "connect-src 'self' blob:");
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: await (await import("@sparticuz/chromium")).default.executablePath(), args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const asked = [];
    let down = null;
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/")
        return route.fulfill({ contentType: "text/html", body: "<!doctype html><head>" + policy + "</head><p class=probe>x</p><script>" + outputFiles[0].text + "</script>" });
      asked.push(url.pathname);
      if (url.origin !== origin || down?.test(url.pathname)) return route.abort();
      const r = await get(url.pathname, { "accept-encoding": "gzip" });
      const body = Buffer.from(r.body, r.isBase64Encoded ? "base64" : "utf8");
      const { "content-encoding": encoding, ...headers } = r.headers;
      return route.fulfill({ status: r.statusCode, headers, body: encoding ? gunzipSync(body) : body });
    });
    await page.goto(origin);
    const load = () => page.evaluate(() => window.loadLibrary("probe").then((m) => m.hello("you"), (e) => "failed: " + e.message));
    assert.deepEqual(asked, []);
    for (down of [/manifest/, /\.css$/, /\.js$/]) assert.match(await load(), /^failed/);
    down = null;
    assert.equal(await load(), "Hello you");
    assert.equal(await page.locator(".probe").evaluate((el) => getComputedStyle(el).color), "rgb(1, 2, 3)");
    assert.equal(await page.evaluate(() => document.fonts.load("16px Probe").then((f) => f.length)), 1);
    const before = asked.length;
    assert.equal(await load(), "Hello you");
    assert.equal(asked.length, before);
    assert.match(await page.evaluate(() => window.loadLibrary("nothing").catch((e) => e.message)), /No library called nothing/);
    // Any other script address is refused by the policy.
    assert.match(await page.evaluate((o) => import(o + "/elsewhere.js").then(() => "ran", () => "refused"), origin), /refused/);
  } finally {
    await browser.close();
  }
});
