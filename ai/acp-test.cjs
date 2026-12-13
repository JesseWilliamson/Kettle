const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { AcpClient } = require("./acp.cjs");
function setup(t, options = {}) {
  const client = new AcpClient({
    executable: process.execPath,
    args: [path.join(__dirname, "acp-fixture.cjs")],
    cwd: __dirname,
    ...options,
  });
  t.after(() => client.close());
  return (prompt, extra = {}) =>
    client.prompt({ thread: "first", prompt, ...extra });
}

test("ACP negotiates once, isolates threads and streams just agent text", async (t) => {
  const run = setup(t),
    output = [];
  assert.deepEqual(
    await Promise.all([
      run("hello\nworld", { onText: (d) => output.push(d) }),
      run("other", { thread: "second" }),
    ]),
    ["reply agent-0/1/hello\nworld", "reply agent-1/1/other"],
  );
  assert.deepEqual(output, ["reply ", "agent-0/1/hello\nworld"]);
  assert.equal(await run("next"), "reply agent-0/2/next");
  assert.equal(await run("split"), "🙂");
});
test("Only valid explicit permission options granted, unknown methods rejected", async (t) => {
  assert.equal(await setup(t)("ask"), "cancelled");
  const allow = setup(t, {
    onPermission: async (params) => ({
      outcome: { outcome: "selected", optionId: params.options[0].optionId },
    }),
  });
  assert.equal(await allow("ask"), "once");
  assert.equal(await allow("unknown"), "-32601");
  assert.equal(
    await setup(t, {
      onPermission: async () => ({
        outcome: { outcome: "selected", optionId: "bad" },
      }),
    })("ask"),
    "cancelled",
  );
});
test("Cancelling stops streaming, and pending permission prompts receive cancellation", async (t) => {
  const ctrl = new AbortController(),
    chunks = [];
  const run = setup(t);
  await assert.rejects(
    run("stall", {
      signal: ctrl.signal,
      onText: (text) => {
        chunks.push(text);
        ctrl.abort();
      },
    }),
    { name: "AbortError" },
  );
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(await run("after"), "reply agent-0/2/after");
  assert.deepEqual(chunks, ["working"]);
  const second = new AbortController();
  let seen;
  const ask = setup(t, {
    onPermission: async (_, signal) => {
      seen = signal;
      second.abort();
      return { outcome: { outcome: "selected", optionId: "once" } };
    },
  });
  await assert.rejects(ask("ask", { signal: second.signal }), {
    name: "AbortError",
  });
  assert.equal(seen.aborted, true);
});
test("Reject stalled, malformed and crashed processes and allow a fresh start", async (t) => {
  const run = setup(t, { timeoutMs: 100 });
  await assert.rejects(run("stall"), /timed out/);
  await assert.rejects(run("broken"), /Invalid/);
  await assert.rejects(run("large"), /oversized/);
  await assert.rejects(run("quit"), /exited|disconnected/);
  await assert.rejects(run("denied"), /Sign in/);
  assert.equal(await run("ready"), "reply agent-0/2/ready");
});
test("Reject incompatible handshake, missing executable, and parallel turns in one thread", async (t) => {
  await assert.rejects(
    setup(t, { args: [path.join(__dirname, "acp-fixture.cjs"), "bad"] })(
      "hello",
    ),
    /ACP v1/,
  );
  await assert.rejects(
    setup(t, { executable: path.join(__dirname, "missing-binary") })("hello"),
    /failed/,
  );
  const run = setup(t);
  const one = run("split");
  await assert.rejects(run("two"), /previous ACP turn/);
  await one;
});
