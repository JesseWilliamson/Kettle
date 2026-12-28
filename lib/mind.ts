// Which model answers and how hard it thinks, as last chosen on this device. It
// holds for every chat, from the next message on.
import { useSyncExternalStore } from "react";
import { otherModels, preferences } from "./account";
import { CLAUDE_MIND, DEFAULT_MIND, effortFor, isClaude, isEffort, isModel, MODELS, type Mind } from "./schema/models";

const key = "learnbetter:mind";
/** The models that can answer here. */
export const offered = MODELS.filter((m) => otherModels || isClaude(m.id));
export const usual = otherModels ? DEFAULT_MIND : CLAUDE_MIND;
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
