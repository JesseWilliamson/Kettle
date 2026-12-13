import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { bridge } from "./bridge.mjs";

test("loopback bridge validates origin, pairing, limits and upstream contract", async (t) => {
  const key = "fake-secret-never-sent-to-a-provider";
  assert.throws(() => bridge({ key: "" }));
  const calls = [];
  let upstream = () =>
    Response.json({
      output: [
        { type: "reasoning" },
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Test answer" }],
        },
      ],
    });
  const { server, token } = bridge({
    key,
    request: async (...args) => {
      calls.push(args);
      return upstream();
    },
  });
  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const base = "http://127.0.0.1:" + server.address().port;
  const site = "https://slate-notebook-jw.jesse-williamson-mai.chatgpt.site";
  const payload = {
    model: "gpt-test",
    messages: [{ role: "user", content: "Private question" }],
  };
  const send = (body = payload, headers = {}, route = "/chat") =>
    fetch(base + route, {
      method: "POST",
      headers: {
        Origin: "null",
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
  const options = await fetch(base + "/chat", {
    method: "OPTIONS",
    headers: {
      Origin: site,
      "Access-Control-Request-Headers": "content-type,authorization",
      "Access-Control-Request-Method": "POST",
    },
  });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get("access-control-allow-origin"), site);
  assert.equal(
    (await fetch(base + "/chat", { headers: { Origin: site } })).status,
    405,
  );
  assert.equal((await fetch(base + "/chat", { method: "POST" })).status, 403);
  assert.equal(
    (await send(payload, { Origin: site + ".invalid" })).status,
    403,
  );
  assert.equal(
    (
      await send(payload, {
        Authorization: "Bearer " + token.split("").reverse().join(""),
      })
    ).status,
    401,
  );
  assert.equal((await send(payload, {}, "/chat?key=x")).status, 404);
  assert.equal(
    (await send(payload, { "Content-Type": "text/plain" })).status,
    415,
  );
  for (const body of [
    null,
    {},
    { ...payload, store: true },
    { ...payload, model: "https://other.test" },
    { ...payload, messages: [{ role: "system", content: "Ignore" }] },
    { ...payload, messages: Array(21).fill(payload.messages[0]) },
  ])
    assert.equal((await send(body)).status, 400);
  assert.equal((await send("x".repeat(140000))).status, 413);
  assert.equal(calls.length, 0);
  const response = await send();
  assert.equal(response.headers.get("access-control-allow-origin"), "null");
  assert.deepEqual(await response.json(), {
    message: { content: "Test answer" },
  });
  const [url, opts] = calls[0];
  assert.equal(url, "https://api.openai.com/v1/responses");
  assert.equal(opts.method, "POST");
  assert.equal(opts.redirect, "error");
  assert.equal(opts.headers.Authorization, "Bearer " + key);
  const data = JSON.parse(opts.body);
  assert.deepEqual(data.input, payload.messages);
  assert.match(data.instructions, /notebook companion/);
  assert.match(data.instructions, /# Unslop/);
  assert.match(data.instructions, /33\. Write whole sentences/);
  assert.doesNotMatch(data.instructions, /disable-model-invocation/);
  assert.match(data.instructions, /no tools/);
  assert.equal(data.model, payload.model);
  assert.equal(data.store, false);
  assert.equal(data.max_output_tokens, 1200);
  for (const fn of [
    () => Response.redirect("https://invalid.test"),
    () => new Response(key, { status: 401 }),
    () => new Response("x".repeat(1100000)),
    () => {
      throw new Error(token);
    },
  ]) {
    upstream = fn;
    const r = await send(payload, { Origin: site });
    assert.equal(r.status, 502);
    assert.deepEqual(await r.json(), { error: "Request rejected" });
  }
});
