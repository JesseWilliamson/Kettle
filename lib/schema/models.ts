// The models a chat can be answered by and how hard they think: what the menu in
// the message box offers and what the server accepts. Those of other makers go
// through OpenRouter and carry its names. Prices are in lib/server/usage.ts.
export const MODELS = [
  { id: "moonshotai/kimi-k3.1-pro", name: "Kimi K3.1 Pro", maker: "Moonshot AI" },
  { id: "openai/gpt-6.3-astra", name: "GPT-6.3 Astra", maker: "OpenAI" },
  { id: "openai/gpt-6.2-sol", name: "GPT-6.2 Sol", maker: "OpenAI" },
  { id: "openai/gpt-6.1-terra", name: "GPT-6.1 Terra", maker: "OpenAI" },
  { id: "openai/gpt-6-luna", name: "GPT-6 Luna", maker: "OpenAI" },
  { id: "claude-fable-5-2", name: "Fable 5.2", maker: "Anthropic" },
  { id: "claude-opus-5-6", name: "Opus 5.6", maker: "Anthropic" },
  { id: "claude-sonnet-5-6", name: "Sonnet 5.6", maker: "Anthropic" },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", maker: "Anthropic" },
] as const;
export const EFFORTS = [
  { id: "low", name: "Low" },
  { id: "medium", name: "Medium" },
  { id: "high", name: "High" },
  { id: "xhigh", name: "Extra high" },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];
export type Maker = (typeof MODELS)[number]["maker"];
export type Effort = (typeof EFFORTS)[number]["id"];
export type Mind = { model: ModelId; effort: Effort };

export const DEFAULT_MIND: Mind = { model: "moonshotai/kimi-k3.1-pro", effort: "low" };
/** Where only Claude is connected. */
export const CLAUDE_MIND: Mind = { model: "claude-opus-5-6", effort: "medium" };
export const isModel = (id: unknown): id is ModelId => MODELS.some((m) => m.id === id);
export const isEffort = (id: unknown): id is Effort => EFFORTS.some((e) => e.id === id);
const find = (id: string) => MODELS.find((m) => m.id === id);
export const modelName = (id: string) => find(id)?.name;
export const effortName = (id: string) => EFFORTS.find((e) => e.id === id)?.name;
export const makerOf = (id: string): Maker => find(id)?.maker ?? "Anthropic";
export const isClaude = (id: string) => makerOf(id) === "Anthropic";

/** Kimi knows no levels between low and high. */
export const effortsOf = (model: string) => EFFORTS.filter((e) => makerOf(model) !== "Moonshot AI" || e.id === "low" || e.id === "high");
/** The level the model has that is nearest below the one asked for. */
export function effortFor(model: string, effort: Effort): Effort {
  const rank = (id: Effort) => EFFORTS.findIndex((e) => e.id === id);
  return effortsOf(model).findLast((e) => rank(e.id) <= rank(effort))!.id;
}
