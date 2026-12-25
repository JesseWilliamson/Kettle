// Theme, accent colour and the bot character, saved per account. The first
// run carries over what was chosen in the notes app.
import { useSyncExternalStore } from "react";
import { preferences } from "../../account";

export type Theme = "dark" | "light" | "system";
export type Appearance = { theme: Theme; accent: string; blob: string };
export const accents = [
  ["Blue", "#339cff"],
  ["Sky", "#65aff2"],
  ["Mint", "#5fd4a8"],
  ["Iris", "#a98bff"],
  ["Rose", "#f27aa0"],
  ["Apricot", "#f2a65a"],
] as const;
const key = "fillament:appearance";
const hex = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-f]{6}$/i.test(s);

function load(): Appearance {
  const fallback: Appearance = { theme: "dark", accent: accents[0][1], blob: "" };
  try {
    const saved = JSON.parse(preferences.getItem(key) || "null");
    if (saved && typeof saved === "object")
      return {
        theme: ["dark", "light", "system"].includes(saved.theme) ? saved.theme : "dark",
        accent: hex(saved.accent) ? saved.accent : fallback.accent,
        blob: typeof saved.blob === "string" ? saved.blob : "",
      };
    const old = JSON.parse(preferences.getItem("slate:preferences") || "null");
    if (old && typeof old === "object")
      return {
        theme: old.light === true ? "light" : "dark",
        accent: hex(old.accent) ? old.accent : fallback.accent,
        blob: typeof old.blob === "string" ? old.blob : "",
      };
  } catch {}
  return fallback;
}

let current = load();
const listeners = new Set<() => void>();
const light = matchMedia("(prefers-color-scheme: light)");
export const resolvedTheme = (a = current) => (a.theme === "system" ? (light.matches ? "light" : "dark") : a.theme);

export function applyAppearance() {
  const root = document.documentElement;
  const theme = resolvedTheme();
  root.dataset.theme = theme;
  root.style.setProperty("--accent", current.accent);
  root.style.colorScheme = theme;
  // The character picker's styles still read the notes app's theme classes.
  document.body.classList.toggle("theme-light", theme === "light");
  document.body.classList.toggle("theme-dark", theme === "dark");
  document.body.classList.toggle("light", theme === "light");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#ffffff" : "#1c1c1c");
}
light.addEventListener("change", () => {
  if (current.theme !== "system") return;
  applyAppearance();
  listeners.forEach((l) => l());
});

export function setAppearance(patch: Partial<Appearance>) {
  current = { ...current, ...patch };
  try {
    preferences.setItem(key, JSON.stringify(current));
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
