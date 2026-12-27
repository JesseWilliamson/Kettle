// The graphing calculator: opening it, typing in it and using it as a person would.
import type { Page } from "@playwright/test";
import { expect } from "./app";

export function plotting(page: Page, { paused = false } = {}) {
  const surface = page.getByRole("region", { name: "Plot", exact: true });
  const wait = (ms: number) => (paused ? page.clock.runFor(ms) : page.waitForTimeout(ms));
  const plot = {
    surface,
    opener: page.getByRole("button", { name: "Plot", exact: true }),
    /** Hook: the canvas that shows it and takes the pointer. In 3D there is another behind it. */
    canvas: surface.locator("[data-graph]"),
    list: surface.getByRole("list", { name: "Formulas" }),
    /** Hook: a row, whatever it is. */
    row: (n: number) => surface.locator("[data-row]").nth(n),
    /** What a row says is wrong or missing. The field has a status of its own, for screen readers. */
    message: (n: number) => plot.row(n).locator("p[role=status]"),
    /** What is read off the plot. */
    readout: surface.locator("[data-graph] + [role=status]"),
    keypad: surface.getByRole("group", { name: "Keys for maths" }),
    button: (name: string) => surface.getByRole("button", { name, exact: true }),
    async open(from = plot.opener.first()) {
      await from.click();
      await plot.ready();
    },
    async ready() {
      await plot.canvas.waitFor({ timeout: 15_000 });
      await surface.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {}));
    },
    /** Types formulas where the caret is, each in a row of its own. */
    async type(...rows: string[]) {
      for (const [i, row] of rows.entries()) {
        if (i) await page.keyboard.press("Enter");
        await page.keyboard.type(row);
      }
    },
    /** Every row as it is stored: LaTeX, a note's text, or the cells of a table. */
    rows: () =>
      surface.locator("[data-row]").evaluateAll((all) =>
        all.map((row) => {
          const cells = [...row.querySelectorAll<HTMLInputElement>("[data-cell]")];
          return cells.length ? cells.map((c) => c.value).join("|") : (row.querySelector("textarea") ?? (row.querySelector("math-field") as unknown as HTMLTextAreaElement))?.value;
        }),
      ),
    /** Where a place on the plot is on the page. The start view shows −10 to 10 across its free part. */
    async at(x: number, y: number) {
      const box = (await plot.canvas.boundingBox())!;
      const list = (await surface.getByRole("region", { name: "List" }).boundingBox())!;
      const wide = list.x + list.width < box.x + box.width / 2;
      const left = wide ? list.x + list.width + 8 : box.x + 8;
      const unit = (box.x + box.width - 8 - left) / 20;
      const middle = await plot.canvas.evaluate((el) => Number((el as HTMLElement).dataset.middle));
      return { x: left + (10 + x) * unit, y: box.y + middle - y * unit };
    },
    async move(x: number, y: number, steps = 1) {
      const to = await plot.at(x, y);
      await page.mouse.move(to.x, to.y, { steps });
    },
    async drag(from: [number, number], to: [number, number]) {
      await plot.move(...from);
      await page.mouse.down();
      await plot.move(...to, 8);
      await page.mouse.up();
    },
    /** The colours on the canvas that aren't its paper or its grid, as "#rrggbb", most of them first. */
    colors: () =>
      plot.canvas.evaluate((el) => {
        const { data } = (el as HTMLCanvasElement).getContext("2d")!.getImageData(0, 0, (el as HTMLCanvasElement).width, (el as HTMLCanvasElement).height);
        const seen = new Map<string, number>();
        for (let i = 0; i < data.length; i += 4) {
          const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
          if (Math.max(r, g, b) - Math.min(r, g, b) < 24) continue;
          const color = "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
          seen.set(color, (seen.get(color) ?? 0) + 1);
        }
        return [...seen].filter(([, n]) => n > 40).sort((a, b) => b[1] - a[1]).map(([c]) => c);
      }),
    /** How much of what is seen of the plot is about blue, in 3D too, as a share. */
    async blue() {
      const png = (await page.screenshot({ clip: (await plot.canvas.boundingBox())! })).toString("base64");
      return page.evaluate(async (png) => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }));
        const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, image.width, image.height);
        let n = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 2] - data[i] > 60) n++;
        return n / (image.width * image.height);
      }, png);
    },
    shows: (color: string, on = true) => expect.poll(async () => (await plot.colors()).includes(color)).toBe(on),
    async menu(item: string | RegExp) {
      await plot.button("Menu").click();
      await page.getByRole("menuitem", { name: item }).or(page.getByRole("menuitemcheckbox", { name: item })).click();
    },
    wait,
  };
  return plot;
}
/** In the dark theme, with the accent colour everybody starts with. */
export const DARK = { accent: "#339cff", red: "#ff7b72", green: "#67d08f", orange: "#e8b64c" };
