// The pad: opening it and drawing on it as a person would.
import type { Page } from "@playwright/test";
import { expect } from "./app";

export const block = {
  id: "q_FreeBody0001",
  kind: "open",
  question: "A block slides **down** a rough slope at a steady speed. Which forces act on it, and which way does each one point?",
  confidence: true,
  sketch: true,
};

type Point = [number, number];
export function drawing(page: Page, { touch = false, paused = false } = {}) {
  const surface = page.getByRole("region", { name: "Drawing", exact: true });
  /** Hook: Excalidraw's own canvas. */
  const canvas = surface.locator("canvas.interactive");
  let cdp: any;
  // The editor follows the pointer frame by frame, which a paused clock holds back.
  const frame = async () => void (paused && (await page.clock.runFor(20)));
  const pad = {
    surface,
    canvas,
    opener: page.getByRole("button", { name: "Draw", exact: true }),
    /** Hook: what has the focus while drawing. */
    focus: surface.locator(".excalidraw-container"),
    /** What will be sent, as the message box shows it; a question's card does too. */
    going: page.getByRole("group", { name: "Your drawing" }).last(),
    hint: surface.getByText("Write, sketch or work it out here"),
    tool: (name: string) => surface.getByRole("button", { name, exact: true }),
    sent: page.getByRole("button", { name: /^Open your drawing/ }),
    viewer: page.getByRole("dialog"),
    /** Waits for the canvas; beside the chat it is open by itself. */
    async ready(empty = true) {
      await canvas.waitFor({ timeout: 15_000 });
      if (empty) await expect(pad.hint).toBeVisible();
      else await expect(pad.hint).toHaveCount(0);
      await pad.still();
    },
    /** Waits until it has slid into place. */
    still: () => surface.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => {})),
    async open(from = pad.opener.first()) {
      await from.click();
      await pad.ready();
    },
    /** Draws through points given as fractions of the canvas. */
    async stroke(points: Point[], steps = 8) {
      const box = (await canvas.boundingBox())!;
      const [first, ...rest] = points.map(([x, y]): Point => [box.x + x * box.width, box.y + y * box.height]);
      if (!touch) {
        await page.mouse.move(...first);
        await page.mouse.down();
        let from = first;
        for (const to of rest) {
          if (!paused) await page.mouse.move(...to, { steps });
          else
            for (let s = 1; s <= steps; s++) {
              await page.mouse.move(from[0] + ((to[0] - from[0]) * s) / steps, from[1] + ((to[1] - from[1]) * s) / steps);
              await frame();
            }
          from = to;
        }
        await page.mouse.up();
        await frame();
        return;
      }
      cdp ??= await page.context().newCDPSession(page);
      const send = (type: string, p?: Point) =>
        cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
      await send("touchStart", first);
      let from = first;
      for (const to of rest) {
        for (let s = 1; s <= steps; s++) {
          await send("touchMove", [from[0] + ((to[0] - from[0]) * s) / steps, from[1] + ((to[1] - from[1]) * s) / steps]);
          await frame();
        }
        from = to;
      }
      await send("touchEnd");
      await frame();
    },
    /** Time to think, once the editor has taken in the last stroke. Needs a page with a `clock`. */
    async think(ms: number) {
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(0)))));
      await page.clock.runFor(400);
      await page.clock.runFor(ms);
    },
    /** Opens one of the popovers with options: "Colour", "Background", "Width and style", "Arrow options"… */
    popover: (name: string) => page.getByRole("dialog", { name: new RegExp("^" + name) }),
    async options(name: string) {
      await surface.getByRole("region", { name: "Options" }).getByRole("button", { name: new RegExp("^" + name) }).click();
      return pad.popover(name);
    },
    /** Chooses something in a popover and closes it. */
    async choose(name: string, ...choices: string[]) {
      const popover = await pad.options(name);
      for (const choice of choices) await popover.getByRole("button", { name: choice, exact: true }).last().click();
      await page.keyboard.press("Escape");
      await expect(popover).toHaveCount(0);
    },
    async menu(item: string | RegExp) {
      await pad.tool("Menu").click();
      await page.getByRole("menuitem", { name: item }).or(page.getByRole("menuitemcheckbox", { name: item })).click();
    },
    /** A block with its weight. */
    async block() {
      await pad.stroke([[0.35, 0.42], [0.6, 0.42], [0.6, 0.6], [0.35, 0.6], [0.35, 0.42]]);
      await pad.stroke([[0.475, 0.6], [0.475, 0.78], [0.45, 0.74]]);
    },
  };
  return pad;
}
