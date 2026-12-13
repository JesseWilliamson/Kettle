// No external network. Playwright intercepts every page and API request.
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");
async function bundle() {
  const { build } = await import("vite");
  const entry = path.join(__dirname, "harness.tsx");
  const source = `
 import {createRoot} from 'react-dom/client'
 import {useSync} from './useSync'
 window.files={'Private.md':'synthetic local test body'}
 function App(){
 const sync=useSync({vaultKey:'sample',enabled:true,runExclusive:async task=>task(),collect:async()=>window.files,
 apply:async(next)=>{if(window.fail)throw Error('Simulated interrupted write');window.files=next},onError:()=>{}})
 return <><button disabled={!sync.available} onClick={sync.open}>Open sync</button>{sync.dialog}</>
 }
 createRoot(document.getElementById('root')).render(<App/>)
 `;
  const result = await build({
    configFile: false,
    logLevel: "error",
    define: { "process.env.NODE_ENV": '"production"' },
    esbuild: { jsx: "automatic" },
    plugins: [
      {
        name: "sync-ui-test",
        resolveId(id) {
          if (id === entry) return entry;
        },
        load(id) {
          if (id === entry) return source;
        },
      },
    ],
    build: {
      target: "es2022",
      write: false,
      lib: { entry, name: "SyncTest", formats: ["iife"] },
    },
  });
  return (Array.isArray(result) ? result[0] : result).output.find(
    (x) => x.type === "chunk",
  ).code;
}
(async () => {
  const code = await bundle();
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME ||
      (await (await import("@sparticuz/chromium")).default.executablePath()),
    args: ["--no-sandbox"],
  });
  try {
    const origin = "https://local.invalid";
    const vaults = new Map();
    const errors = [];
    let apiCalls = 0;
    async function page(hosted = true, desktop = false) {
      const p = await browser.newPage({
        viewport: { width: 430, height: 800 },
      });
      p.setDefaultTimeout(4000);
      p.on("pageerror", (e) => errors.push(e.message));
      await p.route("**/*", async (route) => {
        const request = route.request(),
          url = new URL(request.url());
        if (url.origin !== origin) return route.abort();
        if (url.pathname === "/")
          return route.fulfill({
            contentType: "text/html",
            body:
              "<!doctype html><head>" +
              (hosted ? '<meta name="slate-site" content="private">' : "") +
              '</head><body><div id="root"></div></body>',
          });
        apiCalls++;
        const send = (status, data) =>
          route.fulfill({
            status,
            json: data,
            headers: { "X-Slate-Sync": "1" },
          });
        if (url.pathname === "/v1/session")
          return send(200, { signedIn: true });
        assert(/^\/v1\/vaults\/[a-zA-Z0-9_-]{43}$/.test(url.pathname));
        const token = await request.headerValue("X-Slate-Token");
        assert(token && token.length === 43);
        const head = vaults.get(url.pathname);
        if (!head && request.method() === "GET") return send(404, {});
        if (request.method() === "GET") return send(200, head);
        const { payload, revision } = request.postDataJSON();
        if (revision !== (head?.revision || 0)) return send(409, {});
        vaults.set(url.pathname, { revision: revision + 1, payload });
        return send(200, { revision: revision + 1 });
      });
      await p.goto(origin);
      if (desktop)
        await p.evaluate(() => {
          window.slate = {
            syncInfo: async () => ({
              endpoint: "https://local.invalid",
              signedIn: false,
            }),
            syncSignIn: async () => ({
              endpoint: "https://local.invalid",
              signedIn: true,
            }),
            syncTransfer: async ({ method, id, token, body }) => {
              const res = await fetch("/v1/vaults/" + id, {
                method,
                headers: { "X-Slate-Token": token },
                body,
              });
              return { status: res.status, body: await res.text() };
            },
          };
        });
      await p.addScriptTag({ content: code });
      await p.getByText("Open sync").waitFor();
      return p;
    }
    const button = (p, name) => p.getByRole("button", { name, exact: true });
    const offline = await page(false);
    assert(await button(offline, "Open sync").isDisabled());
    const a = await page();
    await button(a, "Open sync").click();
    await button(a, "Create new").click();
    const key = a.locator("#slate-recovery-key"),
      secret = await key.inputValue();
    assert(secret.length === 43);
    assert.equal(await key.getAttribute("type"), "password");
    assert(await button(a, "Create encrypted vault").isDisabled());
    assert.equal(apiCalls, 0);
    await a.getByRole("checkbox").check();
    await button(a, "Create encrypted vault").click();
    await a.getByText(/Sync complete/).waitFor();
    assert.equal(vaults.size, 1);
    const leaked = await a.evaluate(async (secret) => {
      const db = await new Promise((resolve) => {
        const req = indexedDB.open("slate-sync-state");
        req.onsuccess = () => resolve(req.result);
      });
      const all = await new Promise((resolve) => {
        const req = db
          .transaction("checkpoints")
          .objectStore("checkpoints")
          .getAll();
        req.onsuccess = () => resolve(req.result);
      });
      return JSON.stringify([localStorage, sessionStorage, all]).includes(
        secret,
      );
    }, secret);
    assert(!leaked);
    const b = await page(false, true);
    await b.evaluate(() => (window.files = {}));
    await button(b, "Open sync").click();
    await button(b, "Sign in").click();
    await b.locator("#slate-recovery-key").fill(secret);
    await button(b, "Join and sync").click();
    await b.getByText(/Sync complete/).waitFor();
    assert.deepEqual(await b.evaluate(() => window.files), {
      "Private.md": "synthetic local test body",
    });
    await a.evaluate(() => {
      window.files["Second.md"] = "another body";
      window.fail = true;
    });
    await button(a, "Sync now").click();
    await a.getByText(/Sync incomplete/).waitFor();
    await a.evaluate(() => (window.fail = false));
    await button(a, "Sync now").click();
    await a.getByText(/Sync complete/).waitFor();
    await button(a, "Forget recovery key from memory").click();
    assert(!(await key.inputValue()));
    assert.deepEqual(errors, []);
    console.log(
      "PASS hosted opt-in, standalone exclusion, private key handling, simulated desktop join, interrupted apply and recovery",
    );
  } finally {
    await browser.close();
  }
})();
