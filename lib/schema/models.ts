// The models a chat can be answered by and how hard they think: what the menu in
// the message box offers and what the server accepts. Prices are in
// lib/server/usage.ts.
export const MODELS = [
  { id: "claude-fable-5-2", name: "Fable 5.2", about: "Strongest, twice the price of Opus" },
  { id: "claude-opus-5-6", name: "Opus 5.6", about: "Strong at everything" },
  { id: "claude-sonnet-5-6", name: "Sonnet 5.6", about: "Half the price of Opus" },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", about: "Fastest, a small part of the price" },
] as const;
export const EFFORTS = [
  { id: "low", name: "Low" },
  { id: "medium", name: "Medium" },
  { id: "high", name: "High" },
  { id: "xhigh", name: "Extra high" },
] as const;
export type ModelId = (typeof MODELS)[number]["id"];
export type Effort = (typeof EFFORTS)[number]["id"];
export type Mind = { model: ModelId; effort: Effort };

export const DEFAULT_MIND: Mind = { model: "claude-opus-5-6", effort: "medium" };
export const isModel = (id: unknown): id is ModelId => MODELS.some((m) => m.id === id);
export const isEffort = (id: unknown): id is Effort => EFFORTS.some((e) => e.id === id);
export const modelName = (id: string) => MODELS.find((m) => m.id === id)?.name;
export const effortName = (id: string) => EFFORTS.find((e) => e.id === id)?.name;
