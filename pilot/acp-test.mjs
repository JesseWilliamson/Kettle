import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test("ACP adapters constrain edits and relay independent review", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "agent-pilot-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const script = join(cwd, "agent.cjs"),
    config = join(cwd, "profile.json"),
    file = join(cwd, "source.ts");
  writeFileSync(file, "old");
  writeFileSync(
    config,
    JSON.stringify({ command: process.execPath, args: [script] }),
  );
  writeFileSync(
    script,
    `
 const send=m=>console.log(JSON.stringify({jsonrpc:'2.0',...m}))
 require('readline').createInterface({input:process.stdin}).on('line',line=>{
 const {method,id,params}=JSON.parse(line)
 if(method==='initialize')send({id,result:{protocolVersion:1}})
 if(method==='session/new')send({id,result:{sessionId:'sample'}})
 if(method==='session/prompt'){
 const job=JSON.parse(params.prompt[0].text.split('\\n').at(-1))
 const answer=job.role==='reviewer'?{verdict:'approve',reason:'Matches',sha256:job.sha256}:{edits:[{file:job.issue.title,find:'old',replace:'new'}]}
 send({method:'session/update',params:{sessionId:'sample',update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text:JSON.stringify(answer)}}}})
 send({id,result:{stopReason:'end_turn'}})
 }
 })`,
  );
  const call = (role, title) =>
    spawnSync(
      process.execPath,
      [join(import.meta.dirname, "acp.mjs"), config],
      {
        input: JSON.stringify({
          role,
          sha256: "example",
          issue: { title, files: ["source.ts"] },
        }),
        cwd,
        encoding: "utf8",
        timeout: 7000,
      },
    );
  const bad = call("worker", "../escape.ts");
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /scope/);
  assert.equal(readFileSync(file, "utf8"), "old");
  const ok = call("worker", "source.ts");
  assert.equal(ok.status, 0, ok.stderr);
  assert.equal(readFileSync(file, "utf8"), "new");
  assert.equal(
    JSON.parse(call("reviewer", "inspect").stdout).sha256,
    "example",
  );
});
