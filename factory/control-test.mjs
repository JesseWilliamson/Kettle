import test from "node:test";
import assert from "node:assert/strict";
import { createBoard, apply, digest } from "./control.mjs";
const source = "a".repeat(40),
  live = "b".repeat(40),
  candidate = "c".repeat(40),
  evidence = "d".repeat(64),
  critique = "e".repeat(64);
const spec = {
  component: "companion",
  symptom: "rough edges",
  title: "Smooth edges",
  files: ["ui/sculpt.ts"],
  risk: "low",
  acceptance: ["Smooth eyes"],
};
function flow(capCents = 10) {
  const config = { source, live, capCents };
  let board = createBoard(config);
  const events = [];
  const send = (type, role, fields = {}) => {
    const event = {
      type,
      role,
      key: "A",
      rev: board.rev,
      id: "evt" + board.rev,
      ...fields,
    };
    board = apply(board, event);
    events.push(event);
  };
  const approve = (type, fields = {}) =>
    send(type, "human", { digest: digest(board, "A"), ...fields });
  const report = (fields = {}) =>
    send("report", "research", { spec, ...fields });
  const run = () => {
    send("reserve", "scheduler");
    send("candidate", "repository", {
      base: source,
      candidate,
      run: board.issues.A.run,
      risk: "low",
      files: spec.files,
    });
  };
  const verify = (passed = true, fields = {}) =>
    send("verify", "verifier", {
      run: board.issues.A.run,
      candidate,
      passed,
      evidence,
      ...fields,
    });
  const review = (verdict = "approve") =>
    send("critique", "critic", {
      run: board.issues.A.run,
      candidate,
      evidence: board.issues.A.evidence,
      verdict,
      critique,
    });
  const ready = () => {
    report();
    approve("start", { cents: 5 });
    run();
    verify();
    review();
  };
  return {
    config,
    events,
    send,
    approve,
    report,
    run,
    verify,
    review,
    ready,
    get b() {
      return board;
    },
  };
}
test("idempotent delivery, stale write rejection, replay", () => {
  const f = flow();
  f.ready();
  const e = f.events[0];
  assert.equal(apply(f.b, e), f.b);
  assert.throws(() => apply(f.b, { ...e, role: "human" }), /reused/);
  assert.throws(() => f.send("pause", "human", { rev: 0 }), /Stale/);
  assert.deepEqual(
    JSON.parse(JSON.stringify(f.events)).reduce(apply, createBoard(f.config)),
    f.b,
  );
});
test("dedup bot followups and no self-promotion", () => {
  const f = flow();
  f.report();
  f.report({ key: "B", parent: "A", spec: { ...spec, symptom: "Slow" } });
  f.report({ key: "C", parent: "A", spec: { ...spec, symptom: " slow " } });
  assert.equal(f.b.issues.B.sightings, 2);
  assert.deepEqual(f.b.issues.B.parents, ["A"]);
  assert(!f.b.issues.C);
  assert.throws(
    () =>
      f.send("start", "critic", {
        key: "B",
        digest: digest(f.b, "B"),
        cents: 0,
      }),
    /Role/,
  );
});
test("budget, pause, retry limit across events", () => {
  const f = flow();
  f.report();
  f.approve("start", { cents: 5 });
  f.run();
  f.verify(false);
  f.send("pause", "human");
  assert.throws(f.run, /Paused/);
  f.send("resume", "human");
  f.run();
  f.verify();
  f.review("revise");
  assert.equal(f.b.issues.A.phase, "blocked");
  assert.throws(f.run);
  f.report({ key: "B", spec: { ...spec, symptom: "Slow" } });
  assert.throws(
    () =>
      f.send("start", "human", {
        key: "B",
        digest: digest(f.b, "B"),
        cents: 1,
      }),
    /budget/,
  );
});
test("sensitive paths and changed scope rejected", () => {
  for (const file of [
    "electron.cjs",
    "ui/auth.ts",
    "ui/billing.css",
    "ui/deploy.ts",
    "ui/migrations.ts",
    "ui/../secret.ts",
  ]) {
    const f = flow();
    f.report({ spec: { ...spec, files: [file] } });
    assert.throws(() => f.approve("start", { cents: 0 }), /separate/);
  }
  const f = flow();
  f.report();
  f.approve("start", { cents: 0 });
  f.send("reserve", "scheduler");
  assert.throws(
    () =>
      f.send("candidate", "repository", {
        run: f.b.issues.A.run,
        base: source,
        candidate,
        risk: "low",
        files: ["ui/auth.ts"],
      }),
    /Scope/,
  );
});
test("changed issue, evidence and source require fresh approval", () => {
  const f = flow();
  f.report();
  const start = digest(f.b, "A");
  f.send("edit", "human", { spec: { ...spec, title: "Other" } });
  assert.throws(
    () => f.approve("start", { digest: start, cents: 0 }),
    /expired/,
  );
  f.approve("start", { cents: 1 });
  f.run();
  f.verify();
  f.review();
  const old = digest(f.b, "A");
  f.send("invalidate", "verifier");
  f.verify(true, { evidence: "f".repeat(64) });
  f.review();
  assert.throws(() => f.approve("merge", { digest: old }), /expired/);
  f.send("source", "repository", { source: "d".repeat(40) });
  assert.equal(f.b.issues.A.phase, "inbox");
  assert.throws(() => f.approve("merge"));
});
test("merge and release are separate. Poor health only recommends rollback", () => {
  const f = flow();
  f.ready();
  assert.throws(() => f.send("merge", "critic"), /Role/);
  const old = digest(f.b, "A");
  f.approve("merge");
  assert.equal(f.b.live, live);
  assert.throws(() => f.approve("release", { digest: old }), /expired/);
  f.approve("release");
  f.send("health", "monitor", { candidate, evidence, healthy: false });
  assert.equal(f.b.live, candidate);
  assert.equal(f.b.rollback.to, live);
  assert(f.b.paused);
  assert.throws(() => f.send("resume", "human"));
  f.send("rollback", "human", f.b.rollback);
  assert.equal(f.b.live, live);
});
