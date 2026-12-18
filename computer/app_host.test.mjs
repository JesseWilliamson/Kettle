import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { engine } from "./server.mjs";
import { runApp, project } from "./app_host.mjs";
const source = gzipSync("fake binary archive"),
  sha = "0".repeat(40);
const config = {
  name: "bot",
  model: "local",
  app: true,
  online: false,
  vm: true,
  dev: false,
  token: "",
  repo: "",
  resume: false,
  task: "demo",
  note: "Private note",
  interval: 0,
  ref: "main",
};
test("import pins commit and does not send token on archive redirect", async () => {
  const job = {
    repo: "org/app",
    ref: "main",
    token: "secret",
    signal: new AbortController().signal,
  };
  async function read(url, opt) {
    if (url.startsWith("https://codeload.github.com/")) {
      assert.equal(opt.headers, undefined);
      return new Response(source);
    }
    assert.equal(opt.headers.Authorization, "Bearer secret");
    if (url.endsWith("commits/main")) return Response.json({ sha });
    assert(url.endsWith("/tarball/" + sha));
    return Response.redirect(
      "https://codeload.github.com/org/app/legacy.tar.gz/" + sha,
      302,
    );
  }
  const got = await project(job, read);
  assert.equal(got.sha, sha);
  assert.equal(got.archive, source.toString("base64"));
  await assert.rejects(
    project(job, async (url) =>
      url.includes("commits")
        ? Response.json({ sha })
        : Response.redirect("https://example.com/"),
    ),
  );
});
test("saved source is encrypted, bot-scoped and resumes across restarts with shared limit", async (t) => {
  const dir = mkdtempSync("/tmp/kt-app-"),
    key = randomBytes(32),
    id = randomUUID();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let count = 0;
  const open = () =>
    engine(
      dir,
      key,
      undefined,
      Date.now,
      () => true,
      () => true,
      async (job) => {
        assert(!job.note);
        assert(!job.online);
        assert.equal(job.archive, count ? source.toString("base64") : "");
        count++;
        job.step("Start");
        return { ok: true, text: "done", archive: source };
      },
    );
  let r = open();
  const cmd = (op, rev, c) => r.command({ op, id, rev, config: c });
  assert.throws(() => cmd("save", 0, { ...config, interval: 1 }));
  assert.throws(() => cmd("save", 0, { ...config, resume: true }));
  cmd("save", 0, config);
  cmd("run", 1);
  await new Promise(setImmediate);
  assert.equal(cmd("get").hasWorkspace, true);
  assert.equal(cmd("get").archive, undefined);
  assert.deepEqual(cmd("download", 1), source);
  assert(!readFileSync(dir + "/bots.sqlite").includes(source));
  assert.throws(() => r.command({ op: "download", rev: 0, id: "default" }));
  r.close();
  r = open();
  cmd("save", 1, { ...config, resume: true });
  cmd("run", 2);
  await new Promise(setImmediate);
  assert.equal(count, 2);
  assert.equal(cmd("get").appRemaining, 0);
  assert.throws(() => cmd("run", 2));
  r.close();
});
test("VM gets no token and teardown occurs even when model fails", async () => {
  const token = "blocked",
    seen = [];
  let closed = false;
  const out = await runApp(
    { ...config, token, signal: new AbortController().signal, step() {} },
    (args) => {
      seen.push(args);
      return {
        ready: Promise.resolve(),
        call: async (x) => {
          seen.push(x);
          return { ok: true, archive: source.toString("base64") };
        },
        close: async () => {
          closed = true;
          return true;
        },
      };
    },
    async ({ action }) => {
      await assert.rejects(action({ op: "shell", command: token }));
      throw Error();
    },
  );
  assert(closed);
  assert(!out.ok);
  assert(!JSON.stringify(seen).includes(token));
});
test("no production path falls back to executing commands locally", async () => {
  await assert.rejects(
    runApp(
      { ...config, signal: new AbortController().signal, step() {} },
      () => {
        throw Error("disabled");
      },
    ),
    /disabled/,
  );
});
