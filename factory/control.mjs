// Reference policy for a hosted coordinator. No network, file, agent or Git side effects.
// createBoard({source, live, capCents?}) uses full Git object IDs and integer cents.
// apply(board, {id, rev, role, type, key?, ...fields}) returns an immutable transition.
// digest(board, key) binds an approval to the exact current issue and evidence.
// Persist the initial config plus accepted events. Compare-and-swap on rev in the
// same transaction as a unique event ID and any outbox messages. Replay with
// events.reduce(apply, createBoard(config)). A duplicate delivery is a no-op.
//
// The host must authenticate roles (never accept them from issue text), assign
// independent principals, and obtain real changed paths, risk classification,
// immutable evidence hashes and source IDs from trusted services. The scheduler
// must enforce the reserved spend and stop running workers on pause. Merge and
// release approvals assume a fast-forward candidate. Before acting, the host
// must recheck the referenced state, digests, live head and pause flag.

import { createHash } from "node:crypto";
function requireThat(ok, message) {
  if (!ok) throw Error(message);
}
const nonempty = (s) => typeof s === "string" && !!s.trim();
const keyOK = (s) =>
  typeof s === "string" && /^[A-Za-z0-9][\w.-]{0,95}$/.test(s);
const commit = (s) =>
  typeof s === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s);
const hash = (s) => typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
const cents = (n) => Number.isSafeInteger(n) && n >= 0;
const canonical = (v) =>
  Array.isArray(v)
    ? v.map(canonical)
    : v && typeof v === "object"
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, canonical(v[k])]),
        )
      : v;
const sha = (v) =>
  createHash("sha256")
    .update(JSON.stringify(canonical(v)))
    .digest("hex");
const normal = (s) => s.trim().toLowerCase().replace(/\s+/g, " ");
const protectedPath =
  /auth|session|billing|payment|secret|credent|permission|token|privacy|security|migrat|deploy|release|infra|account|sync|crypto|preload|electron|acp|test|fixture|spec/i;
function safe(spec) {
  return (
    spec.risk === "low" &&
    spec.files.length > 0 &&
    spec.files.every(
      (f) =>
        !protectedPath.test(f) &&
        /^(?:ui\/[a-zA-Z0-9_-]+\.(?:css|tsx?|ts)|docs\/[a-zA-Z0-9_-]+\.md|README\.md)$/.test(
          f,
        ),
    )
  );
}
function validate(spec) {
  requireThat(
    spec &&
      nonempty(spec.title) &&
      nonempty(spec.component) &&
      nonempty(spec.symptom) &&
      Array.isArray(spec.acceptance) &&
      spec.acceptance.length &&
      spec.acceptance.every(nonempty) &&
      Array.isArray(spec.files) &&
      spec.files.every(nonempty),
    "Incomplete issue",
  );
}
const fingerprint = (spec) =>
  sha([normal(spec.component), normal(spec.symptom)]);
const preMerge = ["ready", "working", "verifying", "critiquing", "review"];
function reset(item) {
  item.phase = "inbox";
  for (const f of [
    "approval",
    "run",
    "candidate",
    "evidence",
    "critique",
    "merge",
    "release",
  ])
    delete item[f];
}
function advance(board, source) {
  board.source = source;
  for (const item of Object.values(board.issues)) {
    if (preMerge.includes(item.phase)) reset(item);
    else if (item.phase === "merged") item.phase = "stale";
  }
}
export function createBoard({ source, live, capCents = 0 }) {
  requireThat(
    commit(source) && commit(live) && cents(capCents),
    "Invalid campaign",
  );
  return {
    rev: 0,
    source,
    live,
    capCents,
    reservedCents: 0,
    paused: false,
    issues: {},
    events: {},
  };
}
export function digest(board, key) {
  requireThat(Object.hasOwn(board.issues, key), "Unknown issue");
  const i = board.issues[key];
  return sha({
    key,
    source: board.source,
    live: board.live,
    spec: i.spec,
    attempt: i.attempts,
    phase: i.phase,
    candidate: i.candidate,
    evidence: i.evidence,
    critique: i.critique,
    merge: i.merge,
  });
}
export function apply(board, event) {
  const e = structuredClone(event);
  requireThat(keyOK(e.id), "Invalid event ID");
  const signature = sha(e);
  if (Object.hasOwn(board.events, e.id)) {
    requireThat(board.events[e.id] === signature, "Event ID reused");
    return board;
  }
  requireThat(e.rev === board.rev, "Stale revision");
  const b = structuredClone(board);
  const { key, role, type } = e;
  const actor = (...roles) => requireThat(roles.includes(role), "Role denied");
  const item = Object.hasOwn(b.issues, key) ? b.issues[key] : undefined;
  const phase = (...allowed) =>
    requireThat(item && allowed.includes(item.phase), "Wrong phase");
  const approve = () => {
    actor("human");
    requireThat(e.digest === digest(b, key), "Approval expired");
  };
  const current = () =>
    requireThat(
      item.run === e.run &&
        commit(e.candidate) &&
        item.candidate === e.candidate,
      "Wrong candidate",
    );
  const retry = () => {
    item.phase = item.attempts < 2 ? "ready" : "blocked";
  };
  if (b.paused)
    requireThat(
      [
        "rollback",
        "resume",
        "report",
        "health",
        "source",
        "invalidate",
      ].includes(type),
      "Paused",
    );
  switch (type) {
    case "pause":
      actor("human");
      b.paused = true;
      break;
    case "resume":
      actor("human");
      requireThat(!b.rollback, "Resolve regression first");
      b.paused = false;
      break;
    case "source":
      actor("repository");
      requireThat(commit(e.source), "Invalid source");
      if (e.source !== b.source) advance(b, e.source);
      break;
    case "report": {
      actor("human", "research", "critic", "verifier", "monitor");
      validate(e.spec);
      if (e.parent !== undefined)
        requireThat(Object.hasOwn(b.issues, e.parent), "Unknown parent");
      const existing = Object.values(b.issues).find(
        (i) => fingerprint(i.spec) === fingerprint(e.spec),
      );
      if (existing) {
        if (
          e.parent &&
          existing !== b.issues[e.parent] &&
          !existing.parents.includes(e.parent)
        )
          existing.parents.push(e.parent);
        existing.sightings++;
        break;
      }
      requireThat(keyOK(key) && !item, "Issue ID reused");
      b.issues[key] = {
        spec: e.spec,
        phase: "inbox",
        parents: e.parent ? [e.parent] : [],
        sightings: 1,
        attempts: 0,
      };
      break;
    }
    case "edit":
      actor("human");
      phase("inbox", ...preMerge);
      validate(e.spec);
      requireThat(
        !Object.values(b.issues).some(
          (i) => i !== item && fingerprint(i.spec) === fingerprint(e.spec),
        ),
        "Duplicate issue",
      );
      reset(item);
      item.spec = e.spec;
      break;
    case "start":
      phase("inbox");
      approve();
      requireThat(safe(item.spec), "Requires separate human handling");
      requireThat(
        cents(e.cents) && e.cents <= b.capCents - b.reservedCents,
        "Over budget",
      );
      item.approval = { digest: e.digest, cents: e.cents };
      item.phase = "ready";
      break;
    case "reserve": {
      actor("scheduler");
      phase("ready");
      const cost = item.approval.cents;
      requireThat(cost <= b.capCents - b.reservedCents, "Over budget");
      requireThat(item.attempts < 2, "Attempt cap");
      b.reservedCents += cost;
      item.run = e.id;
      item.attempts++;
      item.phase = "working";
      delete item.candidate;
      delete item.evidence;
      delete item.critique;
      break;
    }
    case "candidate":
      actor("repository");
      phase("working");
      requireThat(
        e.run === item.run &&
          e.base === b.source &&
          commit(e.candidate) &&
          e.candidate !== b.source,
        "Wrong base or run",
      );
      requireThat(
        e.risk === "low" &&
          Array.isArray(e.files) &&
          e.files.length &&
          e.files.every((f) => item.spec.files.includes(f)),
        "Scope violation",
      );
      item.candidate = e.candidate;
      item.phase = "verifying";
      break;
    case "verify":
      actor("verifier");
      phase("verifying");
      current();
      requireThat(
        hash(e.evidence) && typeof e.passed === "boolean",
        "Incomplete evidence",
      );
      item.evidence = e.evidence;
      if (e.passed) item.phase = "critiquing";
      else retry();
      break;
    case "critique":
      actor("critic");
      phase("critiquing");
      current();
      requireThat(
        e.evidence === item.evidence &&
          hash(e.critique) &&
          ["approve", "revise", "block"].includes(e.verdict),
        "Review mismatch",
      );
      item.critique = e.critique;
      if (e.verdict === "revise") retry();
      else item.phase = e.verdict === "approve" ? "review" : "blocked";
      break;
    case "invalidate":
      actor("verifier", "human");
      phase("review", "critiquing", "merged");
      if (item.phase === "merged") item.phase = "blocked";
      else {
        delete item.critique;
        delete item.evidence;
        item.phase = "verifying";
      }
      break;
    case "merge":
      phase("review");
      approve();
      item.merge = e.digest;
      item.phase = "merging";
      advance(b, item.candidate);
      item.phase = "merged";
      break;
    case "release":
      phase("merged");
      approve();
      requireThat(item.candidate === b.source, "Stale release");
      requireThat(
        !Object.values(b.issues).some((i) => i.phase === "monitoring"),
        "Observation in progress",
      );
      item.release = e.digest;
      item.previous = b.live;
      b.live = b.source;
      item.phase = "monitoring";
      break;
    case "health":
      actor("monitor");
      phase("monitoring");
      requireThat(
        e.candidate === b.live &&
          item.candidate === b.live &&
          typeof e.healthy === "boolean" &&
          hash(e.evidence),
        "Health mismatch",
      );
      item.health = e.evidence;
      if (e.healthy) item.phase = "done";
      else {
        item.phase = "regression";
        b.paused = true;
        b.rollback = {
          key,
          from: b.live,
          to: item.previous,
          evidence: e.evidence,
        };
      }
      break;
    case "rollback":
      actor("human");
      phase("regression");
      requireThat(
        b.rollback?.key === key &&
          e.from === b.live &&
          e.to === b.rollback.to &&
          e.evidence === b.rollback.evidence,
        "Wrong rollback",
      );
      b.live = e.to;
      delete b.rollback;
      item.phase = "reverted";
      break;
    default:
      throw Error("Unknown event");
  }
  b.rev++;
  b.events[e.id] = signature;
  return b;
}
