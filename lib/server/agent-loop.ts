// The loop behind the background agents (extract.ts, note-reader.ts,
// fact-check.ts): asks Claude until it submits its answer through one tool, in
// a shape our own check accepts, and keeps every request under the budget.
import { AnthropicError, APIError, CredentialsError } from "@anthropic-ai/sdk";
import type Anthropic from "@anthropic-ai/sdk";
import type { Clients } from "./clients";
import { Invalid, LimitReached } from "./errors";
import { createMeter } from "./meter";
import { cost, type createUsage } from "./usage";

export type Block = Anthropic.Beta.BetaContentBlockParam;
export type Tool = Anthropic.Beta.BetaTool;
export type Verdict<T> = { value: T; error?: undefined } | { value?: undefined; error: string };
/** One run of a job; `room` turns false once the budget is spent. `cap`: the most
    it may cost (USD), and what it has cost so far. */
export type Run = { account: string; signal?: AbortSignal; room: boolean; cap?: { usd: number; spent: number } };

// A refused request is retried on a model chosen by refusal category. Haiku has
// no such fallback, and refuses to be asked for one.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
export const fallback = (model: string) => (model.startsWith("claude-haiku") ? {} : FALLBACK);

export const isObject = (v: unknown): v is Record<string, any> => Boolean(v) && typeof v === "object" && !Array.isArray(v);

/** A strict tool whose properties are all required. */
export const tool = (name: string, description: string, properties: Record<string, unknown>): Tool => ({
  name,
  description,
  strict: true,
  eager_input_streaming: true,
  input_schema: { type: "object", properties, required: Object.keys(properties), additionalProperties: false },
});

/** A part that could not be used. It stays uncovered for the next run. */
export class Unusable extends Error {}
/** It would have cost more than it may. */
export class TooDear extends Unusable {}
/** The source was deleted or imported again while it was being read. */
export class Gone extends Error {}
/** Errors that stop a whole run rather than one part. */
export const fatal = (e: unknown, signal?: AbortSignal) =>
  Boolean(signal?.aborted) ||
  e instanceof LimitReached ||
  e instanceof CredentialsError ||
  e instanceof Gone ||
  (e instanceof APIError && (e.status === 401 || e.status === 403));

/** `direct`: Claude reads the results itself, rather than through code it writes. */
const webSearch = (max_uses: number): Anthropic.Beta.BetaWebSearchTool20260318 => ({
  type: "web_search_20260318",
  name: "web_search",
  max_uses,
  allowed_callers: ["direct"],
});
/** Opens only pages that a search returned: none whose address stands in the
    question or in another page, which could carry something away with it.
    `tokens` doesn't hold for PDFs. */
const webFetch = ({ times, tokens }: Reads): Anthropic.Beta.BetaWebFetchTool20260318 => ({
  type: "web_fetch_20260318",
  name: "web_fetch",
  max_uses: times,
  max_content_tokens: tokens,
  allowed_callers: ["direct"],
  url_sources: {
    user_input: { type: "none" },
    client_tool_results: { type: "none" },
    server_tool_results: { type: "only", tools: [{ type: "tool_reference", name: "web_search" }] },
  },
});
export type Reads = { times: number; tokens: number };

export function createLoop({
  client,
  model,
  usage,
}: {
  client: Clients["ai"];
  model: string;
  usage: Pick<ReturnType<typeof createUsage>, "recordModel">;
}) {
  // One streamed request. Its usage is recorded even when the reply turns out
  // unusable, and once the monthly budget is spent no further request starts.
  async function ask(
    run: Run,
    params: Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, "model" | "thinking">,
  ) {
    if (!run.room) throw new LimitReached("The monthly AI budget is used up, so this stopped. It resets on the 1st (UTC).");
    run.signal?.throwIfAborted();
    const { cap } = run;
    if (cap && cap.spent >= cap.usd) throw new TooDear("This reached what it may cost.");
    // One request can search and read many times over, so it is watched while it runs.
    const opens = params.tools?.find((t) => "max_content_tokens" in t) as { max_content_tokens?: number } | undefined;
    const meter = cap && createMeter(opens?.max_content_tokens);
    const over = new AbortController();
    const stream = client.beta.messages.stream(
      { model, ...params, thinking: { type: "adaptive" }, ...fallback(model) },
      { signal: meter ? AbortSignal.any([over.signal, ...(run.signal ? [run.signal] : [])]) : run.signal },
    );
    if (meter)
      stream.on("streamEvent", (event) => {
        meter.hear(event);
        if (cap.spent + cost(meter.usage(), model) > cap.usd) over.abort();
      });
    let message;
    try {
      message = await stream.finalMessage();
    } catch (e: any) {
      const partial = meter ? meter.usage() : stream.currentMessage?.usage;
      if (cap) cap.spent += cost(partial, model);
      if (partial) await usage.recordModel(run.account, partial, model).catch(() => {});
      if (over.signal.aborted) throw new TooDear("This would have cost more than it may.");
      throw e;
    }
    if (cap) cap.spent += cost(message.usage, model);
    if (!(await usage.recordModel(run.account, message.usage, model))) run.room = false;
    return message;
  }

  // Runs one agent until it calls `finish` with input that check(input,
  // attempt) accepts as { value }; an { error } goes back for one correction.
  // lookups answer the agent's other tools.
  async function converse<T>(
    run: Run,
    {
      system,
      tools,
      searches = 0,
      reads,
      needsWeb,
      effort = "medium",
      maxTokens,
      cacheTail,
      prompt,
      finish,
      check,
      lookups = {},
      rounds,
    }: {
      system: string;
      tools: Tool[];
      /** Lets it search the web, this many times in all. */
      searches?: number;
      /** Lets it open pages it found: how many, and how much of each. */
      reads?: Reads;
      /** Without a web search it is no use. */
      needsWeb?: boolean;
      effort?: "low" | "medium";
      maxTokens: number;
      cacheTail?: boolean;
      prompt: Block[];
      finish: string;
      /** `pages` are the web pages its searches found, by address, and `failed` how many searches failed. */
      check: (input: unknown, attempt: number, pages: Map<string, string>, failed: number) => Verdict<T>;
      lookups?: Record<string, (input: Record<string, any>) => Promise<unknown>>;
      rounds: number;
    },
  ): Promise<T> {
    const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
    let attempts = 0;
    let nudged = false;
    let reissued = false;
    let enforced = 0;
    let searching = searches > 0;
    let failed = 0;
    const pages = new Map<string, string>();
    for (let round = 0; round < rounds; round++) {
      let message;
      try {
        message = await ask(run, {
          max_tokens: maxTokens,
          // The instructions and tools are the same for every part, so they
          // stay cached across parts and runs.
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          // Stays listed once it is there: its results are in the conversation.
          tools: searching ? [...tools, webSearch(Math.max(1, searches)), ...(reads ? [webFetch(reads)] : [])] : tools,
          messages,
          output_config: { effort },
          ...(cacheTail ? { cache_control: { type: "ephemeral" } } : {}),
        });
      } catch (e: any) {
        // Web search can be turned off for the whole organisation.
        if (searching && !needsWeb && !round && e instanceof APIError && e.status === 400 && /web.?search/i.test(e.message)) {
          console.warn("web search refused", e.message);
          searching = false;
          continue;
        }
        // A stream the SDK could not read, such as tool input that is not
        // JSON, is asked again once. API errors are the caller's.
        if (fatal(e, run.signal) || e instanceof APIError || !(e instanceof AnthropicError) || reissued) throw e;
        reissued = true;
        continue;
      }
      if (message.stop_reason === "refusal") throw new Unusable("The request to read this part was declined.");
      if (message.stop_reason === "max_tokens") throw new Unusable("The findings for this part ran past the length limit.");
      if (message.stop_reason === "schema_enforcement_failed") {
        if (++enforced > 2) throw new Unusable("The findings did not come back in the required shape.");
        continue;
      }
      const calls = message.content.filter((b) => b.type === "tool_use");
      messages.push({ role: "assistant", content: message.content });
      for (const b of message.content) {
        if (b.type === "server_tool_use" && b.name === "web_search") searches--;
        // A failed search comes back as an error object in place of the list.
        else if (b.type === "web_search_tool_result")
          if (Array.isArray(b.content)) for (const page of b.content) pages.set(page.url, page.title);
          else failed++;
      }
      // Searching took long: the same conversation goes back for it to go on.
      if (message.stop_reason === "pause_turn") continue;
      if (message.stop_reason !== "tool_use" || !calls.length) {
        if (nudged) throw new Unusable("The findings were never submitted.");
        nudged = true;
        messages.push({ role: "user", content: [{ type: "text", text: "Call " + finish + " now to record your answer." }] });
        continue;
      }
      const results: Block[] = [];
      let value: T | undefined;
      let error: string | undefined;
      for (const call of calls) {
        if (call.name === finish) {
          const verdict = check(call.input, attempts++, pages, failed);
          if (verdict.error === undefined) value = verdict.value;
          else error = verdict.error;
          results.push({
            type: "tool_result",
            tool_use_id: call.id,
            content: verdict.error ?? "Recorded.",
            ...(verdict.error === undefined ? {} : { is_error: true }),
          });
        } else if (Object.hasOwn(lookups, call.name)) {
          try {
            const out = await lookups[call.name](isObject(call.input) ? call.input : {});
            results.push({ type: "tool_result", tool_use_id: call.id, content: typeof out === "string" ? out : JSON.stringify(out) });
          } catch (e: any) {
            if (!(e instanceof Invalid)) throw e;
            results.push({ type: "tool_result", tool_use_id: call.id, content: e.message, is_error: true });
          }
        } else {
          results.push({ type: "tool_result", tool_use_id: call.id, content: "There is no tool called " + call.name + ".", is_error: true });
        }
      }
      if (value !== undefined) return value;
      if (error !== undefined && attempts > 1)
        throw new Unusable("The findings were invalid twice. " + error.split("\n").slice(0, 2).join(" "));
      messages.push({ role: "user", content: results });
    }
    throw new Unusable("Reading did not finish within " + rounds + " requests.");
  }

  return { converse };
}
