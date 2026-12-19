import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import { neon } from "@neondatabase/serverless";

const model = "gpt-5-4-nano";
const maxTokens = 1600;
export const maxBody = 128 * 1024;
const maxText = 96 * 1024;
// Full input rate even on cache hits. See AI.md before changing model or rates.
const micros = (input, output) => Math.ceil((20 * input + 125 * output) / 100);

let cached;
export function serviceFromSecret(secret, request = globalThis.fetch) {
  const {
    DATABASE_URL,
    NEON_AI_GATEWAY_BASE_URL: host,
    NEON_AI_GATEWAY_TOKEN: token,
  } = secret;
  if (
    typeof host !== "string" ||
    !/^https:\/\/br-[a-z0-9-]+-api\.ai\.(?:c-\d+\.)?[a-z0-9-]+\.aws\.neon\.tech$/.test(
      host,
    ) ||
    typeof token !== "string" ||
    !/^\S+$/.test(token) ||
    typeof DATABASE_URL !== "string" ||
    !/^postgres(ql)?:$/.test(new URL(DATABASE_URL).protocol) ||
    !new URL(DATABASE_URL).hostname.endsWith(".neon.tech")
  )
    throw Error("Invalid Neon AI configuration");
  const db = neon(DATABASE_URL);
  return {
    query: (sql, params) =>
      db.query(sql, params, {
        fetchOptions: { signal: AbortSignal.timeout(3500), redirect: "error" },
      }),
    complete: (payload) =>
      request(host + "/v1/chat/completions", {
        method: "POST",
        redirect: "error",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + token,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(17000),
      }),
  };
}

async function loadService() {
  const arn = process.env.NEON_AI_SECRET_ARN;
  if (!arn) throw Error("Hosted AI disabled");
  if (cached?.arn === arn && cached.until > Date.now()) return cached.service;
  const client = new SecretsManagerClient({ maxAttempts: 1 });
  const secret = await client.send(
    new GetSecretValueCommand({ SecretId: arn }),
    {
      abortSignal: AbortSignal.timeout(2000),
    },
  );
  const service = serviceFromSecret(JSON.parse(secret.SecretString));
  cached = { arn, service, until: Date.now() + 60000 };
  return service;
}

function valid(body) {
  if (!body || Object.keys(body).length !== 1 || !Array.isArray(body.messages))
    return false;
  const m = body.messages;
  return (
    m.length <= 9 &&
    m.length % 2 === 1 &&
    m.every(
      (msg, i) =>
        msg &&
        Object.keys(msg).length === 2 &&
        msg.role === (i % 2 ? "assistant" : "user") &&
        typeof msg.content === "string" &&
        msg.content.trim().length > 0,
    )
  );
}

// A timeout or missing usage leaves the full reservation in place. Never retry
// a model request automatically, including if the settlement write fails.
export async function aiRequest(account, body, prompt, load = loadService) {
  const error = (status, error) => ({ status, body: { error } });
  const usageOnly = body === undefined;
  if (!usageOnly && !valid(body)) return error(400, "invalid_messages");
  const inputBytes = usageOnly
    ? 0
    : body.messages.reduce((n, m) => n + Buffer.byteLength(m.content), 0);
  if (inputBytes > maxText) return error(413, "too_large");
  // One token per UTF-8 byte plus framing headroom for at most ten messages.
  const hold = usageOnly
    ? 0
    : micros(inputBytes + Buffer.byteLength(prompt) + 512, maxTokens);
  let service, admission;
  try {
    service = await load();
    const [row] = await service.query(
      "select kettle_ai.admit($1, $2) as result",
      [account, hold],
    );
    admission = row.result;
    if (!admission?.usage) throw Error();
    if (usageOnly) return { status: 200, body: admission.usage };
    if (admission.error)
      return {
        status: 429,
        retryAfter: admission.retryAfter,
        body: { error: admission.error, usage: admission.usage },
      };
    if (!admission.ticket) throw Error();
  } catch {
    return error(503, "ai_unavailable");
  }

  const settle = async (amount) => {
    try {
      await service.query("select kettle_ai.settle($1, $2, $3)", [
        account,
        admission.ticket,
        amount,
      ]);
    } catch {
      // The original hold remains charged if the database is unreachable.
    }
  };
  try {
    const r = await service.complete({
      model,
      max_tokens: maxTokens,
      stream: false,
      messages: [{ role: "system", content: prompt }, ...body.messages],
    });
    if (!r.ok) {
      await r.body?.cancel();
      if ([400, 401, 403, 404, 429].includes(r.status)) await settle(0);
      return error(503, r.status === 429 ? "gateway_busy" : "ai_unavailable");
    }
    const data = await r.json();
    const { prompt_tokens: input, completion_tokens: output } =
      data?.usage ?? {};
    if (
      Number.isSafeInteger(input) &&
      input > 0 &&
      Number.isSafeInteger(output) &&
      output >= 0
    )
      await settle(micros(input, output));
    const choice = data?.choices?.[0];
    const content = choice?.message?.content;
    if (choice?.finish_reason === "length") return error(502, "reply_limit");
    if (typeof content !== "string" || !content.trim())
      return error(502, "no_reply");
    return { status: 200, body: { message: { content } } };
  } catch {
    return error(502, "gateway_failed");
  }
}
