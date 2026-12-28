// Which model answers and how hard it thinks, as last chosen on this device. It
// holds for every chat, from the next message on.
import { useSyncExternalStore } from "react";
import { onComputer, otherModels, preferences } from "./account";
import { CLAUDE_MIND, DEFAULT_MIND, effortFor, isClaude, isEffort, isModel, MODELS, setOwnModels, type Mind, type OwnModel } from "./schema/models";

const key = "learnbetter:mind";
/** The models that can answer here. */
export let offered: { id: Mind["model"]; name: string; maker: string }[] = MODELS.filter((m) => otherModels || isClaude(m.id));
export let usual = otherModels ? DEFAULT_MIND : CLAUDE_MIND;
/** With a level of thinking the model has. */
const fit = ({ model, effort }: Mind): Mind => ({ model, effort: effortFor(model, effort) });
function load(): Mind {
  try {
    const { model, effort } = JSON.parse(preferences.getItem(key) || "{}") ?? {};
    if (!isModel(model) || !offered.some((m) => m.id === model)) return usual;
    return fit({ model, effort: isEffort(effort) ? effort : usual.effort });
  } catch {
    return usual;
  }
}
let current: Mind | undefined;
const listeners = new Set<() => void>();
/** In the app on one's own computer: what is connected there, after what the account has (lib/desktop.ts). */
export function offer(ids: string[], own: OwnModel[]) {
  setOwnModels(own);
  const all: typeof offered = [...MODELS, ...own];
  offered = ids.flatMap((id) => all.find((m) => m.id === id) ?? []);
  const wanted = otherModels ? DEFAULT_MIND : CLAUDE_MIND;
  const first = offered.find((m) => m.id === wanted.model) ?? offered[0];
  usual = first ? fit({ model: first.id, effort: wanted.effort }) : CLAUDE_MIND;
  current = undefined;
  listeners.forEach((l) => l());
}

if (onComputer) offer(onComputer.offered, onComputer.own);

export const currentMind = () => (current ??= load());
export function setMind(patch: Partial<Mind>) {
  current = fit({ ...currentMind(), ...patch });
  try {
    preferences.setItem(key, JSON.stringify(current));
  } catch {}
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useMind = () => useSyncExternalStore(subscribe, currentMind);
