// The chat's models that aren't Claude, reached through OpenRouter, which takes
// and answers requests in the shape of Anthropic's API. What only Claude has is
// left out by ai.ts; what only OpenRouter has is added here.
import Anthropic from "@anthropic-ai/sdk";
import { isClaude, makerOf, modelName } from "@/lib/schema/models";
import type { Clients } from "./clients";
import { Invalid } from "./errors";
import { otherModels } from "./site";

/** Many companies run the open models, at different speeds and prices (USD per
    million tokens). Only those that keep nothing for training are asked. */
const providers = (model: string) => ({
  data_collection: "deny",
  ...(makerOf(model) === "Moonshot AI" ? { preferred_min_throughput: 40, max_price: { prompt: 2.5, completion: 12.5 } } : {}),
});

let connected: { key: string; client: Anthropic } | undefined;
function openRouter() {
  const key = process.env.OPENROUTER_API_KEY!;
  // Read each time: the key may be added while local dev runs.
  if (connected?.key !== key) connected = { key, client: new Anthropic({ baseURL: "https://openrouter.ai/api", authToken: key, apiKey: null }) };
  return connected!.client;
}

/** Sends each request to whoever serves its model. */
export function withOtherModels(claude: Clients["ai"], other: () => Clients["ai"] = openRouter): Clients["ai"] {
  const stream: Clients["ai"]["beta"]["messages"]["stream"] = (params, options) => {
    if (isClaude(params.model)) return claude.beta.messages.stream(params, options);
    if (!otherModels()) throw new Invalid(modelName(params.model) + " isn’t connected here. Choose another model below.");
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
