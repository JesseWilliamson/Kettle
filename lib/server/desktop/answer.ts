// What the app's code expects of Anthropic's SDK when it asks a model something,
// for models that are reached in another way (openai.ts, agent.ts).
import { randomBytes } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import type { Clients } from "../clients";
import { LimitReached } from "../errors";

export type Params = Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, "stream">;
export type Block = Record<string, any>;
export type Stop = "end_turn" | "tool_use" | "max_tokens" | "refusal";
/** `cost` in USD: 0 where nothing is billed by the request, or nobody can tell. */
export type Used = { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cost: number };
export type Say = {
  text: (delta: string) => void;
  /** A tool call begins, and its input arrives as pieces of JSON. */
  call: (name: string, id: string) => void;
  input: (json: string) => void;
};
export type Work = (params: Params, say: Say, signal: AbortSignal | undefined) => Promise<{ content: Block[]; stop: Stop; usage: Used }>;

/** Nothing works until the person does something: the message says what. It
    stops work in the background too, as a used-up budget does. */
export class NotReady extends LimitReached {}

export const callId = () => "toolu_own" + randomBytes(9).toString("hex");

/** Makes a function that answers requests look like the part of the SDK the app uses. */
export function answering(work: Work): Clients["ai"] {
  const stream = (params: Params, options?: { signal?: AbortSignal | null }) => {
    const heard: Record<string, ((what: any) => void)[]> = {};
    const tell = (event: string, what: unknown) => heard[event]?.forEach((listener) => listener(what));
    const say: Say = {
      text: (delta) => void (delta && tell("text", delta)),
      call: (name, id) => tell("streamEvent", { type: "content_block_start", content_block: { type: "tool_use", id, name, input: {} } }),
      input: (partial_json) => tell("streamEvent", { type: "content_block_delta", delta: { type: "input_json_delta", partial_json } }),
    };
    const signal = options?.signal ?? undefined;
    // Listeners are added right after this returns.
    const message = Promise.resolve().then(async () => {
      signal?.throwIfAborted();
      const { content, stop, usage } = await work(params, say, signal);
      return { id: "msg_own" + randomBytes(9).toString("hex"), type: "message", role: "assistant", model: params.model, content, stop_reason: stop, usage };
    });
    message.catch(() => {});
    return {
      currentMessage: undefined,
      on(event: string, listener: (what: any) => void) {
        (heard[event] ??= []).push(listener);
        return this;
      },
      finalMessage: () => message,
    };
  };
  return { beta: { messages: { stream } } } as unknown as Clients["ai"];
}

export const systemOf = (system: Params["system"]) => (typeof system === "string" ? system : (system ?? []).map((b) => b.text).join("\n\n"));
export const blocksOf = (content: unknown): Block[] => (typeof content === "string" ? [{ type: "text", text: content }] : ((content as Block[] | undefined) ?? []));
/** The tools the app runs itself, without those that only Anthropic has. */
export const toolsOf = (params: Params) => ((params.tools ?? []) as Block[]).filter((t) => t.input_schema);
export const searchesWeb = (params: Params) => ((params.tools ?? []) as Block[]).some((t) => t.name === "web_search");
/** Said in place of what a model can't take. */
export const UNSEEN = "[There is a picture here, which this model can’t see. Tell the user so if it matters.]";
