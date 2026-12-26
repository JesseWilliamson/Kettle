// Per-account monthly usage and limits. Counters live in one small S3 object
// per account and month, updated with compare-and-swap so concurrent Lambda
// invocations never lose an increment.
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { Usage } from "@/lib/schema/usage";
import type { Storage } from "./clients";
import { LimitReached } from "./errors";

export type Limits = ReturnType<typeof limitsFromEnv>;
type Rate = { input: number; output: number; cacheRead: number; cacheWrite: number };
/** Token counts as the Claude API reports them. */
type TokenUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};
type Attempt = TokenUsage & { model?: string | null };
export type ModelUsage = TokenUsage & { iterations?: unknown; server_tool_use?: { web_search_requests?: number | null } | null };
type UsageDoc = {
  month: string;
  ai: Rate & { usd: number; turns: number; days: Record<string, number> };
  mcp: { calls: number; days: Record<string, number> };
  /** Passes for the speech service. Absent until the first of the month. */
  voice?: { days: Record<string, number> };
};

/** Passes for the speech service in a day: one for each dictation, and for a turn
    of a conversation one to hear it and one to read the reply. */
export const VOICE_PASSES = 500;

const num = (v: string | undefined, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
};
export function limitsFromEnv(env: Record<string, string | undefined> = process.env) {
  return {
    aiMonthlyUsd: num(env.AI_MONTHLY_USD, 20),
    aiDailyTurns: num(env.AI_DAILY_TURNS, 200),
    mcpDailyCalls: num(env.MCP_DAILY_CALLS, 5000),
    storageBytes: num(env.STORAGE_BYTES, 5 * 1024 ** 3),
    files: 50000,
    agents: 20,
  };
}
// USD per million tokens, from the Claude API pricing page
// (platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-25).
// cacheWrite is the 5-minute TTL rate, the only one used here. The older
// models are the server-side fallbacks a refused request may be served by.
export const RATES: Record<string, Rate> = {
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  // For prompts of up to 100,000 tokens, which is all it gets here.
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
};
// A model missing from the table is charged the highest listed rates, so the
// budget errs towards stopping early rather than overspending.
const HIGHEST = Object.fromEntries(
  (["input", "output", "cacheRead", "cacheWrite"] as const).map((k) => [k, Math.max(...Object.values(RATES).map((r) => r[k]))]),
) as Rate;
export const ratesFor = (model?: string | null) => RATES[String(model || "").replace(/-\d{8}$/, "")] || HIGHEST;
/** USD per web search, on top of the tokens its results take. */
const SEARCH = 0.01;
const price = (u: TokenUsage, rate: Rate) =>
  ((u.input_tokens || 0) * rate.input +
    (u.output_tokens || 0) * rate.output +
    (u.cache_read_input_tokens || 0) * rate.cacheRead +
    (u.cache_creation_input_tokens || 0) * rate.cacheWrite) /
  1e6;
const attempts = (usage?: ModelUsage | null): Attempt[] =>
  Array.isArray(usage?.iterations) ? usage.iterations.filter((i) => i && typeof i === "object") : [];
// Estimated USD for one response of the requested model. When the response
// lists per-attempt usage (a refused attempt and its server-side fallback),
// every attempt is billed at the rates of the model that made it; the
// top-level usage then covers only the attempt that produced the message.
export function cost(usage: ModelUsage | null | undefined, model: string) {
  if (!usage) return 0;
  const each = attempts(usage);
  const searches = (usage.server_tool_use?.web_search_requests || 0) * SEARCH;
  if (!each.length) return price(usage, ratesFor(model)) + searches;
  return each.reduce((sum, i) => sum + price(i, ratesFor(i.model || model)), searches);
}
// Token totals across every attempt, matching what cost() bills.
function tokens(usage?: ModelUsage | null) {
  const each = attempts(usage);
  const parts: Attempt[] = each.length ? each : [usage || {}];
  const total = (k: keyof TokenUsage) => parts.reduce((n, p) => n + (p[k] || 0), 0);
  return {
    input: total("input_tokens"),
    output: total("output_tokens"),
    cacheRead: total("cache_read_input_tokens"),
    cacheWrite: total("cache_creation_input_tokens"),
  };
}

export function createUsage({
  s3,
  bucket,
  limits = limitsFromEnv(),
  now = () => new Date(),
}: {
  s3: Storage;
  bucket: string;
  limits?: Limits;
  now?: () => Date;
}) {
  const period = () => {
    const d = now();
    return { month: d.toISOString().slice(0, 7), day: d.toISOString().slice(8, 10) };
  };
  const key = (account: string, month: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/usage/" + month + ".json";
  };
  const empty = (month: string): UsageDoc => ({
    month,
    ai: { usd: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0, days: {} },
    mcp: { calls: 0, days: {} },
  });
  async function load(account: string): Promise<{ doc: UsageDoc; etag?: string }> {
    const { month } = period();
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key(account, month) }));
      return { doc: { ...empty(month), ...JSON.parse(await r.Body!.transformToString()) }, etag: r.ETag };
    } catch (e: any) {
      if (e?.name === "NoSuchKey" || e?.$metadata?.httpStatusCode === 404) return { doc: empty(month), etag: undefined };
      throw e;
    }
  }
  async function update<T>(account: string, change: (doc: UsageDoc, period: { month: string; day: string }) => T): Promise<T> {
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
      } catch (e: any) {
        if (![409, 412].includes(e?.$metadata?.httpStatusCode)) throw e;
      }
    }
    throw Error("Usage is busy. Retry shortly.");
  }

  const budgetUsed = () =>
    new LimitReached("The monthly AI budget of $" + limits.aiMonthlyUsd.toFixed(2) + " is used up. It resets on the 1st (UTC).");
  // Reserves one chat turn, refusing it when either AI limit is reached.
  function startTurn(account: string) {
    return update(account, (doc, { day }) => {
      if (doc.ai.usd >= limits.aiMonthlyUsd) throw budgetUsed();
      if ((doc.ai.days[day] || 0) >= limits.aiDailyTurns)
        throw new LimitReached("Today's limit of " + limits.aiDailyTurns + " AI requests is reached. It resets at midnight UTC.");
      doc.ai.turns++;
      doc.ai.days[day] = (doc.ai.days[day] || 0) + 1;
    });
  }
  // Background work (extraction) spends the same budget without using turns.
  async function checkBudget(account: string) {
    const { doc } = await load(account);
    if (doc.ai.usd >= limits.aiMonthlyUsd) throw budgetUsed();
  }
  // Records one model response of the requested model. Returns whether the
  // budget still has room.
  function recordModel(account: string, usage: ModelUsage | null | undefined, model: string) {
    const used = tokens(usage);
    const usd = cost(usage, model);
    return update(account, (doc) => {
      doc.ai.usd += usd;
      doc.ai.input += used.input;
      doc.ai.output += used.output;
      doc.ai.cacheRead += used.cacheRead;
      doc.ai.cacheWrite += used.cacheWrite;
      return doc.ai.usd < limits.aiMonthlyUsd;
    });
  }
  function countMcp(account: string) {
    return update(account, (doc, { day }) => {
      if ((doc.mcp.days[day] || 0) >= limits.mcpDailyCalls)
        throw new LimitReached("Today's limit of " + limits.mcpDailyCalls + " agent tool calls is reached. It resets at midnight UTC.");
      doc.mcp.calls++;
      doc.mcp.days[day] = (doc.mcp.days[day] || 0) + 1;
    });
  }
  function countVoice(account: string) {
    return update(account, (doc, { day }) => {
      const { days } = (doc.voice ??= { days: {} });
      if ((days[day] || 0) >= VOICE_PASSES) throw new LimitReached("Today's limit for voice is reached. It resets at midnight UTC.");
      days[day] = (days[day] || 0) + 1;
    });
  }
  async function summary(
    account: string,
    { manifest, agents }: { manifest: { files: Record<string, { s: number }> }; agents: number },
  ): Promise<Usage> {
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
  return { load, startTurn, checkBudget, recordModel, countMcp, countVoice, summary, limits };
}
