// What a request costs while it is still running. With web search and web fetch
// the model reads all it has found so far again after every result, within one
// request, and the API says what that came to only at the end. This estimates it
// from the stream, rather too high than too low.
import type Anthropic from "@anthropic-ai/sdk";
import type { ModelUsage } from "./usage";

type Event = Anthropic.Beta.BetaRawMessageStreamEvent;
/** Characters a token stands for: in text, and in results that come encoded. */
const TEXT = 4;
const ENCODED = 5;

/** About how many tokens the model reads for a result. `most`: of a page's text. */
function tokensOf(result: { type: string; content?: unknown }, most: number) {
  if (Array.isArray(result.content))
    return result.content.reduce<number>((n, page) => n + (page.encrypted_content?.length ?? 0) / ENCODED + ((page.url?.length ?? 0) + (page.title?.length ?? 0)) / TEXT, 0);
  const source = (result.content as any)?.content?.source;
  if (source?.type === "base64") return source.data.length / ENCODED;
  // Some languages take almost a token for each character.
  return Math.min((source?.data?.length ?? 200) / 1.5, most);
}

/** `page`: the most that is read of a page, in tokens. */
export function createMeter(page = Infinity) {
  /** What each time of reading took. */
  const rounds: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }[] = [];
  let context = 0;
  let written = 0;
  let searches = 0;
  return {
    hear(event: Event) {
      if (event.type === "message_start") {
        const { input_tokens, cache_read_input_tokens, cache_creation_input_tokens } = event.message.usage;
        const [read, kept] = [cache_read_input_tokens ?? 0, cache_creation_input_tokens ?? 0];
        context = input_tokens + read + kept;
        rounds.push({ input_tokens, output_tokens: 0, cache_read_input_tokens: read, cache_creation_input_tokens: kept });
      } else if (event.type === "content_block_start") {
        const block = event.content_block;
        if (block.type !== "web_search_tool_result" && block.type !== "web_fetch_tool_result") return;
        // A search that failed is free.
        if (block.type === "web_search_tool_result" && Array.isArray(block.content)) searches++;
        context += Math.ceil(tokensOf(block, page));
        rounds.push({ input_tokens: context, output_tokens: 0 });
      } else if (event.type === "content_block_delta") {
        const { delta } = event;
        written += "text" in delta ? (delta.text?.length ?? 0) : "partial_json" in delta ? delta.partial_json.length : 0;
        if (rounds.length) rounds[0].output_tokens = Math.ceil(written / TEXT);
      }
    },
    /** As the API would report it, or undefined when nothing has begun. */
    usage: (): ModelUsage | undefined => (rounds.length ? { iterations: rounds.map((r) => ({ ...r })), server_tool_use: { web_search_requests: searches } } : undefined),
  };
}
