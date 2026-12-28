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
export type Effort = (typeof EFFORTS)[number]["id"];
/** A model of the person's own, in the app on their computer (lib/server/desktop):
    from a service they have a key for, a program on the computer, or an agent. */
export type OwnModel = {
  /** "own:<connection>/<model>" */
  id: `own:${string}`;
  name: string;
  /** What it comes through, such as "Ollama" or "Claude Code". */
  maker: string;
  efforts: Effort[];
  /** Whether it can see pictures; undefined where nobody can tell. */
  sees?: boolean;
  /** What is known of its cost: the price, that a plan or the computer covers it, or nothing. */
  price: "known" | "plan" | "free" | "unknown";
};
export type ModelId = (typeof MODELS)[number]["id"] | OwnModel["id"];
export type Maker = (typeof MODELS)[number]["maker"] | (string & {});
export type Mind = { model: ModelId; effort: Effort };

export const DEFAULT_MIND: Mind = { model: "moonshotai/kimi-k3.1-pro", effort: "low" };
/** Where only Claude is connected. */
export const CLAUDE_MIND: Mind = { model: "claude-opus-5-6", effort: "medium" };
/** The person's own models. Online there are none. On the server they are set in
    one bundle and read in others, which each have this module. */
const own = ((globalThis as { learnbetterOwnModels?: Map<string, OwnModel> }).learnbetterOwnModels ??= new Map());
export function setOwnModels(models: OwnModel[]) {
  own.clear();
  for (const model of models) own.set(model.id, model);
}
export const ownModel = (id: string) => own.get(id);
export const isModel = (id: unknown): id is ModelId => typeof id === "string" && (MODELS.some((m) => m.id === id) || own.has(id));
export const isEffort = (id: unknown): id is Effort => EFFORTS.some((e) => e.id === id);
const find = (id: string) => MODELS.find((m) => m.id === id) ?? own.get(id);
export const modelName = (id: string) => find(id)?.name;
export const effortName = (id: string) => EFFORTS.find((e) => e.id === id)?.name;
export const makerOf = (id: string): Maker => find(id)?.maker ?? "Anthropic";
export const isClaude = (id: string) => makerOf(id) === "Anthropic" && !id?.startsWith("own:");

/** Kimi knows no levels between low and high. */
export const effortsOf = (model: string) => {
  const { efforts } = own.get(model) ?? {};
  return EFFORTS.filter((e) => (efforts ? efforts.includes(e.id) : makerOf(model) !== "Moonshot AI" || e.id === "low" || e.id === "high"));
};
/** The level the model has that is nearest below the one asked for. */
export function effortFor(model: string, effort: Effort): Effort {
  const rank = (id: Effort) => EFFORTS.findIndex((e) => e.id === id);
  const levels = effortsOf(model);
  return (levels.findLast((e) => rank(e.id) <= rank(effort)) ?? levels[0])?.id ?? effort;
}
