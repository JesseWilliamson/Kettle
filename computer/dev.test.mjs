import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { develop, diff } from "./develop.mjs";
const guest = fileURLToPath(new URL("./guest.py", import.meta.url));
// Only hand-written test programs run here. Never replace fixtures with external input.
const base = {
  "add.js": "module.exports = (a,b) => a-b\n",
  "add.test.js":
    "require('node:test')('adds',()=>require('node:assert').equal(require('./add')(3,2),5))\n",
};
const read = async () => ({ sha: "1".repeat(40), files: base });
const job = {
  repo: "org/project",
  suite: "node",
  token: "hidden-token",
  task: "Fix addition",
  model: "fixture",
  signal: AbortSignal.timeout(30000),
  reserve: () => true,
};
function run(payload) {
  return execFileSync("python3", [guest], {
    env: { PATH: process.env.PATH },
    input: JSON.stringify(payload),
    encoding: "utf8",
  });
}
function model(_, url, opts) {
  assert(!opts.body.includes(job.token));
  const { feedback } = JSON.parse(JSON.parse(opts.body).messages[1].content);
  return {
    message: {
      content: JSON.stringify({
        edits: [
          {
            path: "add.js",
            find: feedback ? "a*b" : "a-b",
            replace: feedback ? "a+b" : "a*b",
          },
        ],
      }),
    },
  };
}
test("first test fails, model repairs, exported diff applies to original", async (t) => {
  let calls = 0;
  const out = await develop(
    job,
    null,
    async (p) => {
      assert.deepEqual(Object.keys(p), ["suite", "files"]);
      calls++;
      return run(p);
    },
    model,
    read,
  );
  assert.equal(calls, 2);
  assert.equal(out.ok, true, out.text);
  const cwd = mkdtempSync("/tmp/patch-");
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const [name, s] of Object.entries(base))
    writeFileSync(cwd + "/" + name, s);
  execFileSync("git", ["apply", "--check", "-"], { cwd, input: out.patch });
  execFileSync("git", ["apply", "-"], { cwd, input: out.patch });
  assert.equal(
    readFileSync(cwd + "/add.js", "utf8"),
    base["add.js"].replace("a-b", "a+b"),
  );
});
test("depleted quota retains failed diff without second VM", async () => {
  let runs = 0;
  const out = await develop(
    { ...job, reserve: () => false },
    null,
    async () => {
      runs++;
      return '{"exit":1,"log":"failed"}';
    },
    model,
    read,
  );
  assert.equal(runs, 1);
  assert.equal(out.ok, false);
  assert.match(out.patch, /a\*b/);
});
test("cannot edit tests, unselected files or send credential to VM", async () => {
  for (const path of ["add.test.js", "unknown.js", "../etc", "add.js"]) {
    let dispatched = false;
    await assert.rejects(
      develop(
        job,
        null,
        () => {
          dispatched = true;
        },
        () => ({
          message: {
            content: JSON.stringify({
              edits: [{ path, find: "a-b", replace: job.token }],
            }),
          },
        }),
        read,
      ),
    );
    assert(!dispatched);
  }
});
test("Python fixture passes and zero-test results fail closed", () => {
  const files = { "add.py": "def add(a,b): return a+b" };
  for (const suite of ["node", "python"])
    assert.notEqual(JSON.parse(run({ suite, files })).exit, 0);
  files["test_add.py"] =
    "import unittest, add\nclass Test(unittest.TestCase):\n def test_sum(self): self.assertEqual(add.add(2,3),5)";
  assert.equal(JSON.parse(run({ suite: "python", files })).exit, 0);
});
test("patch keeps newline metadata", () => {
  assert.match(
    diff({ file: "a" }, { file: "b\n" }),
    /No newline at end of file/,
  );
});
