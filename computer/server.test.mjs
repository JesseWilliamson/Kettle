import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { randomBytes, randomUUID } from "node:crypto";
import { engine, serve } from "./server.mjs";
const config = {
  name: "Research",
  repo: "owner/repo",
  token: "secret-12345678",
  note: "confidential text",
  task: "digest",
  interval: 1,
  model: "",
};
const id = randomUUID();
function init(t, execute) {
  const dir = mkdtempSync("/tmp/runner-"),
    key = randomBytes(32);
  let now = 0;
  const start = () => engine(dir, key, execute, () => now);
  const r = start();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, start, r, advance: () => (now += 3600000) };
}
test("Encrypted persistence, schedule across restart, bot isolation and revocation", async (t) => {
  let calls = [];
  const { dir, start, r, advance } = init(t, async (b) => {
    calls.push(b.token);
    return "done";
  });
  const state = r.command({ op: "save", id, rev: 0, config });
  assert.equal(state.connected, true);
  assert(!JSON.stringify(state).includes(config.token));
  assert(!r.command({ op: "get", id: "default" }).note);
  r.close();
  const bytes = readFileSync(dir + "/bots.sqlite");
  for (const s of [config.note, config.token]) assert(!bytes.includes(s));
  const b = start();
  advance();
  await b.tick();
  await b.tick();
  assert.deepEqual(calls, [config.token]);
  assert.equal(b.command({ op: "get", id }).history.length, 1);
  assert.throws(() => b.command({ op: "save", id, config, rev: 0 }));
  b.command({ op: "revoke", id });
  advance();
  await b.tick();
  assert.equal(calls.length, 1);
  assert.equal(b.command({ op: "get", id }).connected, false);
  b.close();
});
test("Cancel in flight discards output", async (t) => {
  let finish;
  const { r, advance } = init(
    t,
    () => new Promise((resolve) => (finish = resolve)),
  );
  r.command({ op: "save", id, rev: 0, config });
  advance();
  const pending = r.tick();
  r.command({ op: "pauseAll", id });
  finish("late");
  await pending;
  assert.equal(r.command({ op: "get", id }).history.length, 0);
  r.close();
});
test("Daily cap, history bound, no credential in errors", async (t) => {
  const { r, advance } = init(t, async () => {
    throw Error(config.token);
  });
  r.command({ op: "save", id, rev: 0, config });
  const run = () => r.command({ op: "run", id, rev: 1 });
  for (let n = 0; n < 24; n++) {
    run();
    await new Promise(setImmediate);
  }
  assert.throws(run);
  const b = r.command({ op: "get", id });
  assert.equal(b.history.length, 12);
  assert(!JSON.stringify(b).includes(config.token));
  for (let n = 0; n < 24; n++) advance();
  run();
  await new Promise(setImmediate);
  r.close();
});
test("Owner connection key and exact origin required", async (t) => {
  const { r } = init(t);
  const srv = serve(r, "", "owner", 14781);
  await new Promise((resolve) => srv.listen(14781, "127.0.0.1", resolve));
  t.after(() => {
    srv.close();
    r.close();
  });
  const url = "http://127.0.0.1:14781";
  for (const [origin, key, status] of [
    [url, "owner", 200],
    [url, "wrong", 403],
    ["https://example.org", "owner", 403],
  ]) {
    const res = await fetch(url + "/computer", {
      method: "POST",
      headers: {
        origin,
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body: JSON.stringify({ op: "get", id }),
    });
    assert.equal(res.status, status);
  }
});

test("Modal requires opt in and shares the daily budget across bots and restarts", async (t) => {
  const dir = mkdtempSync("/tmp/runner-"),
    key = randomBytes(32);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let enabled = false,
    now = 0,
    calls = 0;
  const start = () =>
    engine(
      dir,
      key,
      async (b) => {
        assert(b.vm);
        calls++;
        return "report";
      },
      () => now,
      () => enabled,
    );
  let r = start();
  const set = (id) =>
    r.command({
      id,
      op: "save",
      rev: 0,
      config: { ...config, vm: true, model: "qwen" },
    });
  const run = (id) => r.command({ id, op: "run", rev: 1 });
  assert.throws(() => set(id));
  enabled = true;
  set(id);
  set("default");
  for (let n = 0; n < 24; n++) {
    run(id);
    await new Promise(setImmediate);
  }
  r.close();
  r = start();
  assert.throws(() => run("default"));
  assert.equal(calls, 24);
  now = 86400000;
  enabled = false;
  await r.tick();
  assert.equal(calls, 24);
  enabled = true;
  await r.tick();
  assert.equal(calls, 26);
  r.close();
});
