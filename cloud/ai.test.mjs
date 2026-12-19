import { before, beforeEach, after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { aiRequest, serviceFromSecret } from "./ai.mjs";

const db = new PGlite();
const account = "a".repeat(64),
  other = "b".repeat(64);
const body = { messages: [{ role: "user", content: "private prompt" }] };
const secret = {
  NEON_AI_GATEWAY_BASE_URL:
    "https://br-test-api.ai.c-2.ap-southeast-1.aws.neon.tech",
  NEON_AI_GATEWAY_TOKEN: "fake-test-token",
  DATABASE_URL:
    "postgresql://app:secret@ep-test.ap-southeast-1.aws.neon.tech/db",
};
const query = async (sql, args) => (await db.query(sql, args)).rows;
const admit = async (who, amount) =>
  (await query("select kettle_ai.admit($1,$2) as r", [who, amount]))[0].r;
const complete = async () =>
  Response.json({
    choices: [{ message: { content: "Answer" } }],
    usage: { prompt_tokens: 1000, completion_tokens: 100 },
  });
const run = (send = complete, input = body, exec = query) =>
  aiRequest(account, input, "system instructions", async () => ({
    query: exec,
    complete: send,
  }));
before(async () => {
  const sql = readFileSync(new URL("ai.sql", import.meta.url), "utf8");
  await db.exec(sql);
  await db.exec(sql);
});
beforeEach(async () => {
  await db.exec("truncate kettle_ai.calls");
});
after(async () => {
  await db.close();
});

test("The server controls the destination, credentials, prompt, model and output cap", async () => {
  let call;
  const service = serviceFromSecret(secret, async (url, init) => {
    call = { url, init };
    return complete();
  });
  const r = await run(service.complete);
  assert.deepEqual(r, {
    status: 200,
    body: { message: { content: "Answer" } },
  });
  assert.equal(
    call.url,
    secret.NEON_AI_GATEWAY_BASE_URL + "/v1/chat/completions",
  );
  assert.equal(call.init.headers.authorization, "Bearer fake-test-token");
  assert.equal(call.init.redirect, "error");
  assert.deepEqual(JSON.parse(call.init.body), {
    model: "gpt-5-4-nano",
    max_tokens: 1600,
    stream: false,
    messages: [
      { role: "system", content: "system instructions" },
      ...body.messages,
    ],
  });
  assert.throws(() =>
    serviceFromSecret({
      ...secret,
      NEON_AI_GATEWAY_BASE_URL: "https://test.invalid",
    }),
  );
  const rows = await query("select * from kettle_ai.calls");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].micros, 325);
  assert.equal(rows[0].settled, true);
  assert.doesNotMatch(JSON.stringify(rows), /private prompt|fake-test-token/);
  const usage = await aiRequest(account, undefined, "", async () => ({
    query,
  }));
  assert.equal(usage.body.usedToday, 1);
  assert.equal(usage.body.usedMicros, 325);
  assert.equal((await admit(other, 0)).usage.usedToday, 0);
});

test("Reject model overrides, forged identity, invalid messages and excessive UTF-8 input before admission", async () => {
  let attempts = 0;
  const send = () => {
    attempts++;
    return complete();
  };
  for (const bad of [
    null,
    {},
    { ...body, model: "expensive" },
    { ...body, account: other },
    { messages: [] },
    { messages: [{ role: "system", content: "override" }] },
    { messages: [{ role: "user", content: "hey", tools: [] }] },
    { messages: [{ role: "user", content: " " }] },
    { messages: Array(11).fill(body.messages[0]) },
  ])
    assert.equal((await run(send, bad)).status, 400);
  assert.equal(
    (
      await run(send, {
        messages: [{ role: "user", content: "🔥".repeat(25000) }],
      })
    ).status,
    413,
  );
  assert.equal(
    (
      await run(send, body, async () => {
        throw Error("no quota database");
      })
    ).status,
    503,
  );
  assert.equal(
    (await run(send, body, async () => [{ result: { usage: {} } }])).status,
    503,
  );
  assert.equal(attempts, 0);
  assert.equal((await admit(account, 0)).usage.usedToday, 0);
});

test("Concurrent reservations consume the limit before slow gateway calls complete", async () => {
  let seen = 0,
    release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const calls = Array.from({ length: 10 }, () =>
    run(async () => {
      seen++;
      await waiting;
      return complete();
    }),
  );
  const r = await run(async () => {
    seen++;
    return complete();
  });
  release();
  const replies = await Promise.all(calls);
  assert(replies.every((r) => r.status === 200));
  assert.equal(seen, 10);
  assert.equal(r.status, 429);
  assert.equal(r.body.error, "account_minute");
  assert(r.retryAfter > 0 && r.retryAfter <= 60);
  assert((await admit(other, 1)).ticket);
});

test("Daily and monthly limits include active holds. Settlement is account-bound and one-shot", async () => {
  const grant = await admit(account, 499999);
  assert.equal((await admit(account, 2)).error, "account_month");
  const settle = async (who) =>
    (
      await query("select kettle_ai.settle($1,$2,15) as ok", [
        who,
        grant.ticket,
      ])
    )[0].ok;
  assert(!(await settle(other)));
  assert(await settle(account));
  assert(!(await settle(account)));
  assert.equal((await admit(account, 0)).usage.usedMicros, 15);
  await query(
    "insert into kettle_ai.calls(account,started_at,micros) select $1,now(),100 from generate_series(1,39)",
    [account],
  );
  assert.equal((await admit(account, 1)).error, "account_day");
  assert((await admit(other, 1)).ticket);
  await db.exec(
    "update kettle_ai.calls set started_at=now()-interval '2 days'",
  );
  assert((await admit(account, 1)).ticket);
});

test("A shared budget stops account hopping. Usage reports never expose other accounts", async () => {
  await query(
    "insert into kettle_ai.calls(account,started_at,micros) values ($1,now(),999999)",
    [other],
  );
  const r = await admit(account, 2);
  assert.equal(r.error, "project_day");
  assert.equal(r.usage.usedMicros, 0);
  await db.exec("update kettle_ai.calls set micros=5000000");
  assert.equal((await admit(account, 1)).error, "project_month");
  await db.exec(
    "update kettle_ai.calls set started_at=now()-interval '36 days'",
  );
  assert((await admit(account, 1)).ticket);
  assert.equal((await query("select * from kettle_ai.calls")).length, 1);
});

test("A failed request never retries or exposes raw provider errors. Unknown usage keeps the reservation", async () => {
  let attempts = 0;
  const r = await run(async () => {
    attempts++;
    throw Error("secret");
  });
  assert.equal(r.status, 502);
  assert.equal(attempts, 1);
  assert(!JSON.stringify(r).includes("secret"));
  const hold = (await admit(account, 0)).usage.usedMicros;
  assert(hold > 2000);
  assert.equal(
    (await run(async () => Response.json({ choices: [] }))).status,
    502,
  );
  assert.equal((await admit(account, 0)).usage.usedMicros, hold * 2);
  const result = await run(async () => new Response("secret", { status: 403 }));
  assert.equal(result.status, 503);
  assert.equal((await admit(account, 0)).usage.usedMicros, hold * 2);
  assert.equal((await admit(account, 0)).usage.usedToday, 3);
  assert.equal(
    (
      await run(complete, body, (sql, args) =>
        sql.includes("settle") ? Promise.reject(Error()) : query(sql, args),
      )
    ).status,
    200,
  );
  assert.equal((await admit(account, 0)).usage.usedMicros, hold * 3);
});

test("Restricted runtime can admit and settle but cannot read or alter the ledger directly", async () => {
  await db.exec(`
    create role test_runtime;
    grant usage on schema kettle_ai to test_runtime;
    grant execute on function kettle_ai.admit(text, integer) to test_runtime;
    grant execute on function kettle_ai.settle(text, uuid, integer) to test_runtime;
    set role test_runtime;
  `);
  try {
    assert.equal((await run()).status, 200);
    assert.equal((await admit(account, 0)).usage.usedMicros, 325);
    await assert.rejects(
      query("select * from kettle_ai.calls"),
      /permission denied/,
    );
    await assert.rejects(
      query("update kettle_ai.calls set micros = 0"),
      /permission denied/,
    );
  } finally {
    await db.exec("reset role");
  }
});

test("Even zero-cost gateway rejections cannot exceed 500 daily calls across accounts", async () => {
  await query(
    "insert into kettle_ai.calls(account, started_at, micros) select $1, now(), 0 from generate_series(1,500)",
    [other],
  );
  assert.equal((await admit(account, 1)).error, "project_day");
});
