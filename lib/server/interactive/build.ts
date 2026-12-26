// Builds one page: the builder writes it, the verifier runs it, a reviewer
// looks at it, and problems go back to the builder at most twice. Everything
// it needs from outside is passed in.
import { applyFix, checkDraft, type CheckChange, type Draft, type Request } from "./check";
import { Invalid } from "../errors";
import { checkPage, sealPage } from "./page";
import { BUILDER_PROMPT, BUILDER_TOOLS, REVIEW_PROMPT, REVIEW_TOOL } from "./prompts";
import type { Stage } from "@/lib/schema/interactive";
import type { Check, Interactive, Problem, Report, Verified } from "./types";

type Block = Record<string, any> & { type: string };
type Usage = Record<string, any>;
type Message = { content: Block[]; stop_reason: string | null; usage: Usage };
/** The part of the Anthropic client this uses. */
export type Client = {
  beta: { messages: { stream(params: any, options?: { signal?: AbortSignal }): { finalMessage(): Promise<any>; currentMessage?: { usage?: Usage } } } };
};
export type BuilderOptions = {
  client: Client;
  model: string;
  verify: (html: string, checks: Check[], signal: AbortSignal) => Promise<Verified>;
  usage: {
    /** Adds a call to the account's month. Resolves to whether there is budget left. */
    recordModel(account: string, usage: Usage, model: string): Promise<boolean>;
    cost(usage: Usage, model: string): number;
    /** USD per million output tokens. */
    outputRate(model: string): number;
  };
  /** The most one page may cost, in USD. */
  maxUsd?: number;
  /** For building, checking and repairing together. */
  totalMs?: number;
  repairs?: number;
  now?: () => number;
};
export type BuildRun = {
  account: string;
  signal?: AbortSignal;
  /** Instead of the builder's own model. */
  model?: string;
  /** The version being changed. */
  base?: Pick<Interactive, "source" | "summary" | "checks" | "facts">;
  /** What is left of the turn's limit, in USD. */
  roomUsd?: number;
  onSpend?: (usd: number) => void;
  onStage?: (stage: Stage) => void;
};
export type Built =
  | ({ ok: true; source: string; sealed: string; report: Report; usd: number } & Omit<Draft, "html">)
  | { ok: false; reason: string; usd: number };

/** Kept back for the review, so a finished page can always be looked at. */
const REVIEW_USD = 0.04;
const REVIEW_MS = 20_000;
/** Below this there is no point in starting another attempt. */
const MIN_TOKENS = 4000;

class GiveUp extends Error {}

export function createBuilder({ client, model: usual, verify, usage, maxUsd = 0.5, totalMs = 180_000, repairs = 2, now = Date.now }: BuilderOptions) {
  return async function build(request: Request, run: BuildRun): Promise<Built> {
    const { account, base, onSpend, onStage, model = usual } = run;
    const ends = now() + totalMs;
    const limit = Math.min(maxUsd, run.roomUsd ?? Infinity);
    const timer = new AbortController();
    const timeout = setTimeout(() => timer.abort(), totalMs);
    const signal = run.signal ? AbortSignal.any([run.signal, timer.signal]) : timer.signal;
    let usd = 0;
    let room = true;
    const spend = async (used: Usage) => {
      const cost = usage.cost(used, model);
      usd += cost;
      onSpend?.(cost);
      room = await usage.recordModel(account, used, model);
    };
    async function call(params: { system: string; tools: any[]; messages: any[]; effort: string; keepUsd: number; maxTokens: number }): Promise<Message> {
      signal.throwIfAborted();
      if (!room) throw new GiveUp("The monthly budget is used up.");
      // One reply can't cost more than what is left.
      const affordable = Math.floor(((limit - usd - params.keepUsd) / usage.outputRate(model)) * 1e6);
      const maxTokens = Math.min(params.maxTokens, affordable);
      if (maxTokens < MIN_TOKENS) throw new GiveUp("The page reached its cost limit.");
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: maxTokens,
          system: [{ type: "text", text: params.system, cache_control: { type: "ephemeral" } }],
          tools: params.tools.map((t) => ({ ...t, eager_input_streaming: true })),
          messages: params.messages,
          cache_control: { type: "ephemeral" },
          thinking: { type: "adaptive" },
          output_config: { effort: params.effort },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
        },
        { signal },
      );
      let message: Message;
      try {
        message = await stream.finalMessage();
      } catch (e) {
        // A call that failed part-way was still billed for what it used.
        const partial = stream.currentMessage?.usage;
        if (partial) await spend(partial).catch(() => {});
        throw e;
      }
      await spend(message.usage);
      // A reply cut short can carry half a tool call that looks whole.
      if (message.stop_reason === "refusal") throw new GiveUp("The builder declined.");
      if (message.stop_reason === "max_tokens") throw new GiveUp("The page was too long.");
      return message;
    }

    async function review(draft: Draft, seen: Verified, changes: CheckChange[]): Promise<Problem[]> {
      const messages: any[] = [
        {
          role: "user",
          content: [
            ...seen.shots.flatMap((s) => [
              { type: "text", text: `${s.width} px wide, ${s.theme} theme${s.at === "maximum" ? ", sliders at their maximum" : ", as it starts"}:` },
              image(s.png),
            ]),
            {
              type: "text",
              text:
                `<goal>${request.goal}</goal>\n<facts>\n${request.facts.map((f, i) => `${i}. ${f}`).join("\n")}\n</facts>\n<summary>${draft.summary}</summary>` +
                (changes.length ? `\n<changed_checks>\n${changes.map((c) => JSON.stringify(c)).join("\n")}\n</changed_checks>` : "") +
                "\n\nReport with report_review.",
            },
          ],
        },
      ];
      const message = await call({ system: REVIEW_PROMPT, tools: [REVIEW_TOOL], messages, effort: "low", keepUsd: 0, maxTokens: 8000 });
      const found = message.content.find((b) => b.type === "tool_use")?.input?.problems;
      if (message.stop_reason !== "tool_use" || !Array.isArray(found)) throw new GiveUp("The review gave no answer.");
      return found.filter((p: unknown) => typeof p === "string" && p.trim()).slice(0, 10).map((p: string) => ({ kind: "review" as const, message: p.slice(0, 500) }));
    }

    try {
      onStage?.("building");
      const messages: any[] = [{ role: "user", content: ask(request, base) }];
      let draft: Draft | null = null;
      let kept = "";
      const changes: CheckChange[] = [];
      for (let attempt = 0; attempt <= repairs; attempt++) {
        if (attempt) {
          if (ends - now() < REVIEW_MS) throw new GiveUp("There was no time left for a repair.");
          onStage?.("repairing");
        }
        const message = await call({ system: BUILDER_PROMPT, tools: BUILDER_TOOLS, messages, effort: "medium", keepUsd: REVIEW_USD, maxTokens: 64_000 });
        messages.push({ role: "assistant", content: message.content });
        const calls = message.content.filter((b) => b.type === "tool_use");
        if (message.stop_reason !== "tool_use" || !calls.length) {
          messages.push({ role: "user", content: "Hand the page in with submit_page." });
          continue;
        }
        // The API refuses pictures in a result marked as an error.
        const answer = (first: string | object[]) =>
          messages.push({
            role: "user",
            content: calls.map((c, i) => {
              const content = i ? "Send one call at a time." : first;
              return { type: "tool_result", tool_use_id: c.id, content, ...(typeof content === "string" ? { is_error: true } : {}) };
            }),
          });
        try {
          const { name, input } = calls[0];
          if (name === "submit_page") {
            if (typeof input.html === "string" && input.html.trim()) kept = input.html;
            const next = checkDraft(input, request.facts.length, kept);
            // Handing the page in again is no way to loosen its checks.
            draft = draft ? { ...next, checks: draft.checks } : next;
          } else if (name === "fix_page") {
            if (!draft) throw new Invalid("Hand in a complete page with submit_page first.");
            const fixed = applyFix(input, draft, request.facts.length);
            draft = fixed.draft;
            changes.push(...fixed.changes);
          } else throw new Invalid("There is no such tool.");
        } catch (e) {
          if (!(e instanceof Invalid)) throw e;
          answer(e.message + (!draft && kept ? "\n\nYour page is kept. Call submit_page again with html empty and the other fields right." : ""));
          continue;
        }
        const wrong = checkPage(draft.html);
        if (wrong.length) {
          answer("The page can't run yet:\n" + wrong.slice(0, 20).map((p) => "- " + p).join("\n"));
          continue;
        }
        onStage?.("checking");
        const sealed = sealPage(draft.html);
        const seen = await verify(sealed, draft.checks, signal);
        signal.throwIfAborted();
        const problems = seen.ok ? await review(draft, seen, changes) : seen.problems;
        if (!problems.length) {
          const { shots: _shots, ...report } = seen;
          const { html: source, ...rest } = draft;
          return { ok: true, source, sealed, ...rest, report, usd };
        }
        const visual = problems.some((p) => p.kind === "overflow" || p.kind === "blank" || p.kind === "review");
        const pictures = visual ? seen.shots.filter((s) => s.theme === "dark" && s.at === "start").map((s) => image(s.png)) : [];
        answer([
          { type: "text", text: "The page was run and isn't ready:\n" + problems.map((p) => "- " + p.message).join("\n") + "\n\nMend it with fix_page." },
          ...pictures,
        ]);
      }
      return { ok: false, reason: "The page still had problems after its repairs.", usd };
    } catch (e) {
      if (run.signal?.aborted) return { ok: false, reason: "Cancelled.", usd };
      if (timer.signal.aborted) return { ok: false, reason: "The page took too long.", usd };
      if (e instanceof GiveUp) return { ok: false, reason: e.message, usd };
      console.error("interactive build", (e as Error)?.name, (e as { status?: number })?.status, (e as Error)?.message);
      return { ok: false, reason: "The builder failed.", usd };
    } finally {
      clearTimeout(timeout);
    }
  };
}

const image = (png: Buffer) => ({ type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } });

/** The request as the builder reads it. */
export function ask(request: Request, base?: BuildRun["base"]): string {
  return [
    base ? `<current_page>\n${base.source}\n</current_page>\n<current_checks>${JSON.stringify(base.checks)}</current_checks>` : "",
    `<title>${request.title}</title>`,
    `<goal>${request.goal}</goal>`,
    `<${base ? "change" : "brief"}>\n${request.brief}\n</${base ? "change" : "brief"}>`,
    `<facts>\n${request.facts.map((f, i) => `${i}. ${f}`).join("\n")}\n</facts>`,
    base ? "Change the current page as described, keep the rest of it as it is, and hand in the complete new page with submit_page." : "Build the page and hand it in with submit_page.",
  ]
    .filter(Boolean)
    .join("\n\n");
}
export type Build = ReturnType<typeof createBuilder>;
