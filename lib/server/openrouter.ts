// The chat's models that aren't Claude, reached through OpenRouter, which takes
// and answers requests in the shape of Anthropic's API. What only Claude has is
// left out by ai.ts; what only OpenRouter has is added here.
import Anthropic from "@anthropic-ai/sdk";
import { isClaude, makerOf, modelName } from "@/lib/schema/models";
import type { Clients } from "./clients";
import { Invalid } from "./errors";
import { keyOf } from "./secret";
import { otherModels } from "./site";

/** Many companies run the open models, at different speeds and prices (USD per
    million tokens). Only those that keep nothing for training are asked. */
const providers = (model: string) => ({
  data_collection: "deny",
  ...(makerOf(model) === "Moonshot AI" ? { preferred_min_throughput: 40, max_price: { prompt: 2.5, completion: 12.5 } } : {}),
});

/** The key is put in when a request goes out: online it has to be fetched first,
    and in local dev it may be added meanwhile. */
export const openRouter = (options?: ConstructorParameters<typeof Anthropic>[0]) =>
  new Anthropic({
    baseURL: "https://openrouter.ai/api",
    authToken: "later",
    apiKey: null,
    fetch: async (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("authorization", "Bearer " + (await keyOf("OPENROUTER")));
      return fetch(url, { ...init, headers });
    },
    ...options,
  });
let client: Anthropic | undefined;

/** Sends each request to whoever serves its model. */
export function withOtherModels(claude: Clients["ai"], other: () => Clients["ai"] = () => (client ??= openRouter()), connected = otherModels): Clients["ai"] {
  const stream: Clients["ai"]["beta"]["messages"]["stream"] = (params, options) => {
    if (isClaude(params.model)) return claude.beta.messages.stream(params, options);
    if (!connected()) throw new Invalid(modelName(params.model) + " isn’t connected here. Choose another model below.");
    const answer = other().beta.messages.stream({ ...params, provider: providers(params.model) } as typeof params, options);
    // What it really cost comes last. The SDK only keeps the fields it knows.
    answer.on("streamEvent", (event, message) => {
      if (event.type !== "message_delta") return;
      const { cost } = event.usage as { cost?: number | null };
      if (typeof cost === "number") Object.assign(message.usage, { cost });
    });
    return answer;
  };
  return { beta: { messages: { stream } } } as Clients["ai"];
}
