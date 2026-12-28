// The app on one's own computer, as the page knows it: what is connected there
// (Settings, Models) and everything as one file. Only that app loads this.
import { create } from "zustand";
import { accountFetch } from "./account";
import { ApiError, call } from "./api";
import { offer } from "./mind";
import type { Connection, Desktop } from "./schema/desktop";
import type { OwnModel } from "./schema/models";

export const useDesktop = create<{ desktop?: Desktop }>(() => ({}));

type Ask = {
  state: object;
  connect: Record<string, unknown>;
  remove: { id: string };
  adapter: { agent: string };
  set: { background?: string; budgetUsd?: number };
};
/** Asks for a change, and takes over how things are after it. */
export async function change<K extends keyof Ask>(what: K, input: Ask[K]): Promise<Desktop> {
  // An agent has to start first, and an adapter comes from the internet.
  const desktop = await call<Desktop>("/v2/desktop/" + what, input, what === "adapter" ? 180_000 : 90_000);
  offer(desktop.offered, desktop.own);
  useDesktop.setState({ desktop });
  return desktop;
}
export const loadDesktop = () => change("state", {});
/** Looks whether a connection works, at no cost. */
export const tryConnection = (input: Record<string, unknown>) => call<{ note?: string; found?: string[] }>("/v2/desktop/test", input, 90_000);

export async function exportAll(): Promise<{ file: Blob; name: string }> {
  const r = await accountFetch("/v2/desktop/export", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
  if (!r.ok) throw new ApiError("Couldn’t put the file together. Try again.", r.status);
  return { file: await r.blob(), name: `Learnbetter ${new Date().toLocaleDateString("en-CA")}.zip` };
}
export async function importAll(file: File) {
  const r = await accountFetch("/v2/desktop/import", { method: "PUT", body: file });
  if (!r.ok) throw new ApiError((await r.json().catch(() => ({}))).error || "The file couldn’t be imported.", r.status);
}

/** What a connection offers, in a few words. */
export function about(c: Connection): string {
  if (c.kind === "anthropic") return "Claude models";
  if (c.kind === "openrouter") return "GPT and Kimi models";
  const names = (c as Extract<Connection, { models: unknown }>).models.map((m) => m.name);
  return names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", ");
}
/** What it costs. Never a figure nobody knows. */
export function costs(c: Connection, own: OwnModel[]): string {
  if (c.kind === "agent") return "Counts towards the plan or key you use in " + c.name;
  const price = c.kind === "openai" ? own.find((m) => m.id.startsWith(`own:${c.id}/`))?.price : "known";
  return price === "free" ? "Runs on your own computer, free" : price === "known" ? "Billed to your key; the cost is shown under each reply" : "What it costs isn’t known here";
}
