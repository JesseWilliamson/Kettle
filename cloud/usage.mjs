// Per-account monthly usage and limits. Counters live in one small S3 object
// per account and month, updated with compare-and-swap so concurrent Lambda
// invocations never lose an increment.
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";

const num = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
export function limitsFromEnv(env = process.env) {
  return {
    aiMonthlyUsd: num(env.AI_MONTHLY_USD, 20),
    aiDailyTurns: num(env.AI_DAILY_TURNS, 200),
    mcpDailyCalls: num(env.MCP_DAILY_CALLS, 5000),
    storageBytes: num(env.STORAGE_BYTES, 5 * 1024 ** 3),
    files: 50000,
    agents: 20,
  };
}
// USD per million tokens: Claude API list prices for Claude Opus 5.6.
export const RATES = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
export function cost(usage) {
  return (
    ((usage.input_tokens || 0) * RATES.input +
      (usage.output_tokens || 0) * RATES.output +
      (usage.cache_read_input_tokens || 0) * RATES.cacheRead +
      (usage.cache_creation_input_tokens || 0) * RATES.cacheWrite) /
    1e6
  );
}

export class LimitReached extends Error {}

export function createUsage({ s3, bucket, limits = limitsFromEnv(), now = () => new Date() }) {
  const period = () => {
    const d = now();
    return { month: d.toISOString().slice(0, 7), day: d.toISOString().slice(8, 10) };
  };
  const key = (account, month) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/usage/" + month + ".json";
  };
  const empty = (month) => ({
    month,
    ai: { usd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0, days: {} },
    mcp: { calls: 0, days: {} },
  });
  async function load(account) {
    const { month } = period();
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key(account, month) }));
      return { doc: { ...empty(month), ...JSON.parse(await r.Body.transformToString()) }, etag: r.ETag };
    } catch (e) {
      if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return { doc: empty(month), etag: undefined };
      throw e;
    }
  }
  async function update(account, change) {
    for (let attempt = 0; attempt < 6; attempt++) {
      const { doc, etag } = await load(account);
      const result = change(doc, period());
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key(account, doc.month),
            Body: JSON.stringify(doc),
            ContentType: "application/json",
            ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
          }),
        );
        return result;
      } catch (e) {
        if (![409, 412].includes(e?.$metadata?.httpStatusCode)) throw e;
      }
    }
    throw Error("Usage is busy. Retry shortly.");
  }

  // Reserves one chat turn, refusing it when either AI limit is reached.
  function startTurn(account) {
    return update(account, (doc, { day }) => {
      if (doc.ai.usd >= limits.aiMonthlyUsd)
        throw new LimitReached(
          "The monthly AI budget of $" + limits.aiMonthlyUsd.toFixed(2) + " is used up. It resets on the 1st (UTC).",
        );
      if ((doc.ai.days[day] || 0) >= limits.aiDailyTurns)
        throw new LimitReached("Today's limit of " + limits.aiDailyTurns + " AI requests is reached. It resets at midnight UTC.");
      doc.ai.turns++;
      doc.ai.days[day] = (doc.ai.days[day] || 0) + 1;
    });
  }
  // Records one model response. Returns whether the budget still has room.
  function recordModel(account, usage) {
    return update(account, (doc) => {
      doc.ai.usd += cost(usage);
      doc.ai.input += usage.input_tokens || 0;
      doc.ai.output += usage.output_tokens || 0;
      doc.ai.cacheRead += usage.cache_read_input_tokens || 0;
      doc.ai.cacheWrite += usage.cache_creation_input_tokens || 0;
      return doc.ai.usd < limits.aiMonthlyUsd;
    });
  }
  function countMcp(account) {
    return update(account, (doc, { day }) => {
      if ((doc.mcp.days[day] || 0) >= limits.mcpDailyCalls)
        throw new LimitReached("Today's limit of " + limits.mcpDailyCalls + " agent tool calls is reached. It resets at midnight UTC.");
      doc.mcp.calls++;
      doc.mcp.days[day] = (doc.mcp.days[day] || 0) + 1;
    });
  }
  async function summary(account, { manifest, agents }) {
    const { doc } = await load(account);
    const { day } = period();
    const files = Object.values(manifest.files);
    return {
      month: doc.month,
      ai: {
        usd: Math.round(doc.ai.usd * 10000) / 10000,
        budgetUsd: limits.aiMonthlyUsd,
        today: doc.ai.days[day] || 0,
        dailyTurns: limits.aiDailyTurns,
        turns: doc.ai.turns,
        tokens: { input: doc.ai.input, output: doc.ai.output, cacheRead: doc.ai.cacheRead, cacheWrite: doc.ai.cacheWrite },
      },
      mcp: { today: doc.mcp.days[day] || 0, daily: limits.mcpDailyCalls, month: doc.mcp.calls },
      storage: {
        bytes: files.reduce((n, f) => n + f.s, 0),
        limitBytes: limits.storageBytes,
        files: files.length,
        fileLimit: limits.files,
      },
      agents: { count: agents, limit: limits.agents },
    };
  }
  return { load, startTurn, recordModel, countMcp, summary, limits };
}
