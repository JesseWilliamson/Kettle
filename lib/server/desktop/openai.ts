// Services that speak OpenAI's language, reached with an address and mostly a
// key. OpenAI's own newer models call tools only through its Responses API;
// everybody else, such as Ollama and LM Studio, knows Chat Completions.
// https://developers.openai.com/api/docs/guides/reasoning (checked 2026-12-28)
import { isIPv4 } from "node:net";
import { APIError } from "@anthropic-ai/sdk";
import { cost, RATES } from "../usage";
import { answering, blocksOf, callId, NotReady, searchesWeb, systemOf, toolsOf, UNSEEN, type Block, type Params, type Say, type Stop, type Used } from "./answer";

export type Service = { name: string; url: string; key?: string; sees: boolean };
export const isOpenAI = (url: string) => URL.canParse(url) && new URL(url).hostname === "api.openai.com";
/** Whether it runs on this computer or in this house: nobody is billed. */
export function isNear(url: string) {
  const host = URL.canParse(url) ? new URL(url).hostname : "";
  return host === "localhost" || host === "[::1]" || host.endsWith(".local") || (isIPv4(host) && /^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host));
}
/** The address as the service's own programs would write it, or why it can't be one. */
export function addressOf(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  const url = URL.canParse(text) ? new URL(text) : null;
  if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw Error("Give the address as in http://localhost:11434/v1.");
  if (url.protocol === "http:" && !isNear(text)) throw Error("Outside your own network the address has to begin with https://, or your key and words could be read on the way.");
  return url.href.replace(/\/+$/, "").replace(/\/(chat\/completions|responses|models)$/, "");
}

const headersOf = ({ key }: Service) => ({ "content-type": "application/json", ...(key ? { authorization: "Bearer " + key } : {}) });
/** What went wrong, for the person. */
export function problem(service: Pick<Service, "name" | "url">, status: number, body = "", model?: string) {
  const code = /"(?:code|type)"\s*:\s*"([\w.-]+)"/g;
  const codes = [...body.matchAll(code)].map((m) => m[1]).join(" ");
  if (status === 402 || /insufficient_quota|billing|credit/.test(codes)) return `Your ${service.name} account has no credit left. Add some there, or choose another model.`;
  if (status === 401 || status === 403) return `${service.name} didn’t accept the key. Check it in Settings, under Models.`;
  if (model && (/model_not_found/.test(codes) || (status === 404 && /model/i.test(body)))) return `${service.name} has no model called “${model}”.`;
  if (status === 404) return `Nothing answers at that address of ${service.name}. Does it have to end in /v1?`;
  if (status === 429) return `${service.name} is busy or has had too many requests. Try again in a minute.`;
  if (status >= 500) return `${service.name} had a problem. Try again in a moment.`;
  return "";
}
async function request(service: Service, path: string, init: RequestInit & { model?: string } = {}) {
  let response: Response;
  try {
    // Not followed: a key could end up elsewhere.
    response = await fetch(service.url + path, { ...init, headers: headersOf(service), redirect: "error" });
  } catch (e) {
    init.signal?.throwIfAborted();
    throw new NotReady(isNear(service.url) ? `${service.name} doesn’t answer at ${service.url}. Is it running?` : `Couldn’t reach ${service.name}. Check your connection and the address.`);
  }
  if (response.ok) return response;
  const body = (await response.text().catch(() => "")).slice(0, 4000);
  const said = problem(service, response.status, body, init.model);
  if (said && response.status !== 429 && response.status < 500) throw new NotReady(said);
  // The service's own words are for the log, without anything that was sent.
  console.error("model", service.name, response.status, /"message"\s*:\s*"([^"]{0,200})/.exec(body)?.[1] ?? "");
  throw Object.assign(Error(said || `${service.name} couldn’t answer this.`), { status: response.status });
}

/** Asks which models there are, which costs nothing. */
export async function modelsAt(service: Service, signal = AbortSignal.timeout(15_000)): Promise<string[]> {
  const response = await request(service, "/models", { signal });
  const list = ((await response.json().catch(() => null)) as { data?: { id?: unknown }[] } | null)?.data;
  if (!Array.isArray(list)) throw new NotReady(`${service.name} answered, but not as a service of this kind does. Does the address have to end in /v1?`);
  // What can't hold a conversation isn't offered.
  return list.flatMap(({ id }) => (typeof id === "string" && !/embed|whisper|tts|transcri|moderation|image|dall-e|audio|realtime|sora|rerank|davinci|babbage/i.test(id) ? [id] : [])).sort();
}

/** The events of a stream of server-sent events, as JSON. */
async function* events(response: Response): AsyncGenerator<any> {
  let left = "";
  const text = new TextDecoder();
  for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
    left += text.decode(part, { stream: true });
    const lines = left.split(/\r?\n/);
    left = lines.pop()!;
    for (const line of lines) {
      const data = /^data:\s*(.*)$/.exec(line)?.[1];
      if (data && data !== "[DONE]") yield JSON.parse(data);
    }
  }
}
const parsed = (json: string) => {
  try {
    const value = JSON.parse(json || "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch {
    // The tool then says what is missing, and the model tries again.
    return {};
  }
};

const dataUrl = ({ source }: Block) => `data:${source.media_type};base64,${source.data}`;
const isPicture = (b: Block) => b.type === "image" && b.source?.type === "base64";
const textOf = (blocks: Block[]) => blocks.flatMap((b) => (b.type === "text" && b.text ? [b.text] : [])).join("\n\n");
const resultOf = (b: Block) => (b.is_error ? "Error: " : "") + (typeof b.content === "string" ? b.content : textOf(blocksOf(b.content)));

/** The conversation for Chat Completions. */
export function toChat(params: Params, sees: boolean): Block[] {
  const out: Block[] = [{ role: "system", content: systemOf(params.system) }];
  for (const { role, content } of params.messages) {
    const blocks = blocksOf(content);
    if (role === "assistant") {
      const calls = blocks.filter((b) => b.type === "tool_use");
      out.push({ role, content: textOf(blocks) || null, ...(calls.length ? { tool_calls: calls.map((b) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input) } })) } : {}) });
      continue;
    }
    for (const b of blocks) if (b.type === "tool_result") out.push({ role: "tool", tool_call_id: b.tool_use_id, content: resultOf(b) });
    const rest = blocks.filter((b) => b.type === "text" || b.type === "image");
    if (!rest.length) continue;
    out.push({
      role: "user",
      content: sees && rest.some(isPicture)
        ? rest.map((b) => (isPicture(b) ? { type: "image_url", image_url: { url: dataUrl(b) } } : { type: "text", text: b.text ?? UNSEEN }))
        : rest.map((b) => (b.type === "text" ? b.text : UNSEEN)).join("\n\n"),
    });
  }
  return out;
}
/** The conversation for the Responses API. */
export function toResponses(params: Params, sees: boolean): Block[] {
  return params.messages.flatMap(({ role, content }) => {
    const [out, words]: [Block[], Block[]] = [[], []];
    for (const b of blocksOf(content)) {
      if (b.type === "tool_result") out.push({ type: "function_call_output", call_id: b.tool_use_id, output: resultOf(b) });
      else if (b.type === "tool_use") out.push({ type: "function_call", call_id: b.id, name: b.name, arguments: JSON.stringify(b.input) });
      else if (b.type === "text") words.push({ type: role === "assistant" ? "output_text" : "input_text", text: b.text });
      else if (isPicture(b)) words.push(sees ? { type: "input_image", image_url: dataUrl(b) } : { type: "input_text", text: UNSEEN });
    }
    const said = words.length ? [{ type: "message", role, content: words }] : [];
    // What was said comes before the calls, and after the results.
    return role === "assistant" ? [...said, ...out] : [...out, ...said];
  });
}

type Done = { text: string; calls: { id: string; name: string; json: string }[]; stop?: Stop; usage: Omit<Used, "cost"> };
/** Some models that run at home think aloud between these, which isn't for the reply. */
function withoutThinking(say: Say["text"]) {
  let held = "";
  let state: "start" | "thinking" | "through" = "start";
  return (delta: string) => {
    if (state === "through") return say(delta);
    held += delta;
    if (state === "start") {
      const begun = held.trimStart();
      if ("<think>".startsWith(begun.slice(0, 7)) && begun.length < 7) return;
      state = begun.startsWith("<think>") ? "thinking" : "through";
      if (state === "through") return say(held);
    }
    const end = held.indexOf("</think>");
    if (end < 0) return;
    state = "through";
    say(held.slice(end + 8).trimStart());
  };
}

async function viaChat(service: Service, model: string, params: Params, say: Say, signal?: AbortSignal): Promise<Done> {
  const tools = toolsOf(params);
  const format = params.output_config?.format as Block | null | undefined;
  const response = await request(service, "/chat/completions", {
    method: "POST",
    signal,
    model,
    body: JSON.stringify({
      model,
      messages: toChat(params, service.sees),
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: params.max_tokens,
      ...(tools.length ? { tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) } : {}),
      ...(format?.schema ? { response_format: { type: "json_schema", json_schema: { name: "answer", schema: format.schema, strict: true } } } : {}),
    }),
  });
  const done: Done = { text: "", calls: [], usage: { input_tokens: 0, output_tokens: 0 } };
  const speak = withoutThinking((t) => ((done.text += t), say.text(t)));
  const byIndex = new Map<number, Done["calls"][number]>();
  for await (const event of events(response)) {
    if (event.error) throw Error(`${service.name} stopped in the middle of its answer.`);
    if (event.usage) {
      const read = event.usage.prompt_tokens_details?.cached_tokens ?? 0;
      done.usage = { input_tokens: (event.usage.prompt_tokens ?? 0) - read, output_tokens: event.usage.completion_tokens ?? 0, cache_read_input_tokens: read };
    }
    const choice = event.choices?.[0];
    if (!choice) continue;
    if (typeof choice.delta?.content === "string") speak(choice.delta.content);
    for (const part of choice.delta?.tool_calls ?? []) {
      const at = part.index ?? byIndex.size;
      let call = byIndex.get(at);
      if (!call) {
        byIndex.set(at, (call = { id: part.id || callId(), name: part.function?.name ?? "", json: "" }));
        done.calls.push(call);
        say.call(call.name, call.id);
      }
      const more = part.function?.arguments ?? "";
      call.json += more;
      if (more) say.input(more);
    }
    if (choice.finish_reason === "length") done.stop = "max_tokens";
    if (choice.finish_reason === "content_filter") done.stop = "refusal";
  }
  return done;
}

async function viaResponses(service: Service, model: string, params: Params, say: Say, signal?: AbortSignal): Promise<Done> {
  const tools = toolsOf(params);
  const format = params.output_config?.format as Block | null | undefined;
  const response = await request(service, "/responses", {
    method: "POST",
    signal,
    model,
    body: JSON.stringify({
      model,
      instructions: systemOf(params.system),
      input: toResponses(params, service.sees),
      stream: true,
      // Nothing is kept at OpenAI to go on from.
      store: false,
      max_output_tokens: params.max_tokens,
      reasoning: { effort: params.output_config?.effort ?? "medium" },
      ...(tools.length ? { tools: tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.input_schema, strict: false })) } : {}),
      ...(format?.schema ? { text: { format: { type: "json_schema", name: "answer", schema: format.schema, strict: true } } } : {}),
    }),
  });
  const done: Done = { text: "", calls: [], usage: { input_tokens: 0, output_tokens: 0 } };
  for await (const event of events(response)) {
    if (event.type === "response.output_text.delta") {
      done.text += event.delta;
      say.text(event.delta);
    } else if (event.type === "response.output_item.added" && event.item?.type === "function_call") {
      done.calls.push({ id: event.item.call_id, name: event.item.name, json: "" });
      say.call(event.item.name, event.item.call_id);
    } else if (event.type === "response.function_call_arguments.delta") {
      done.calls.at(-1)!.json += event.delta;
      say.input(event.delta);
    } else if (event.type === "response.refusal.done") done.stop = "refusal";
    else if (event.type === "response.failed" || event.type === "error") {
      const code = event.response?.error?.code ?? event.code ?? "";
      const said = problem(service, 0, `"code":"${code}"`, model);
      throw said ? new NotReady(said) : Error(`${service.name} stopped in the middle of its answer.`);
    } else if (event.type === "response.completed" || event.type === "response.incomplete") {
      const { usage, incomplete_details: cut } = event.response ?? {};
      const read = usage?.input_tokens_details?.cached_tokens ?? 0;
      done.usage = { input_tokens: (usage?.input_tokens ?? 0) - read, output_tokens: usage?.output_tokens ?? 0, cache_read_input_tokens: read };
      if (cut) done.stop = cut.reason === "content_filter" ? "refusal" : "max_tokens";
    }
  }
  return done;
}

/** The list price of one of OpenAI's models, where we know it. */
export const priceOf = (service: Pick<Service, "url">, model: string) => (isOpenAI(service.url) && RATES["openai/" + model] ? "openai/" + model : undefined);
/** Answers with one model of a service. */
export const openAi = (service: () => Service, model: string) =>
  answering(async (params, say, signal) => {
    // As Anthropic says it where web search is off; the work then goes on without, if it can.
    if (searchesWeb(params)) throw new APIError(400, undefined, "web search isn’t available with this model", new Headers());
    const at = service();
    const { text, calls, stop, usage } = await (isOpenAI(at.url) ? viaResponses : viaChat)(at, model, params, say, signal);
    const priced = priceOf(at, model);
    return {
      content: [...(text ? [{ type: "text", text }] : []), ...calls.map(({ id, name, json }) => ({ type: "tool_use", id, name, input: parsed(json) }))],
      stop: stop ?? (calls.length ? "tool_use" : "end_turn"),
      usage: { ...usage, cost: priced ? cost(usage, priced) : 0 },
    };
  });
