import { buildApp } from "./app_agent.mjs";
import assert from "node:assert/strict";
import test from "node:test";

const write = { op: "write", path: "src/index.js", content: "console.log(1)" };
const build = { op: "shell", command: "npm run build", check: "build" };
const check = { op: "shell", command: "npm test", check: "test" };
const preview = {
  op: "preview",
  command: "npm start",
  port: 3000,
  path: "/",
  actions: [
    { fill: "Task", value: "Read" },
    { click: "Add" },
    { expect: "Read" },
  ],
};
const image =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWnaAAAAASUVORK5CYII=";
const stop = { op: "stop", reason: "blocked" };
const token = "private-github-token";

async function scripted(turns, respond = () => {}, overrides = {}) {
  const calls = [],
    prompts = [],
    trace = [];
  const result = await buildApp({
    task: "Build a reading list",
    model: "qwen3:4b",
    token,
    step: (s) => trace.push(s),
    request: async (url, opts) => {
      prompts.push({ url, opts });
      const next = turns[prompts.length - 1] || stop;
      return Response.json({ message: { content: JSON.stringify(next) } });
    },
    action: async (tool) => {
      calls.push(tool);
      return (
        respond(tool) || {
          ok: true,
          text: "ok",
          ...(tool.op === "preview" ? { preview: image } : {}),
        }
      );
    },
    ...overrides,
  });
  for (const { url, opts } of prompts) {
    assert.equal(url, "http://127.0.0.1:11434/api/chat");
    assert.equal(opts.redirect, "error");
    assert(!opts.body.includes(token));
    assert(!opts.body.includes(image));
  }
  assert(!JSON.stringify(trace).includes(token));
  return { result, calls, trace, prompts };
}

test("app edits, installs, builds, runs tests and checks the main feature", async () => {
  const install = { op: "shell", command: "npm ci" };
  const read = { op: "read", path: "package.json" };
  const { calls, result, prompts } = await scripted(
    [read, write, install, build, check, preview],
    undefined,
    { online: true },
  );
  assert(result.ok);
  assert.equal(result.preview, image);
  assert.deepEqual(calls, [
    { op: "list" },
    read,
    write,
    install,
    { op: "shell", command: build.command },
    { op: "shell", command: check.command },
    preview,
  ]);
  assert(prompts[0].opts.body.includes("dependency downloads permitted"));
});

test("failed tests drive repairs, stale builds and tests no longer count", async () => {
  let fail = true;
  const { calls, result, prompts } = await scripted(
    [write, build, check, preview, write, check, preview, build, preview],
    (tool) => {
      if (tool.command === check.command && fail) {
        fail = false;
        return { ok: false, text: "Reading list has two entries" };
      }
    },
  );
  assert(result.ok);
  assert(prompts[3].opts.body.includes("Reading list has two entries"));
  assert.equal(calls.filter((c) => c.op === "preview").length, 1);
});

test("screenshot required, preserves failed browser evidence, hides secrets from model and UI", async () => {
  const { result, prompts } = await scripted(
    [build, check, preview, stop],
    (t) =>
      t.op === "preview"
        ? { ok: false, text: token, preview: image }
        : { ok: true, text: "password=PROTECTED_FIXTURE" },
  );
  assert.equal(result.ok, false);
  assert.equal(result.preview, image);
  assert(!JSON.stringify(prompts).includes("PROTECTED_FIXTURE"));
  const noImage = await scripted([build, check, preview], () => ({
    ok: true,
    text: "No image",
  }));
  assert.equal(noImage.result.ok, false);
});

test("rejects host-path requests, extra tools, unsafe preview routes and check bypasses", async () => {
  const forbidden = [
    { op: "read", path: "../main" },
    { op: "export" },
    { op: "init" },
    { op: "read", path: ".env" },
    { ...build, command: "true" },
    { ...check, command: "npm test || true" },
    { ...preview, path: "//other.example" },
    { ...preview, actions: [{ eval: "arbitrary" }] },
  ];
  for (const tool of forbidden) {
    const { calls, result } = await scripted([build, check, tool, stop]);
    assert.equal(result.ok, false);
    assert.equal(calls.length, 3);
  }
  const zero = await scripted([build, check, preview], (t) =>
    t.command === "npm test"
      ? { ok: true, text: "Exit 0\n# tests 0" }
      : undefined,
  );
  assert.equal(zero.result.ok, false);
});

test("budget, cancellation and invalid local model fail closed", async () => {
  const { result, prompts } = await scripted(
    Array(40).fill({ op: "list" }),
    () => ({ ok: true, text: "folder ".repeat(4000) }),
  );
  assert.equal(result.ok, false);
  assert.equal(prompts.length, 32);
  assert(prompts.every(({ opts }) => opts.body.length < 45000));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    scripted([build], undefined, { signal: controller.signal }),
    { name: "AbortError" },
  );
  const bad = await scripted([build], undefined, { model: "bad:cloud" });
  assert.equal(bad.prompts.length, 0);
  assert.equal(bad.calls.length, 0);
});
