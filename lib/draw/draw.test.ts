// The colours of drawings, the pad's width, and drawings stored by older versions.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { current, type PadDraft } from "./pads";
import { colors, contrast, customIn, DARK_SURFACE, fillName, fromHex, fromScreen, known, LIGHT_SURFACE, OLD_FILLS, OLD_STROKES, rgb, SHADES, strokeName, STROKES } from "./palette";
import { covered, layout, TOOLS } from "./layout";
import { optionsOf, pinned, valid } from "./options";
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

test("a colour of somebody's own turns round in the dark, and can be read back from the screen", () => {
  const [light, dark] = [false, true].map((d) => colors({ dark: d, accent: "#339cff" }));
  expect(fromHex("FFF", light)).toBe("$surface");
  expect(fromHex("#c62828", light)).toBe("$red");
  expect(fromHex("#12345", light)).toBeUndefined();
  expect([customIn("$#ffffff", dark), customIn("$#000000", dark), customIn("$#7ab8f0", light)]).toEqual([dark.$surface, dark.$ink, "#7ab8f0"]);
  expect(fromScreen(dark["$teal-soft"], dark, light)).toBe("$teal-soft");
  for (const own of ["#7ab8f0", "#806040", "#b0c4a0"]) {
    const back = rgb(fromScreen(customIn("$" + own, dark), dark, light)!.slice(1))!;
    rgb(own)!.forEach((v, i) => expect(Math.abs(v - back[i]), own).toBeLessThan(4));
  }
  expect([strokeName("$#7ab8f0"), fillName("$#7ab8f0"), known("$#7ab8f"), known("$#7AB8F0")]).toEqual(["$#7ab8f0", "$#7ab8f0", false, false]);
  expect(pinned(["a", "b", "c"], "d", 1)).toEqual(["a", "d", "c"]);
  expect(pinned(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
});

test("a picture takes the colours and the surface of the theme, old ones too", () => {
  const to = colors({ dark: true, accent: "#339cff" });
  const paint = (hex: string, accent?: string, custom?: string[]) => {
    const pixel = new Uint8ClampedArray([...rgb(hex)!, 255]);
    recolor(pixel, { accent, custom }, to, [46, 46, 46]);
    return "#" + [...pixel.slice(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join("");
  };
  for (const accent of ["#339cff", "#ff5fa2"]) {
    const made = colors({ dark: false, accent });
    expect(paint("#ffffff", accent)).toBe("#2e2e2e");
    for (const name of STROKES)
      for (const shade of Object.keys(SHADES)) {
        const [is, want] = [paint(made[name + shade], accent), colors({ dark: true, accent: "#339cff", surface: "#2e2e2e" })[name + shade]];
        // Rounding is off by a step or two in the faint ones.
        rgb(is)!.forEach((v, i) => expect(Math.abs(v - rgb(want)![i]), `${name}${shade} ${accent}: ${is} ${want}`).toBeLessThanOrEqual(3));
      }
  }
  for (const [old, name] of Object.entries(OLD_STROKES)) expect(paint(old), old).toBe(to[name]);
  // One that isn't of the list goes with it.
  expect(paint("#7ab8f0", "#339cff", ["$#7ab8f0"])).toBe(customIn("$#7ab8f0", to));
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

test("the toolbar fits every pad, and only what is seldom used goes into its menu", () => {
  for (const touch of [false, true])
    for (let width = 312; width < 1500; width += 7) {
      const at = layout({ width, height: 800, touch });
      const items = at.tools.length + (at.more.length ? 1 : 0);
      expect(items * (at.tap + 2) + (at.tools.includes("lock") ? 9 : 0) + 10, `${width} ${touch}`).toBeLessThanOrEqual(width - (touch ? 8 : 16) - (at.form === "row" ? at.tap + 6 : 0));
      expect([...at.tools, ...at.more].sort()).toEqual([...TOOLS].sort());
      for (const tool of ["selection", "freedraw", "text", "eraser"] as const) expect(at.tools).toContain(tool);
      expect(at.more.length).not.toBe(1);
      const { left, bottom } = covered(at);
      expect(left / width).toBeLessThan(0.34);
      expect(bottom).toBeLessThan(140);
    }
  const form = (width: number, touch = false, height = 800) => layout({ width, height, touch }).form;
  expect([form(400), form(540), form(900), form(900, false, 400), form(390, true), form(540, true)]).toEqual(["strip", "strip", "panel", "strip", "row", "strip"]);
  expect(layout({ width: 400, height: 800, touch: false }).more).toEqual([]);
});

test("remembered options are only what a drawing can have", () => {
  const kept = { currentItemStrokeColor: "$teal-half", currentItemBackgroundColor: "transparent", currentItemRoughness: 0, currentItemStartArrowhead: null, gridModeEnabled: true };
  expect(valid({ ...kept, currentItemOpacity: 0, currentItemFontFamily: 99, currentItemStrokeWidth: 77, activeTool: "eraser", scrollX: 4, __proto__: null })).toEqual(kept);
  for (const color of ["#ff0000", "$select", "$grid-bold", "$nothing", "transparent", 4]) expect(valid({ currentItemStrokeColor: color })).toEqual({});
  for (const nothing of [null, "text", 3]) expect(valid(nothing)).toEqual({});
  // A line's width is stored as the pen's, which the pad opens with.
  expect(JSON.parse(optionsOf({ currentItemStrokeWidth: 4, scrollX: 1 }))).toEqual({ currentItemStrokeWidth: 1.9 });
});
