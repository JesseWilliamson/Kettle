import test from "node:test";
import assert from "node:assert/strict";
import { addTask, createTask, readTask } from "./contract.ts";
import { factoryIssue } from "../pilot/issue-policy.mjs";

const id = "12345678-abcd-4abc-8abc-123456789012";
const make = (overrides = {}) =>
  createTask(
    {
      title: "Improve sidebar search",
      acceptance:
        "Focus moves to the first result.\nFocus moves to the first result.",
      files: "ui/Chat.tsx",
      ...overrides,
    },
    id,
  );
test("Notes task round trips to Factory without carrying app state or authority", () => {
  const task = make();
  assert.deepEqual(readTask(JSON.stringify(task)), task);
  assert.deepEqual(factoryIssue(task.issue), {
    title: "Improve sidebar search",
    acceptance: ["Focus moves to the first result."],
    files: ["ui/Chat.tsx"],
  });
  for (const extra of [{ note: "secret" }, { token: "secret" }, { run: true }])
    assert.throws(
      () => readTask(JSON.stringify({ ...task, ...extra })),
      /supported/,
    );
  assert.throws(
    () => readTask(JSON.stringify({ ...task, version: 2 })),
    /supported/,
  );
});
test("Factory paths are explicitly scoped and protected categories fail closed", () => {
  for (const files of [
    "../notes.md",
    "/tmp/file.ts",
    "ui/../main.tsx",
    "ui/chat-test.ts",
    "factory/verify.mjs",
    "billing.ts",
    ".github/workflows/ci.yml",
  ])
    assert.throws(() => make({ files }), /explicit source/);
  assert.throws(() => make({ acceptance: "" }), /acceptance/);
});
test("inbox imports are idempotent and reject a changed or oversized envelope", () => {
  const first = addTask([], make());
  assert.equal(addTask(first, make()), first);
  assert.throws(
    () => addTask(first, make({ title: "Different proposal" })),
    /different content/,
  );
  assert.throws(() => readTask("é".repeat(16385)), /32 KiB/);
  assert.throws(() => readTask("{"), /valid JSON/);
});
