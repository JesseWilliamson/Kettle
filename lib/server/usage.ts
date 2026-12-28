// Per-account monthly usage and limits. Counters live in one small S3 object
// per account and month, updated with compare-and-swap so concurrent Lambda
// invocations never lose an increment.
import { randomBytes } from "node:crypto";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { Usage } from "@/lib/schema/usage";
import type { VoiceUsed } from "@/lib/schema/voice";
import type { Storage } from "./clients";
import type { VoiceUse } from "./elevenlabs";
import { LimitReached } from "./errors";

export type Limits = ReturnType<typeof limitsFromEnv>;
type Rate = { input: number; output: number; cacheRead: number; cacheWrite: number };
/** `long`: how many times more a prompt of over 100,000 tokens costs. */
type ModelRate = Rate & { long?: number };
/** Token counts as the Claude API reports them. */
type TokenUsage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  /** The part of those kept for an hour. */
  cache_creation?: { ephemeral_1h_input_tokens?: number | null } | null;
};
type Attempt = TokenUsage & { model?: string | null };
export type ModelUsage = TokenUsage & {
  /** What OpenRouter charged (USD). */
  cost?: number | null;
  iterations?: unknown;
  server_tool_use?: { web_search_requests?: number | null } | null;
};
type UsageDoc = {
  month: string;
  ai: Rate & { usd: number; turns: number; days: Record<string, number> };
  mcp: { calls: number; days: Record<string, number> };
  /** The speech service. Absent until the first pass of the month; before
      26 December 2026 only `days` was kept. */
  voice?: VoiceDoc;
  /** What the teacher had looked up on the web, by day. Absent until the first of the month. */
  lookups?: { days: Record<string, number> };
  /** Phrases whose sounds were asked for, by day. */
  sounds?: { days: Record<string, number> };
  /** How often handwriting on the whiteboard was read, in the newest hour that it was. */
  readings?: { hour: string; count: number };
};
/** A pass, or a phrase that the server had said itself (speaking.ts). */
type SpeechUse = VoiceUse | "phrase";
type VoiceDoc = {
  /** Passes given, by day. */
  days: Record<string, number>;
  usd?: number;
  /** Sound heard (s) and characters read. */
  seconds?: number;
  characters?: number;
  /** Passes nobody has said yet what they were used for. `at`: when given (ms).
      `terms`: with key terms, which cost extra. */
  open?: Record<string, { use: SpeechUse; at: number; terms?: true }>;
  /** Passes this month of which nobody ever said it. */
  lost?: number;
};
/** What the page says it used, as far as it makes sense. */
export const voiceUsed = (value: unknown): VoiceUsed[] =>
  (Array.isArray(value) ? value.slice(0, 100) : []).filter((v) => typeof v?.id === "string" && Number.isFinite(v.amount) && v.amount >= 0);

/** Passes for the speech service in a day: one for each dictation, for a turn of a
    conversation one to hear it and one to read the reply, and one for a phrase
    that nobody has heard yet. */
export const VOICE_PASSES = 500;
/** Things looked up on the web for replies in a day, at a few cents each. */
export const LOOKUPS = 30;
/** Phrases to practise in a day. The page asks once for each. */
export const SOUNDS_A_DAY = 1_000;
/** Times that handwriting is read in an hour. Writing without a break comes to about 200 in a lesson of half an hour. */
export const READINGS_AN_HOUR = 300;
/** The longest text that is said as one phrase. */
export const LONGEST_PHRASE = 600;
/** The most one connection is charged for: a pass to hear ends after 600 s, and
    the longest reply is read in far fewer characters. */
const MOST = { hear: 600, speak: 20_000, phrase: LONGEST_PHRASE };
/** When nobody has said it by then, the connection is over and the page is gone:
    15 minutes to open it, and the longest reply. */
const SETTLES_MS = 45 * 60_000;
/** What such a pass is charged for. A few a month are crashes and dead batteries,
    and cost what a turn does. More are a page that keeps silent. */
const LOST = { some: 10, usual: { hear: 30, speak: 500, phrase: 20 }, more: { hear: 600, speak: 2_000, phrase: LONGEST_PHRASE } };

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
// (platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-26).
// cacheWrite is for 5 minutes; for an hour it is twice the input rate. The older
// models are the server-side fallbacks a refused request may be served by.
export const RATES: Record<string, ModelRate> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2, cacheWrite: 10 },
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, long: 5 },
  // Through OpenRouter, for when it doesn't say what a request cost. What Kimi
  // costs depends on who runs it: this is its maker's price.
  "moonshotai/kimi-k3.1-pro": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2 },
  "openai/gpt-6.3-astra": { input: 8, output: 40, cacheRead: 0.4, cacheWrite: 10 },
  "openai/gpt-6.2-sol": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "openai/gpt-6.1-terra": { input: 1, output: 5, cacheRead: 0.05, cacheWrite: 1.25 },
  "openai/gpt-6-luna": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
};
// A model missing from the table is charged the highest listed rates, so the
// budget errs towards stopping early rather than overspending.
const HIGHEST = Object.fromEntries(
  (["input", "output", "cacheRead", "cacheWrite"] as const).map((k) => [k, Math.max(...Object.values(RATES).map((r) => r[k]))]),
) as ModelRate;
export const ratesFor = (model?: string | null) => RATES[String(model || "").replace(/-\d{8}$/, "")] || HIGHEST;
// USD at ElevenLabs, from elevenlabs.io/pricing/api (checked 2026-12-27): Scribe v3
// Live $0.22 an hour and $0.05 more with key terms, and per 1,000 characters Eleven
// v4 Turbo $0.04, which reads replies, and Eleven v4 $0.08, which says phrases.
export const VOICE_RATES = { hear: 0.22 / 3600, terms: 0.05 / 3600, speak: 0.04 / 1000, phrase: 0.08 / 1000 };
/** USD per web search, on top of the tokens its results take. */
const SEARCH = 0.01;
const LONG_PROMPT = 100_000;
function price(u: TokenUsage, rate: ModelRate) {
  const [input, read, written] = [u.input_tokens || 0, u.cache_read_input_tokens || 0, u.cache_creation_input_tokens || 0];
  const hour = Math.min(written, u.cache_creation?.ephemeral_1h_input_tokens || 0);
  const usd = input * rate.input + (u.output_tokens || 0) * rate.output + read * rate.cacheRead + (written - hour) * rate.cacheWrite + hour * 2 * rate.input;
  return (usd * (input + read + written > LONG_PROMPT ? (rate.long ?? 1) : 1)) / 1e6;
}
const attempts = (usage?: ModelUsage | null): Attempt[] =>
  Array.isArray(usage?.iterations) ? usage.iterations.filter((i) => i && typeof i === "object") : [];
// Estimated USD for one response of the requested model. When the response
// lists per-attempt usage (a refused attempt and its server-side fallback),
// every attempt is billed at the rates of the model that made it; the
// top-level usage then covers only the attempt that produced the message.
export function cost(usage: ModelUsage | null | undefined, model: string) {
  if (!usage) return 0;
  if (typeof usage.cost === "number") return usage.cost;
  const each = attempts(usage);
  const searches = (usage.server_tool_use?.web_search_requests || 0) * SEARCH;
  if (!each.length) return price(usage, ratesFor(model)) + searches;
  return each.reduce((sum, i) => sum + price(i, ratesFor(i.model || model)), searches);
}
// Token totals across every attempt, matching what cost() bills.
function tokens(usage?: ModelUsage | null) {
  const each = attempts(usage);
  const parts: Attempt[] = each.length ? each : [usage || {}];
  const total = (k: Exclude<keyof TokenUsage, "cache_creation">) => parts.reduce((n, p) => n + (p[k] || 0), 0);
  return {
    input: total("input_tokens"),
    output: total("output_tokens"),
    cacheRead: total("cache_read_input_tokens"),
    cacheWrite: total("cache_creation_input_tokens"),
  };
}

const round = (usd: number) => Math.round(usd * 10000) / 10000;

export function createUsage({
  s3,
  bucket,
  limits = limitsFromEnv(),
  unpaid = () => false,
  now = () => new Date(),
}: {
  s3: Storage;
  bucket: string;
  limits?: Limits;
  /** Whether a model, or without one the work in the background, costs nothing
      by the request (clients.ts). The budget doesn't hold it up. */
  unpaid?: (model?: string) => boolean;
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
      const doc: UsageDoc = { ...empty(month), ...JSON.parse(await r.Body!.transformToString()) };
      closeLost(doc);
      return { doc, etag: r.ETag };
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
    new LimitReached("The monthly AI budget of $" + limits.aiMonthlyUsd.toFixed(2) + " is used up. It resets on the 1st (UTC).", "budget");
  /** The model and the voice share one budget. */
  const spent = (doc: UsageDoc) => doc.ai.usd + (doc.voice?.usd ?? 0);
  const isSpent = (doc: UsageDoc) => spent(doc) >= limits.aiMonthlyUsd;
  // Reserves one chat turn, refusing it when either AI limit is reached.
  function startTurn(account: string, model?: string) {
    return update(account, (doc, { day }) => {
      if (isSpent(doc) && !unpaid(model)) throw budgetUsed();
      if ((doc.ai.days[day] || 0) >= limits.aiDailyTurns)
        throw new LimitReached("Today's limit of " + limits.aiDailyTurns + " AI requests is reached. It resets at midnight UTC.");
      doc.ai.turns++;
      doc.ai.days[day] = (doc.ai.days[day] || 0) + 1;
    });
  }
  // Background work (extraction) spends the same budget without using turns.
  async function checkBudget(account: string) {
    const { doc } = await load(account);
    if (isSpent(doc) && !unpaid()) throw budgetUsed();
  }
  /** Reserves one thing to look up on the web. */
  function startLookup(account: string) {
    return update(account, (doc, { day }) => {
      if (isSpent(doc)) throw budgetUsed();
      const { days } = (doc.lookups ??= { days: {} });
      if ((days[day] || 0) >= LOOKUPS) throw new LimitReached("Today's limit of " + LOOKUPS + " lookups on the web is reached. It resets at midnight UTC.");
      days[day] = (days[day] || 0) + 1;
    });
  }
  /** Reserves one look at what was written by hand. */
  function startReading(account: string) {
    return update(account, (doc) => {
      if (isSpent(doc) && !unpaid()) throw budgetUsed();
      const hour = now().toISOString().slice(0, 13);
      const before = doc.readings?.hour === hour ? doc.readings.count : 0;
      if (before >= READINGS_AN_HOUR) throw new LimitReached("That’s all the handwriting that can be read this hour.");
      doc.readings = { hour, count: before + 1 };
    });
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
      return !isSpent(doc) || unpaid(model);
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
  function countSounds(account: string) {
    return update(account, (doc, { day }) => {
      const { days } = (doc.sounds ??= { days: {} });
      if ((days[day] || 0) >= SOUNDS_A_DAY) throw new LimitReached("That’s all the phrases for today. It resets at midnight UTC.");
      days[day] = (days[day] || 0) + 1;
    });
  }
  // The page talks to the speech service by itself, so only it knows how much of
  // a pass was used (cloud/VOICE.md). Each pass is in `open` until the page says
  // it, which counts once, or until SETTLES_MS are over. One that is still open
  // when the month ends isn't charged.
  function charge(voice: VoiceDoc, id: string, amount: number) {
    const { use, terms } = voice.open![id];
    delete voice.open![id];
    const used = Math.min(amount, MOST[use]);
    voice.usd = (voice.usd ?? 0) + used * (VOICE_RATES[use] + (terms ? VOICE_RATES.terms : 0));
    const total = use === "hear" ? "seconds" : "characters";
    voice[total] = (voice[total] ?? 0) + used;
  }
  function closeLost({ voice }: UsageDoc) {
    for (const [id, { use, at }] of Object.entries(voice?.open ?? {})) {
      if (now().getTime() - at < SETTLES_MS) continue;
      voice!.lost = (voice!.lost ?? 0) + 1;
      charge(voice!, id, (voice!.lost > LOST.some ? LOST.more : LOST.usual)[use]);
    }
  }
  function settle({ voice }: UsageDoc, used: VoiceUsed[]) {
    for (const { id, amount } of used) if (voice?.open && Object.hasOwn(voice.open, id)) charge(voice, id, amount);
  }
  // Gives a pass its id, and takes what the ones before it used in the same write.
  async function startVoice(account: string, use: SpeechUse, used: VoiceUsed[] = [], terms = false) {
    const id = randomBytes(9).toString("base64url");
    const refused = await update(account, (doc, { day }) => {
      settle(doc, used);
      if (isSpent(doc)) return budgetUsed();
      const voice = (doc.voice ??= { days: {} });
      if ((voice.days[day] || 0) >= VOICE_PASSES) return new LimitReached("Today's limit for voice is reached. It resets at midnight UTC.");
      voice.days[day] = (voice.days[day] || 0) + 1;
      (voice.open ??= {})[id] = { use, at: now().getTime(), ...(terms && { terms }) };
    });
    // Not thrown inside, so that what was used is written down.
    if (refused) throw refused;
    return id;
  }
  const settleVoice = (account: string, used: VoiceUsed[]) => update(account, (doc) => settle(doc, used));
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
        usd: round(spent(doc)),
        budgetUsd: limits.aiMonthlyUsd,
        today: doc.ai.days[day] || 0,
        dailyTurns: limits.aiDailyTurns,
        turns: doc.ai.turns,
        tokens: { input: doc.ai.input, output: doc.ai.output, cacheRead: doc.ai.cacheRead, cacheWrite: doc.ai.cacheWrite },
      },
      voice: { usd: round(doc.voice?.usd ?? 0), seconds: Math.round(doc.voice?.seconds ?? 0), characters: doc.voice?.characters ?? 0 },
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
  return { load, startTurn, checkBudget, startLookup, startReading, recordModel, countMcp, countSounds, startVoice, settleVoice, summary, limits };
}
