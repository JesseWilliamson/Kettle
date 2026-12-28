// The whole program: Electron, the built server, and the window. Models are a
// scripted agent and a service of the test's own, so nothing leaves the
// computer. Run it with npm test, which gives it a screen and a bus of its own
// (headless.sh), once without a keychain and once with one. APP starts a packed
// app instead of this folder.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { unzipSync, zipSync } from "fflate";
import { _electron } from "playwright-core";

const here = import.meta.dirname;
const keychain = !!process.env.KEYCHAIN;
const agent = `"${process.execPath}" "${join(here, "../../tests/support/acp-agent.mjs")}"`;
const KEY = "sk-secret-0123456789";
let folder, app, page, origin, service, address;
const keysSeen = [];

async function start() {
  const packed = process.env.APP || undefined;
  app = await _electron.launch({
    // Playwright would switch it off.
    chromiumSandbox: true,
    executablePath: packed ?? createRequire(import.meta.url)("electron"),
    args: [...(packed ? [] : [join(here, "..")]), "--ozone-platform=wayland"],
    env: { ...process.env, LEARNBETTER_FOLDER: folder, ANTHROPIC_API_KEY: "sk-from-the-shell", OPENROUTER_API_KEY: "sk-from-the-shell" },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(20_000);
  await page.getByRole("navigation").getByText("New chat", { exact: true }).waitFor();
  origin = new URL(page.url()).origin;
}
/** Everything the app started, and what that started. */
function family(of = app.process().pid) {
  const all = execFileSync("ps", ["-eo", "pid=,ppid=,args="], { encoding: "utf8" }).split("\n").map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l) ?? []);
  const under = (pid) => all.filter(([, , parent]) => Number(parent) === pid).flatMap(([, child, , args]) => [{ pid: Number(child), args }, ...under(Number(child))]);
  return under(of);
}
const alive = ({ pid }) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};
async function stop() {
  const started = family();
  assert.ok(started.length > 3, "It has processes of its own");
  await app.close();
  app = undefined;
  for (let i = 0; started.some(alive) && i < 60; i++) await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(started.filter(alive), []);
}
const everyFile = () => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), "latin1")).join("\n");
const settings = async (name) => {
  await page.getByRole("button", { name: /account menu/ }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await page.getByRole("link", { name, exact: true }).click();
};
const say = async (text) => {
  await page.getByRole("navigation").getByText("New chat", { exact: true }).click();
  await page.getByRole("textbox", { name: /message/i }).fill(text);
  await page.keyboard.press("Enter");
};

before(async () => {
  folder = mkdtempSync(join(tmpdir(), "learnbetter-app-"));
  service = createServer((request, response) => {
    keysSeen.push(request.headers.authorization);
    if (request.url === "/v1/models") return response.end(JSON.stringify({ data: [{ id: "small" }] }));
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hello from the service." } }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise((r) => service.listen(0, "127.0.0.1", r));
  address = `http://127.0.0.1:${service.address().port}/v1`;
  await start();
});
after(async () => {
  // One that didn't start waits for somebody to read why.
  const left = app ? family() : [];
  await Promise.race([app?.close().catch(() => {}), new Promise((r) => setTimeout(r, 8000))]);
  for (const { pid } of left.filter(alive)) process.kill(pid, "SIGKILL");
  service?.close();
  rmSync(folder, { recursive: true, force: true });
});

test("begins with choosing a model, and connects an agent that answers with the app's tools", async () => {
  await page.getByRole("heading", { name: "Choose who teaches you" }).waitFor();
  await page.getByRole("link", { name: "Connect a model" }).first().click();
  await page.getByRole("button", { name: "Connect Another agent" }).click();
  const box = page.getByRole("dialog");
  await box.getByText("has your rights on this computer").waitFor();
  await box.getByLabel("Name").fill("Scripted");
  await box.getByLabel("Command").fill(agent);
  await box.getByRole("button", { name: "Test" }).click();
  await box.getByText("Scripted answered (1.2.3).").waitFor();
  await box.getByRole("button", { name: "Connect", exact: true }).click();
  await box.waitFor({ state: "hidden" });
  await say("LOOK");
  await page.getByText("Let me look.").waitFor();
  await page.getByText(/Found: /).waitFor();
  await page.getByText("Small · included in your plan").waitFor();
});

test("nobody but the window reaches the server", async () => {
  for (const at of [origin, origin.replace("localhost", "127.0.0.1")])
    for (const path of ["/", "/health", "/v1/session", "/v2/desktop/state", "/mcp", "/s3/x"]) {
      assert.equal((await fetch(at + path)).status, 403, at + path);
      assert.equal((await fetch(at + path, { method: "POST", headers: { origin, "x-learnbetter-window": "guess" } })).status, 403, at + path);
    }
  // Not even a page in the same window with another address gets the secret along.
  // The page is locked in: no system calls but the few it needs.
  const renderer = family().find(({ args }) => args.includes("--type=renderer"));
  assert.match(readFileSync(`/proc/${renderer.pid}/status`, "utf8"), /^Seccomp:\s+2$/m);
  const seen = await page.evaluate(async () => {
    const frame = document.createElement("iframe");
    frame.srcdoc = "<p>x";
    document.body.append(frame);
    return typeof require + typeof process;
  });
  assert.equal(seen, "undefinedundefined");
});

test("a key is asked about without a keychain, locked away, used and shown to nobody", async () => {
  await settings("Models");
  await page.getByRole("button", { name: "Connect Another service" }).click();
  const box = page.getByRole("dialog");
  await box.getByLabel("Name").fill("Home");
  await box.getByLabel("Address").fill(address);
  await box.getByLabel("Key, if it needs one").fill(KEY);
  await box.getByRole("button", { name: "Test" }).click();
  await box.getByRole("button", { name: "small" }).click();
  await box.getByRole("button", { name: "Connect", exact: true }).click();
  if (!keychain) {
    await box.getByText("This computer has no keychain").waitFor();
    assert.ok(!existsSync(join(folder, "keys.json")));
    await box.getByRole("button", { name: "Store it all the same" }).click();
  }
  await box.waitFor({ state: "hidden" });
  const kept = JSON.parse(readFileSync(join(folder, "keys.json"), "utf8"));
  assert.equal(kept.weak, !keychain);
  assert.equal(Buffer.from(kept.locked, "base64").subarray(0, 3).toString(), keychain ? "v11" : "v10");
  assert.equal(statSync(join(folder, "keys.json")).mode & 0o777, 0o600);
  assert.ok(!everyFile().includes(KEY));
  assert.ok(!(await page.content()).includes(KEY));
  const state = await page.evaluate(async () => (await fetch("/v2/desktop/state", { method: "POST", headers: { "x-slate-account": document.querySelector("meta[name=learnbetter-account]").content, "content-type": "application/json" }, body: "{}" })).text());
  assert.ok(state.includes("Home") && !state.includes(KEY));
  assert.ok(keysSeen.every((k) => k === "Bearer " + KEY));
});

test("ends with all it started, and is as it was the next time", async () => {
  await stop();
  keysSeen.length = 0;
  await start();
  assert.equal(await page.getByRole("heading", { name: "Choose who teaches you" }).count(), 0);
  await page.getByRole("navigation").getByText("LOOK").first().waitFor();
  await page.getByRole("button", { name: /^Model:/ }).click();
  await page.getByRole("button", { name: /^Change model/ }).click();
  await page.getByRole("group", { name: "Select model" }).getByRole("button", { name: /^small/ }).click();
  await page.keyboard.press("Escape");
  await say("Hi there");
  await page.getByText("Hello from the service.").waitFor();
  await page.getByText("small · free").waitFor();
  assert.ok(keysSeen.length && keysSeen.every((k) => k === "Bearer " + KEY));
});

test("goes out as one file and comes back", async () => {
  await settings("This computer");
  await page.getByText(folder).waitFor();
  await page.getByText("There is no account and no sync").waitFor();
  const file = join(folder, "export.zip");
  // The system asks where to save it; here nobody is there to say.
  const saved = app.evaluate(({ session }, to) => new Promise((done) => session.fromPartition("persist:learnbetter").once("will-download", (_, item) => (item.setSavePath(to), item.once("done", (_, state) => done([state, item.getFilename()]))))), file);
  await page.getByRole("button", { name: "Export" }).click();
  const [state, name] = await saved;
  assert.equal(state, "completed");
  assert.match(name, /^Learnbetter \d{4}-\d\d-\d\d\.zip$/);
  // Larger than what Next lets through by itself.
  writeFileSync(file, zipSync({ ...unzipSync(readFileSync(file)), "data/more": [randomBytes(12_000_000), { level: 0 }] }));
  assert.ok(!readFileSync(file, "latin1").includes(KEY));
  await page.getByLabel("File to import").setInputFiles(file);
  const [back] = await Promise.all([page.waitForResponse((r) => r.url().endsWith("/v2/desktop/import")), page.getByRole("button", { name: "Replace everything" }).click()]);
  assert.equal(back.status(), 200);
  await page.waitForURL(origin + "/", { waitUntil: "commit" });
  await page.getByRole("navigation").getByText("Hi there").first().waitFor();
  assert.ok(existsSync(join(folder, "state-before-import.bin")));
});

test("other addresses open in the browser, and never in the window", async () => {
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => void globalThis.opened.push(url);
  });
  await page.evaluate(() => {
    window.open("https://example.com/a");
    window.open("file:///etc/passwd");
    window.open("smb://example.com/x");
    location.href = "https://example.com/b";
  });
  await page.waitForTimeout(500);
  assert.deepEqual(await app.evaluate(() => globalThis.opened), ["https://example.com/a", "https://example.com/b"]);
  assert.equal(new URL(page.url()).origin, origin);
  assert.equal((await app.windows()).length, 1);
  const allowed = await page.evaluate(async () => [await navigator.mediaDevices.getUserMedia({ video: true }).then(() => "camera", (e) => e.name), await new Promise((r) => navigator.geolocation.getCurrentPosition(() => r("place"), () => r("no")))]);
  assert.ok(!allowed.includes("camera") && !allowed.includes("place"), String(allowed));
});

test("ends with an agent at work", async () => {
  // The page was kept from leaving, which the test's own browser doesn't get over.
  await stop();
  await start();
  await page.getByRole("button", { name: /^Model:/ }).click();
  await page.getByRole("button", { name: /^Change model/ }).click();
  await page.getByRole("group", { name: "Select model" }).getByRole("button", { name: /^Large/ }).click();
  await page.keyboard.press("Escape");
  await say("LOOK WAIT");
  await page.getByText(/Found: /).waitFor();
  assert.ok(family().some(({ args }) => args.includes("acp-agent.mjs")));
  await stop();
});
