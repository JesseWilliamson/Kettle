// Maths typed on the drawing pad: $LaTeX$ in a text is set when it is finished.
import { gunzipSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { expect, test } from "../support/app";
import { drawing } from "../support/draw";

test.skip(process.env.TEST_APP === "old");
test.describe.configure({ timeout: 90_000 });
const primes = { at: "/c/c_PrimeSeed001" };

function maths(page: Page, db: any, ui: any) {
  const pad = drawing(page);
  const typing = pad.surface.locator("textarea.excalidraw-wysiwyg");
  const spot = async (x: number, y: number) => {
    const box = (await pad.canvas.boundingBox())!;
    return [box.x + x * box.width, box.y + y * box.height] as const;
  };
  return {
    pad,
    typing,
    spot,
    /** A text at a place given in fractions of the canvas. */
    async write(text: string, x: number, y: number) {
      await pad.tool("Text").click();
      await page.mouse.click(...(await spot(x, y)));
      await typing.fill(text);
      await page.keyboard.press("Escape");
      await expect(typing).toHaveCount(0);
    },
    /** Double click on a place. */
    async open(x: number, y: number) {
      await page.mouse.dblclick(...(await spot(x, y)));
      await expect(typing).toBeVisible();
    },
    /** What is on the pad now, as it is sent and kept. */
    async sent(): Promise<any[]> {
      const before = db.turns.length;
      await expect(pad.going).toBeVisible();
      await ui.message.fill("Look");
      await ui.send.click();
      await expect.poll(() => db.turns.length).toBe(before + 1);
      await page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
      return JSON.parse(gunzipSync(Buffer.from(db.turns.at(-1).drawing.scene, "base64")).toString());
    },
  };
}
const formulas = (text: any) => (text.typeset?.lines ?? []).flatMap((l: any) => l.parts).filter((p: any) => p.formula).length;

test("a formula is set when it is finished, sent with its source, and edited as its source", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const m = maths(page, db, ui);
  await m.pad.ready();
  await m.write("Area $\\frac{1}{2}bh$ here", 0.3, 0.4);
  const [text] = await m.sent();
  expect(formulas(text)).toBe(1);
  expect(text.originalText).toBe("Area $\\frac{1}{2}bh$ here");
  expect(text.height, "as high as the fraction").toBeGreaterThan(text.fontSize * 1.4);
  expect(db.turns.at(-1).drawing.text, "Claude gets the source too").toBe("Area $\\frac{1}{2}bh$ here");

  // After a reload, from what was sent.
  await page.reload();
  await m.pad.sent.click();
  await m.pad.viewer.getByRole("button", { name: "Continue from this drawing" }).click();
  await expect(m.pad.going).toBeVisible();
  await m.pad.tool("Select").click();
  await m.open(0.5, 0.5);
  await expect(m.typing).toHaveValue("Area $\\frac{1}{2}bh$ here");
  // Half typed, it stays as it is, and nothing is lost.
  await m.typing.fill("Area $\\frac{1}{2$ here");
  await page.keyboard.press("Escape");
  const [broken] = await m.sent();
  expect(broken.typeset).toBeNull();
  expect(broken.text).toBe("Area $\\frac{1}{2$ here");
});

test("an amount of money stays text, and loads no typesetter", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const m = maths(page, db, ui);
  await m.pad.ready();
  await m.write("It costs $5 and $6", 0.3, 0.4);
  const [text] = await m.sent();
  expect(text.typeset).toBeNull();
  expect(text.text).toBe("It costs $5 and $6");
});

test("in a shape and on an arrow, which make room for it", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const m = maths(page, db, ui);
  await m.pad.ready();
  await m.pad.tool("Rectangle").click();
  await m.pad.stroke([[0.3, 0.15], [0.45, 0.2]]);
  await m.open(0.375, 0.175);
  await m.typing.fill("$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$");
  await page.keyboard.press("Escape");
  await m.pad.tool("Arrow").click();
  await m.pad.stroke([[0.15, 0.7], [0.85, 0.7]]);
  await page.keyboard.press("Escape");
  await m.pad.tool("Select").click();
  await m.open(0.5, 0.7);
  await m.typing.fill("$\\lim_{n \\to \\infty} s_n$");
  await page.keyboard.press("Escape");
  const all = await m.sent();
  const [box, arrow] = [all.find((e) => e.type === "rectangle"), all.find((e) => e.type === "arrow")];
  const [inBox, onArrow] = [box, arrow].map((c) => all.find((e) => e.containerId === c.id));
  for (const text of [inBox, onArrow]) expect(formulas(text)).toBe(1);
  // The formula lies in the box, which has grown around it.
  expect(inBox.x).toBeGreaterThan(box.x);
  expect(inBox.x + inBox.width).toBeLessThan(box.x + box.width);
  expect(inBox.y).toBeGreaterThan(box.y);
  expect(inBox.y + inBox.height).toBeLessThan(box.y + box.height);
  expect(Math.abs(onArrow.y + onArrow.height / 2 - arrow.y)).toBeLessThan(12);
});

test("undo and copies keep it", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const m = maths(page, db, ui);
  await m.pad.ready();
  await m.write("$\\sqrt{2}$", 0.4, 0.4);
  await expect
    .poll(async () => {
      await page.keyboard.press("Control+c");
      return page.evaluate(() => navigator.clipboard.readText());
    }, "the typesetter has come")
    .toContain('"formula"');
  await page.keyboard.press("Control+v");
  await page.waitForTimeout(300);
  const both = await m.sent();
  expect(both.map(formulas)).toEqual([1, 1]);
  expect(both[1].width).toBeCloseTo(both[0].width, 3);
  // The last drawing comes back, then the copy goes, then the text.
  for (let i = 0; i < 2; i++) await m.pad.tool("Undo").click();
  expect((await m.sent()).map(formulas)).toEqual([1]);
});

test("made bigger, and turned, it is the same formula", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const m = maths(page, db, ui);
  await m.pad.ready();
  await m.write("$\\frac{\\pi}{2}$", 0.5, 0.5);
  // Its corner is where the click was, and it is selected.
  const [x, y] = await m.spot(0.5, 0.5);
  const [w, h] = [20, 31];
  await page.waitForTimeout(500);
  await m.pad.tool("Select").click();
  await page.mouse.click(x + w / 2, y + h / 2);
  // By the handle at the lower right, a few pixels outside the text.
  await page.mouse.move(x + w + 5, y + h + 5);
  await page.mouse.down();
  await page.mouse.move(x + w * 3 + 5, y + h * 3 + 5, { steps: 6 });
  await page.mouse.up();
  // And by the one above it, a quarter turn around its middle.
  const [mx, my] = [x + w * 1.5, y + h * 1.5];
  await page.mouse.move(mx, y - 21);
  await page.mouse.down();
  await page.mouse.move(mx + 60, my - 60, { steps: 4 });
  await page.mouse.move(mx + 120, my, { steps: 4 });
  await page.mouse.up();
  const [text] = await m.sent();
  expect(formulas(text)).toBe(1);
  expect(text.fontSize).toBeGreaterThan(50);
  expect(text.angle).toBeCloseTo(Math.PI / 2, 0);
  expect(text.width / text.fontSize, "its box grew as it did").toBeCloseTo(w / 20, 1);
  expect(text.height / text.fontSize).toBeCloseTo(h / 20, 1);
});
