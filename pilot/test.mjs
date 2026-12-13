import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  rmSync,
  existsSync,
  readdirSync,
  mkdirSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

function trial(t, scenario) {
  const root = mkdtempSync(join(tmpdir(), "pilot-fixture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, "repo");
  mkdirSync(cwd);
  mkdirSync(join(cwd, "factory"));
  const git = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" });
  git("init", "--quiet");
  writeFileSync(join(cwd, "app.ts"), "base");
  writeFileSync(join(cwd, "foo-test.cjs"), "protected");
  writeFileSync(
    join(cwd, "factory/verify.mjs"),
    `
 import {execFileSync} from 'node:child_process';
 import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
 const out=process.argv.at(-1); mkdirSync(out);
 const ok=readFileSync('app.ts','utf8')==='fine';
 const manifest={revision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),dirty:false,checks:[{status:ok?'passed':'failed'}],status:ok?'verified':'blocked',mode:'locked'};
 writeFileSync(out+'/manifest.json',JSON.stringify(manifest));
 if(!ok){console.log('expected fine');process.exitCode=1}
 `,
  );
  git("add", ".");
  git(
    "-c",
    "user.name=Fixture",
    "-c",
    "user.email=fixture@localhost",
    "commit",
    "-qm",
    "base",
  );
  writeFileSync(join(cwd, "app.ts"), "uncommitted");
  const worker = join(root, "worker.cjs"),
    reviewer = join(root, "reviewer.cjs");
  writeFileSync(
    worker,
    `
 const fs=require('fs'),{attempt,feedback}=JSON.parse(fs.readFileSync(0,'utf8'));
 const mode=process.argv.at(-1);
 if(fs.readFileSync('app.ts','utf8')!=='base')throw Error('Dirty workspace');
 if(mode==='retry'&&attempt===2&&!feedback.details.includes('expected fine'))throw Error('Missing feedback');
 fs.writeFileSync('app.ts',mode==='retry'&&attempt===1?'bad':'fine');
 if(mode==='escape') fs.writeFileSync('foo-test.cjs','changed');
 `,
  );
  writeFileSync(
    reviewer,
    `
 const data=JSON.parse(require('fs').readFileSync(0,'utf8'));
 const mode=process.argv.at(-1);
 console.log(JSON.stringify({sha256:mode==='tamper'?'invalid':data.sha256,verdict:mode==='reject'?'request_changes':'approve',reason:'checked'}));
 `,
  );
  const issue = join(root, "issue.json"),
    out = join(root, "out");
  writeFileSync(
    issue,
    JSON.stringify({
      title: "Test",
      acceptance: ["Expected fine"],
      files: ["app.ts"],
      worker: "ignored",
    }),
  );
  const cmd = (script) => JSON.stringify([process.execPath, script, scenario]);
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL("./run.mjs", import.meta.url)),
      "--issue",
      issue,
      "--out",
      out,
      "--worker",
      cmd(worker),
      "--reviewer",
      cmd(reviewer),
    ],
    { cwd, encoding: "utf8", timeout: 15000 },
  );
  assert.equal(readFileSync(join(cwd, "app.ts"), "utf8"), "uncommitted");
  assert.equal(readFileSync(join(cwd, "foo-test.cjs"), "utf8"), "protected");
  assert.equal(
    git("worktree", "list", "--porcelain").match(/^worktree /gm).length,
    1,
  );
  const dir = join(out, readdirSync(out)[0]);
  const report = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
  const approved = existsSync(join(dir, "candidate.patch"));
  assert.equal(result.status, scenario === "retry" ? 0 : 1, result.stderr);
  assert.equal(approved, scenario === "retry");
  if (approved)
    assert.match(readFileSync(join(dir, "candidate.patch"), "utf8"), /\+fine/);
  return report;
}
test("verification feedback, fresh retry and exact patch approval", (t) => {
  const r = trial(t, "retry");
  assert.equal(r.attempt, 2);
  assert.equal(r.state, "ready-for-human-review");
});
test("out-of-scope test change blocks immediately", (t) =>
  assert.match(trial(t, "escape").error, /Outside issue scope/));
test("review must identify candidate", (t) =>
  assert.match(trial(t, "tamper").error, /exact patch/));
test("review rejection exhausts attempt budget", (t) => {
  const r = trial(t, "reject");
  assert.equal(r.attempt, 2);
  assert.match(r.error, /Attempt limit/);
});
