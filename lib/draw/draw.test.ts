// The colours of drawings, the pad's width, and drawings stored by older versions.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { current, type PadDraft } from "./pads";
import { colors, contrast, DARK_SURFACE, fillName, LIGHT_SURFACE, OLD_FILLS, OLD_STROKES, rgb, strokeName, STROKES } from "./palette";
import { CHAT_MIN, PAD_MIN, widthIn } from "./panel";
import { recolor } from "./recolor";

const accents = ["#339cff", "#ffe14d", "#101010", "#ff5fa2", "#fafafa"];

test("ink and paper are the site's text and page colours", () => {
  const css = readFileSync("app/globals.css", "utf8");
  const [dark, light] = ["background", "foreground"].map((name) => [...css.matchAll(new RegExp(`--${name}: (#\\w+)`, "g"))].map((m) => m[1])).reduce(
    ([d, l], [a, b]) => [[...d, a], [...l, b]],
    [[], []] as string[][],
  );
  expect(dark).toEqual([DARK_SURFACE, colors({ dark: true, accent: accents[0] }).$ink]);
  expect(light).toEqual([LIGHT_SURFACE, colors({ dark: false, accent: accents[0] }).$ink]);
});

test("every stroke can be seen in both themes, whatever the accent is", () => {
  for (const dark of [true, false])
    for (const accent of accents) {
      const now = colors({ dark, accent });
      for (const name of STROKES) expect(contrast(now[name], now.$surface), `${name} ${accent} ${dark}`).toBeGreaterThan(3);
    }
});

test("older colours get the nearest name", () => {
  expect(Object.keys(OLD_STROKES).map(strokeName)).toEqual(Object.values(OLD_STROKES));
  expect(Object.keys(OLD_FILLS).map(fillName)).toEqual(Object.values(OLD_FILLS));
  expect(["#000", "#343a40", "#c2255c", "#0c8599", "$red"].map(strokeName)).toEqual(["$ink", "$ink", "$red", "$accent", "$red"]);
  expect([strokeName("transparent"), fillName("transparent"), fillName("#ffffff")]).toEqual(["transparent", "transparent", "$surface"]);
});

test("a picture takes the colours and the surface of the theme, old ones too", () => {
  const to = colors({ dark: true, accent: "#339cff" });
  const paint = (hex: string, accent?: string) => {
    const pixel = new Uint8ClampedArray([...rgb(hex)!, 255]);
    recolor(pixel, accent, to, [46, 46, 46]);
    return "#" + [...pixel.slice(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join("");
  };
  for (const accent of ["#339cff", "#ff5fa2"]) {
    const made = colors({ dark: false, accent });
    expect(paint("#ffffff", accent)).toBe("#2e2e2e");
    for (const name of STROKES) expect(paint(made[name], accent), name + accent).toBe(to[name]);
  }
  for (const [old, name] of Object.entries(OLD_STROKES)) expect(paint(old), old).toBe(to[name]);
  // The edge of a line stays half paper, half ink.
  expect(paint("#8e8e8f", "#339cff")).toBe("#8a8a8a");
});

test("the pad leaves the chat room to read", () => {
  expect(widthIn(1100)).toBe(506);
  expect(widthIn(2300)).toBe(880);
  expect(widthIn(1100, 5000)).toBe(1100 - CHAT_MIN);
  expect(widthIn(1100, 10)).toBe(PAD_MIN);
  expect(widthIn(700, 600)).toBe(PAD_MIN);
});

test("an unsent drawing with earlier versions becomes one picture", () => {
  const scene = [{ id: "a", type: "freedraw", x: 0, y: 0, height: 1 }];
  const shot = (src: string) => ({ src, w: 2, h: 1, at: 1 });
  const old = { saved: { scene }, work: { shots: [shot("early"), shot("done")], text: "F", scene: "packed" } };
  const draft: PadDraft = { scene, picture: { src: "done", w: 2, h: 1 }, text: "F", packed: "packed" };
  expect(current(old)).toEqual(draft);
  expect(current(draft)).toBe(draft);
});
