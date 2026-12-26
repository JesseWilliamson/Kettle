// Which model answers and how hard it thinks, as last chosen on this device. It
// holds for every chat, from the next message on.
import { useSyncExternalStore } from "react";
import { preferences } from "./account";
import { DEFAULT_MIND, isEffort, isModel, type Mind } from "./schema/models";

const key = "fillament:mind";
function load(): Mind {
  try {
    const { model, effort } = JSON.parse(preferences.getItem(key) || "{}") ?? {};
    return { model: isModel(model) ? model : DEFAULT_MIND.model, effort: isEffort(effort) ? effort : DEFAULT_MIND.effort };
  } catch {
    return DEFAULT_MIND;
  }
}
let current: Mind | undefined;
const listeners = new Set<() => void>();

export const currentMind = () => (current ??= load());
export function setMind(patch: Partial<Mind>) {
  current = { ...currentMind(), ...patch };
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
