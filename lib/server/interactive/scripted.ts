// A stand-in for the Anthropic client. `reply(params)` returns the content of
// each answer; the calls are kept for tests to look at.
const usage = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ids = 0;
export const use = (name: string, input: any) => ({ type: "tool_use", id: "toolu_" + ++ids, name, input });
export const say = (text: string) => ({ type: "text", text });

/** What the API refuses with a 400 (platform.claude.com, "Define tools" and
    "Handle tool calls"), so a request it wouldn't take fails here too. */
export function refused(params: any): string | undefined {
  const names = new Set<string>();
  for (const t of params.tools ?? []) {
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(t.name)) return `tools: ${t.name} isn't a valid name`;
    if (names.has(t.name)) return "tools: names must be unique";
    names.add(t.name);
    if (t.type && t.type !== "custom") continue;
    if (t.input_schema?.type !== "object") return `tools: ${t.name}.input_schema.type must be object`;
    if (["anyOf", "oneOf", "allOf"].some((k) => k in t.input_schema)) return `tools: ${t.name}.input_schema can't have anyOf, oneOf or allOf at the top`;
  }
  const messages = params.messages ?? [];
  for (const [i, m] of messages.entries()) {
    const blocks: any[] = Array.isArray(m.content) ? m.content : [];
    if (!m.content?.length) return `messages.${i}: content is empty`;
    if (blocks.some((b) => b.type === "text" && !b.text.trim())) return `messages.${i}: text must not be empty`;
    const results = blocks.filter((b) => b.type === "tool_result");
    if (results.some((b) => b.is_error && Array.isArray(b.content) && b.content.some((c: any) => c.type !== "text"))) return "all content must be type `text` if `is_error` is true";
    if (results.some((b) => b.content !== undefined && typeof b.content !== "string" && !Array.isArray(b.content))) return `messages.${i}: a tool_result's content must be text or blocks`;
    if (blocks.slice(0, results.length).some((b) => b.type !== "tool_result")) return `messages.${i}: tool_result blocks come first`;
    const asked = (Array.isArray(messages[i - 1]?.content) && messages[i - 1].role === "assistant" ? messages[i - 1].content : []).filter((b: any) => b.type === "tool_use").map((b: any) => b.id);
    if (String(asked.sort()) !== String(results.map((b) => b.tool_use_id).sort())) return `messages.${i}: every tool_use needs one tool_result right after it`;
  }
}

export function scripted(reply: (params: any, call: number) => any): any {
  const calls: any[] = [];
  const stream = (params: any, { signal }: { signal?: AbortSignal } = {}) => {
    calls.push(structuredClone(params));
    const on: Record<string, any> = {};
    const run = (async () => {
      await pause(0);
      const why = refused(params);
      if (why) throw Object.assign(Error(why), { status: 400 });
      let answer = await reply(params, calls.length - 1);
      if (Array.isArray(answer)) answer = { content: answer };
      if (answer.error) throw answer.error;
      if (answer.wait) await Promise.race([pause(answer.wait), new Promise((_, no: any) => signal?.addEventListener("abort", () => no(Object.assign(Error("aborted"), { name: "APIUserAbortError" }))))]);
      const events = on.streamEvent ?? (() => {});
      for (const block of answer.content) {
        if (block.type === "text")
          for (const part of block.text.match(/[\s\S]{1,6}/g) ?? []) {
            on.text?.(part);
          }
        if (block.type === "tool_use") {
          events({ type: "content_block_start", content_block: { type: "tool_use", name: block.name } });
          events({ type: "content_block_delta", delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
        }
      }
      return { content: answer.content, stop_reason: answer.stop ?? (answer.content.some((b: any) => b.type === "tool_use") ? "tool_use" : "end_turn"), usage: answer.usage ?? usage };
    })();
    run.catch(() => {});
    return { on: (event: string, fn: any) => void (on[event] = fn), finalMessage: () => run };
  };
  return { calls, beta: { messages: { stream } } };
}
/** Which of the three prompts a call is for. */
export const role = (params: any) => {
  const names = (params.tools ?? []).map((t: any) => t.name);
  return names.includes("submit_page") ? "builder" : names.includes("report_review") ? "reviewer" : "teacher";
};
