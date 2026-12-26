// A stand-in for the Anthropic client. `reply(params)` returns the content of
// each answer; the calls are kept for tests to look at.
const usage = { input_tokens: 1000, output_tokens: 1000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
let ids = 0;
export const use = (name: string, input: any) => ({ type: "tool_use", id: "toolu_" + ++ids, name, input });
export const say = (text: string) => ({ type: "text", text });

// The API refuses pictures in a result marked as an error, so this does too.
const refused = (params: any) =>
  (params.messages ?? []).some(
    (m: any) =>
      Array.isArray(m.content) &&
      m.content.some((b: any) => b.type === "tool_result" && b.is_error && Array.isArray(b.content) && b.content.some((c: any) => c.type !== "text")),
  );

export function scripted(reply: (params: any, call: number) => any): any {
  const calls: any[] = [];
  const stream = (params: any, { signal }: { signal?: AbortSignal } = {}) => {
    calls.push(structuredClone(params));
    const on: Record<string, any> = {};
    const run = (async () => {
      await pause(0);
      if (refused(params)) throw Object.assign(Error("all content must be type `text` if `is_error` is true"), { status: 400 });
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
