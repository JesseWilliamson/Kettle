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
    /** What was read off the plot last. */
    readout: surface.locator("[data-graph] + [role=status]"),
    /** All that is read off it: the last one, and then those that are open besides, the oldest first. */
    labels: surface.locator("[data-graph] + [role=status]:visible, [role=note]:visible"),
    keypad: surface.getByRole("group", { name: "Keys for maths" }),
    button: (name: string) => surface.getByRole("button", { name, exact: true }),
    async open(from = plot.opener.first()) {
      await from.click();
      await plot.ready();
    },
    async ready() {
      await plot.canvas.waitFor({ timeout: 15_000 });
      await surface.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)).then(() => {}));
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
    /** Where a place on the plot is on the page. The start view shows −10 to 10 across it. */
    async at(x: number, y: number) {
      const box = (await plot.canvas.boundingBox())!;
      const left = box.x + 8;
      const unit = (box.width - 16) / 20;
      const middle = await plot.canvas.evaluate((el) => Number((el as HTMLElement).dataset.middle));
      return { x: left + (10 + x) * unit, y: box.y + middle - y * unit };
    },
    async move(x: number, y: number, steps = 1) {
      const to = await plot.at(x, y);
      await page.mouse.move(to.x, to.y, { steps });
    },
    /** Goes to a place worth knowing until it is told: that is worked out once its curve is in hand. */
    finds: (x: number, y: number, text: string) =>
      expect(async () => {
        await plot.move(x + 0.05, y);
        await plot.move(x, y);
        await expect(plot.readout).toHaveText(text, { timeout: 300 });
      }).toPass(),
    async click(x: number, y: number) {
      const at = await plot.at(x, y);
      await page.mouse.click(at.x, at.y);
    },
    async drag(from: [number, number], to: [number, number]) {
      await plot.move(...from);
      await page.mouse.down();
      await plot.move(...to, 8);
      await page.mouse.up();
    },
    /** One finger or two on the canvas, through places on the plot. Without `up` they stay on it. */
    async fingers(ways: [from: [number, number], to: [number, number]][], { steps = 5, up = true } = {}) {
      const cdp = await page.context().newCDPSession(page);
      const ends = await Promise.all(ways.map(async ([a, b]) => [await plot.at(...a), await plot.at(...b)]));
      const send = (type: string, share?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: share === undefined ? [] : ends.map(([a, b], id) => ({ id, x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share })) } as never);
      await send("touchStart", 0);
      for (let s = 1; s <= steps; s++) await send("touchMove", s / steps);
      if (up) await send("touchEnd");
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
    blue: async () => (await plot.blueAt()).share,
    /** And the middle of that on the page. */
    async blueAt(part?: { x: number; y: number; width: number; height: number }) {
      const png = (await page.screenshot({ clip: part ?? (await plot.canvas.boundingBox())! })).toString("base64");
      const found = await page.evaluate(async (png) => {
        const image = await createImageBitmap(new Blob([Uint8Array.from(atob(png), (c) => c.charCodeAt(0))], { type: "image/png" }));
        const context = new OffscreenCanvas(image.width, image.height).getContext("2d")!;
        context.drawImage(image, 0, 0);
        const { data } = context.getImageData(0, 0, image.width, image.height);
        let [n, x, y] = [0, 0, 0];
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 2] - data[i] <= 60) continue;
          n++;
          x += (i / 4) % image.width;
          y += Math.floor(i / 4 / image.width);
        }
        return { share: n / (image.width * image.height), x: x / n, y: y / n };
      }, png);
      return { ...found, x: found.x + (part?.x ?? 0), y: found.y + (part?.y ?? 0) };
    },
    /** Where the one blue point is drawn, away from the list and the buttons. */
    async dot() {
      const canvas = (await plot.canvas.boundingBox())!;
      const list = surface.getByRole("separator", { name: "Height of the list" });
      const bottom = (await list.count()) ? (await list.boundingBox())!.y - 4 : canvas.y + canvas.height;
      return plot.blueAt({ x: canvas.x + 60, y: canvas.y, width: canvas.width - 120, height: bottom - canvas.y });
    },
    shows: (color: string, on = true) => expect.poll(async () => (await plot.colors()).includes(color)).toBe(on),
    /** Puts something on the list from the "+" at its top. */
    async add(what: "Formula" | "Table" | "Note" | "Folder") {
      await plot.button("Add").click();
      await page.getByRole("menuitem", { name: what }).click();
    },
    /** Moves a row by what is at its left, a little to the side at the end. */
    async carry(from: number, over: number, side = 0) {
      const [a, b] = await Promise.all([plot.row(from).boundingBox(), plot.row(over).boundingBox()]);
      await page.mouse.move(a!.x + 30, a!.y + 40);
      await page.mouse.down();
      await page.mouse.move(a!.x + 30 + side, b!.y + (over > from ? b!.height - 4 : 4) + (over > from ? 0 : 40 - 4), { steps: 8 });
      await page.mouse.up();
    },
    /** Where the axes end, as "Axes in detail…" says it. */
    async ends() {
      await plot.menu("Axes in detail…");
      const axes = page.getByRole("dialog", { name: "Axes" });
      const all = await Promise.all(["x from", "x to", "y from", "y to"].map((name) => axes.getByRole("textbox", { name }).inputValue()));
      await page.keyboard.press("Escape");
      await expect(axes).toBeHidden();
      const [left, right, low, high] = all.map((v) => Number(v.replace("−", "-")));
      return { x: [left, right], y: [low, high] };
    },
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
