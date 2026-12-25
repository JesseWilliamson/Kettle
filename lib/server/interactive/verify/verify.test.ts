// The verifier: what it catches, and what a page can do to it.
import { afterAll, beforeAll, describe, test, vi } from "vitest";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer, type AddressInfo } from "node:net";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sealPage } from "../page";
import type { Check, Report } from "../types";
import { verify, type VerifyOptions } from "./verify";
import { chromiumPath } from "@/tests/support/browser";
import { page } from "@/tests/support/interactive-pages";
import { herd, herdChecks } from "../demo";

vi.setConfig({ testTimeout: 60_000 });
// A folder of our own to see what is left behind.
const tmp = mkdtempSync(join(tmpdir(), "verify-test-"));
let heard = 0;
const server = createServer((s) => (heard++, s.destroy()));
beforeAll(async () => {
  process.env.TMPDIR = tmp;
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(() => {
  server.close();
  rmSync(tmp, { recursive: true, force: true });
});
const run = (html: string, checks: Check[] = [], options: Partial<VerifyOptions> = {}) => verify(sealPage(html), checks, { executablePath: chromiumPath(), ...options });
const kinds = (r: Report) => [...new Set(r.problems.map((p) => p.kind))];
const all = (r: Report) => r.problems.map((p) => p.message).join("\n");

describe("catches", () => {
  test("nothing in a good page", async () => {
    const r = await run(herd, herdChecks);
    assert.deepEqual(r.problems, []);
    assert(r.ok && r.checks.every((c) => c.pass));
    assert.deepEqual(r.shots.map((s) => [s.width, s.theme, s.at].join()), ["360,dark,start", "360,light,start", "760,dark,start", "760,light,start", "760,dark,maximum"]);
  });
  test("a page that throws", async () => {
    const r = await run(page("nope()"));
    assert.deepEqual(kinds(r), ["error"]);
    assert.match(all(r), /nope is not defined/);
  });
  test("a page that throws only at the end of a slider", async () => {
    const r = await run(page("kit.slider({key:'n',max:10});kit.onChange(s=>{if(s.n===10)null.x});kit.ready()"));
    assert.match(all(r), /with n set to 10/);
  });
  test("a promise that fails", async () => assert.match(all(await run(page("kit.ready();Promise.reject(Error('lost'))"))), /lost/));
  test("a page that never says it is ready", async () => assert.deepEqual(kinds(await run(page("let a=1"), [], { timeoutMs: 40_000 })), ["ready"]));
  test("a blank page, also when it has controls", async () => {
    const r = await run(page("kit.slider({key:'n'});kit.canvas({height:200,label:'x'});kit.ready()", ""));
    assert.deepEqual(kinds(r), ["blank"]);
  });
  test("a page too wide for a phone, also when it hides that", async () => {
    const wide = '<div style="width:500px;height:50px;background:var(--accent)"></div>';
    assert.match(all(await run(page("kit.ready()", wide))), /360 px wide/);
    assert.match(all(await run(page("kit.ready()", '<p style="white-space:nowrap">' + "word ".repeat(40) + "</p>", "<style>body{overflow:hidden}</style>"))), /360 px wide/);
  });
  test("a fact that doesn't hold, a missing control and a missing value", async () => {
    const html = page("kit.slider({key:'n',max:10});kit.onChange(s=>kit.state({twice:s.n*2}));kit.ready()");
    const check: Check = { fact: 0, set: { n: 4 }, read: "twice", op: "==", value: 8 };
    assert.equal((await run(html, [check])).ok, true);
    const r = await run(html, [{ ...check, value: 9 }, { ...check, set: { m: 1 } }, { ...check, read: "thrice" }]);
    assert.match(all(r), /twice is 8 but should be == 9[^]*sets m, but the controls are n[^]*reads thrice, but the state has twice, n/);
  });
  test("a loop that never ends", async () => assert.match(all(await run(page("kit.ready();while(true){}"))), /ran for over a second/));
});

describe("holds", () => {
  const processes = () => execFileSync("ps", ["-eo", "args"], { encoding: "utf8" }).split("\n").filter((l) => l.includes(tmp)).length;
  test("a page that hangs the browser itself is killed in time", async () => {
    const started = Date.now();
    const r = await run(page("kit.ready();setTimeout(()=>/(a+)+$/.test('a'.repeat(40)+'!'),100)"), [], { timeoutMs: 12_000 });
    assert.equal(r.ok, false);
    assert.deepEqual(kinds(r), ["slow"]);
    assert(Date.now() - started < 16_000);
  });
  test("a page that eats memory is killed", async () => {
    const r = await run(page("const keep=[];kit.ready();setInterval(()=>{const a=new Uint8Array(1e8);a.fill(1);keep.push(a)},20)"), [], { memoryBytes: 1e9, timeoutMs: 20_000 });
    assert.match(all(r), /memory/);
  });
  test("a page reaches no network, whatever it tries", async () => {
    const at = "127.0.0.1:" + (server.address() as AddressInfo).port;
    await run(page(`kit.ready();const u="http://${at}/";window["fet"+"ch"](u).catch(()=>{});new Image().src=u;setTimeout(()=>{location.href=u},300)`));
    assert.equal(heard, 0);
  });
  test("a page can't open files, and the browser knows none of our secrets", async () => {
    process.env.SECRET_FOR_TEST = "hush";
    let environment = "";
    const look = setInterval(() => {
      for (const pid of readdirSync("/proc").filter((n) => /^\d+$/.test(n)))
        try {
          const args = readFileSync(`/proc/${pid}/cmdline`, "utf8");
          if (args.includes("NOTFOUND")) environment += readFileSync(`/proc/${pid}/environ`, "utf8");
        } catch {}
    }, 700);
    const r = await run(page(`kit.ready();setTimeout(()=>{const f=kit.el("a",{href:"file:///etc/passwd"});document.body.append(f);f.click();location.href="file:///etc/passwd"},200)`));
    clearInterval(look);
    assert.match(environment, /HOME=/);
    assert(!/hush|AWS_|ANTHROPIC/.test(environment));
    assert(!JSON.stringify(r.problems).includes("root:"));
  });
  test("cancelling stops it", async () => {
    const r = await run(herd, herdChecks, { signal: AbortSignal.timeout(1500) });
    assert.equal(r.ok, false);
    assert(r.ms < 5000);
  });
  test("a browser that can't start is a failed check, not a crash", async () => {
    const r = await run(herd, [], { executablePath: "/nonexistent" });
    assert.deepEqual(kinds(r), ["crash"]);
  });
  test("nothing is left behind", () => {
    assert.deepEqual(readdirSync(tmp).filter((n) => n.startsWith("interactive-")), []);
    assert.equal(processes(), 0);
  });
});
