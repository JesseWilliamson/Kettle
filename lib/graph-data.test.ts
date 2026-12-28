import { afterEach, expect, test, vi } from "vitest";
import { blended, defaults, greys, loadSettings, saveSettings } from "./graph-data";

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
};

test("the better known, the further a grey is from the background, in even steps", () => {
  // The graph's surface and its notes (graph.css, graph-data.ts).
  for (const [theme, surface, note, end] of [
    ["dark", "#1d1d1d", "#5d5a54", "#ffffff"],
    ["light", "#fbfbfb", "#c9c5bb", "#000000"],
  ] as const) {
    const all = greys(theme);
    expect(all).toHaveLength(101);
    for (const grey of all) expect(grey).toMatch(/^#([\da-f]{2})\1\1$/);
    expect(contrast(all[0], surface), "the least known can still be seen").toBeGreaterThan(3);
    expect(contrast(all[0], note), "and is no note").toBeGreaterThan(1.3);
    expect(all).not.toContain(end);
    // A grey's OKLCH lightness is the cube root of its light.
    const lightness = all.map((grey) => Math.cbrt(luminance(grey)));
    const step = (lightness[100] - lightness[0]) / 100;
    expect(Math.sign(step)).toBe(theme === "dark" ? 1 : -1);
    // Off by no more than one of the 256 levels a colour has.
    lightness.forEach((l, i) => expect(Math.abs(l - lightness[0] - i * step), theme + " " + i).toBeLessThan(0.0045));
  }
});

afterEach(() => vi.unstubAllGlobals());
function stored(value?: unknown) {
  const items = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => items.get(k) ?? null,
    setItem: (k: string, v: string) => void items.set(k, v),
  });
  if (value !== undefined) items.set("slate-user-:learnbetter:graph", JSON.stringify(value));
}

test("saved settings load, also those from when dots had the colours of their sources", () => {
  stored({ sources: true, size: 1.4, notes: false, groups: [{ query: "prime", color: "#e07b77" }] });
  const old = loadSettings();
  expect(old).toEqual({ ...defaults, size: 1.4, notes: false, groups: [{ query: "prime", color: "#e07b77" }] });
  stored("nothing useful");
  expect(loadSettings()).toEqual(defaults);
});

test("lightness shows recall unless something else was chosen", () => {
  const shown = (saved?: unknown) => {
    stored(saved);
    return loadSettings().recall;
  };
  expect(shown()).toBe("lightness");
  // Saved before it existed, and when it was a switch that was off by default:
  // settings are saved whole, so nobody need have switched it off.
  expect(shown({ recall: false, size: 1.4 })).toBe("lightness");
  expect(shown({ ...defaults, recall: false, lightness: false, notes: false })).toBe("lightness");
  expect(shown({ recall: false, lightness: true })).toBe("lightness");
  expect(shown({ recall: true, lightness: false }), "a colour that was switched on stays").toBe("colour");
  expect(shown({ recall: "sideways" })).toBe("lightness");
  for (const recall of ["off", "colour", "lightness"] as const) {
    saveSettings({ ...defaults, recall });
    expect(loadSettings().recall, "a choice from now on is kept").toBe(recall);
  }
});

test("mixed colours lie between those they are of", () => {
  expect(blended(["#ecae68"])).toBe("#ecae68");
  expect(blended(["#ecae68", "#62bbad"])).toBe(blended(["#62bbad", "#ecae68"]));
  const part = (hex: string, i: number) => parseInt(hex.slice(i, i + 2), 16);
  for (const i of [1, 3, 5]) {
    const [a, b, mix] = ["#ecae68", "#e07b77", blended(["#ecae68", "#e07b77"])].map((c) => part(c, i));
    expect(mix).toBeGreaterThanOrEqual(Math.min(a, b) - 8);
    expect(mix).toBeLessThanOrEqual(Math.max(a, b) + 8);
  }
});
