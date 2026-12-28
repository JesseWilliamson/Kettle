// Theme and accent colour, saved per account. The first run carries over what
// was chosen in the notes app.
import { useSyncExternalStore } from "react";
import { preferences } from "./account";

export type Theme = "dark" | "light" | "system";
export type Appearance = { theme: Theme; accent: string };
export const accents = [
  ["Blue", "#339cff"],
  ["Sky", "#65aff2"],
  ["Mint", "#5fd4a8"],
  ["Iris", "#a98bff"],
  ["Rose", "#f27aa0"],
  ["Apricot", "#f2a65a"],
] as const;
const key = "learnbetter:appearance";
const hex = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s);

function load(): Appearance {
  const fallback: Appearance = { theme: "dark", accent: accents[0][1] };
  try {
    const saved = JSON.parse(preferences.getItem(key) || "null");
    if (saved && typeof saved === "object")
      return {
        theme: ["dark", "light", "system"].includes(saved.theme) ? saved.theme : "dark",
        accent: hex(saved.accent) ? saved.accent : fallback.accent,
      };
    const old = JSON.parse(preferences.getItem("slate:preferences") || "null");
    if (old && typeof old === "object")
      return {
        theme: old.light === true ? "light" : "dark",
        accent: hex(old.accent) ? old.accent : fallback.accent,
      };
  } catch {}
  return fallback;
}

let current = load();
const listeners = new Set<() => void>();
const light = matchMedia("(prefers-color-scheme: light)");
/** As last applied: the query itself changes before its event, and the page's colours with that. */
let day = light.matches;
export const resolvedTheme = (a = current) => (a.theme === "system" ? (day ? "light" : "dark") : a.theme);

export const currentAppearance = () => current;

export function applyAppearance() {
  const root = document.documentElement;
  const theme = resolvedTheme();
  root.dataset.theme = theme;
  root.style.setProperty("--brand", current.accent);
  root.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#ffffff" : "#1c1c1c");
}
light.addEventListener("change", () => {
  day = light.matches;
  if (current.theme !== "system") return;
  // A new object, or those who show the theme aren't told.
  current = { ...current };
  applyAppearance();
  listeners.forEach((l) => l());
});

/** Without `keep` it lasts until the page is reloaded. */
export function setAppearance(patch: Partial<Appearance>, keep = true) {
  current = { ...current, ...patch };
  try {
    if (keep) preferences.setItem(key, JSON.stringify(current));
  } catch {}
  applyAppearance();
  listeners.forEach((l) => l());
}
export const useAppearance = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
