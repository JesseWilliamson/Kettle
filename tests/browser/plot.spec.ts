import type { Page } from "@playwright/test";
import { expect, noOverflow, test } from "../support/app";
import { drawing } from "../support/draw";
import { DARK, plotting } from "../support/plot";

// The app being replaced has no plot.
test.skip(process.env.TEST_APP === "old");
test.describe.configure({ timeout: 90_000 });

const primes = { at: "/c/c_PrimeSeed001", theme: "dark" } as const;
const start = async (open: any, options = {}) => {
  const { page, ui, db } = await open({ ...primes, ...options });
  const plot = plotting(page);
  await plot.open();
  return { page: page as Page, ui, db, plot };
};

test("type formulas, see them drawn, hide one, undo, and find them again after a reload", async ({ open }) => {
  const { page, plot } = await start(open);
  await expect(plot.opener.first()).toHaveAttribute("aria-expanded", "true");
  // Opened to plot something, so the caret is there.
  await plot.type("y=x^2/4", "x^2+y^2=25");
  expect(await plot.rows()).toEqual(["y=\\frac{x^2}{4}", "x^2+y^2=25"]);
  await plot.shows(DARK.accent);
  await plot.shows(DARK.red);
  await plot.row(1).getByRole("button", { name: "Hide" }).click();
  await plot.shows(DARK.red, false);
  await plot.button("Undo").click();
  await plot.shows(DARK.red);
  await plot.row(0).hover();
  await plot.row(0).getByRole("button", { name: "Delete" }).click();
  await plot.shows(DARK.accent, false);
  expect(await plot.rows()).toEqual(["x^2+y^2=25"]);
  await page.keyboard.press("Control+z");
  expect(await plot.rows()).toHaveLength(2);
  // Its picture has been made once it is stored.
  await plot.wait(2500);
  await page.reload();
  await plot.ready();
  expect(await plot.rows()).toEqual(["y=\\frac{x^2}{4}", "x^2+y^2=25"]);
  await plot.shows(DARK.accent);
});

test("a letter without a value becomes a slider, which moves the curve and plays", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=ax+b");
  await plot.row(0).getByRole("button", { name: "All" }).click();
  expect(await plot.rows()).toEqual(["y=ax+b", "a=1", "b=1"]);
  await plot.shows(DARK.accent);
  const a = plot.surface.getByRole("slider", { name: "a" });
  await a.focus();
  await page.keyboard.press("ArrowRight");
  expect((await plot.rows())[1]).toBe("a=1.1");
  await plot.row(1).getByRole("button", { name: "To 10" }).click();
  const ends = page.getByRole("dialog", { name: "Slider for a" });
  await ends.getByRole("textbox", { name: "To" }).fill("2");
  await ends.getByRole("textbox", { name: "From" }).fill("0");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(plot.row(1).getByRole("button", { name: "To 2" })).toBeVisible();
  await plot.row(1).getByRole("button", { name: "Play" }).click();
  await expect.poll(async () => (await plot.rows())[1]).not.toBe("a=1.1");
  await plot.row(1).getByRole("button", { name: "Pause" }).click();
  const stopped = (await plot.rows())[1];
  await plot.wait(200);
  expect((await plot.rows())[1]).toBe(stopped);
});

test("a point that is taken stops the slider that moves it, and stays with the hand", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(a,2)", "a=1");
  await plot.shows(DARK.accent);
  await plot.row(1).getByRole("button", { name: "Play" }).click();
  await expect.poll(async () => (await plot.rows())[1]).not.toBe("a=1");
  // It comes to a finger's width of the pointer sooner or later.
  await expect(async () => {
    await plot.move(Number((await plot.rows())[1]!.slice(2)) + 0.1, 2);
    await page.mouse.down();
    await expect(plot.row(1).getByRole("button", { name: "Play" })).toBeVisible({ timeout: 200 }).finally(() => page.mouse.up());
  }).toPass();
  const stopped = (await plot.rows())[1];
  await plot.wait(300);
  expect((await plot.rows())[1]).toBe(stopped);
});

test("a slider goes out to a value beyond its ends, which a touch doesn't lose", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("a=25");
  const slider = plot.surface.getByRole("slider", { name: "a" });
  await expect(plot.row(0).getByRole("button", { name: "To 25" })).toBeVisible();
  const { x, y, width, height } = (await slider.boundingBox())!;
  await page.mouse.move(x + width - 8, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width - 4, y + height / 2);
  expect(await plot.rows()).toEqual(["a=25"]);
  await page.mouse.move(x + width - 28, y + height / 2);
  await page.mouse.up();
  const value = Number((await plot.rows())[0]!.slice(2));
  expect(value).toBeGreaterThan(15);
  expect(value).toBeLessThan(25);
  await expect(plot.row(0).getByRole("button", { name: "To 25" })).toBeVisible();
});

test("drag points, trace a curve and read off where curves meet", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(2,3)", "(a,-2)", "a=1", "y=x^2-4");
  await plot.shows(DARK.red);
  await plot.drag([2, 3], [-3, 5]);
  await plot.drag([1, -2], [4, -3]);
  // The 2 was typed and stays.
  expect((await plot.rows()).slice(0, 3)).toEqual(["\\left(-3,5\\right)", "\\left(a,-2\\right)", "a=4"]);
  // One drag is one step.
  await page.keyboard.press("Control+z");
  expect((await plot.rows()).slice(0, 3)).toEqual(["\\left(-3,5\\right)", "\\left(a,-2\\right)", "a=1"]);
  await plot.move(3, 5);
  await page.mouse.down();
  await expect(plot.readout).toHaveText("(3, 5)");
  await page.mouse.up();
  await expect(async () => {
    await plot.move(5, -5);
    await plot.move(2, 0);
    await expect(plot.readout).toHaveText("(2, 0)", { timeout: 300 });
  }).toPass();
});

test("places worth knowing are told exactly, and stay open until another click", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=sin(x)", "(a,-2)", "a=-5");
  await plot.shows(DARK.accent);
  await plot.click(1, Math.sin(1));
  await plot.finds(Math.PI, 0, "(π, 0)");
  await expect(plot.labels).toHaveText(["(π, 0)"]);
  const near = await plot.at(Math.PI, 0);
  await page.mouse.move(near.x + 40, near.y + 40);
  await expect(plot.labels).toHaveCount(0);
  await page.mouse.move(near.x, near.y + 11.5);
  await expect(plot.labels).toHaveText(["(π, 0)"]);
  await page.mouse.click(near.x, near.y);
  await plot.click(Math.PI / 2, 1);
  await plot.move(-8, 6);
  await expect(plot.labels).toHaveText(["(π/2, 1)", "(π, 0)"]);
  // Looking closer leaves them open.
  await page.mouse.wheel(0, 100);
  await plot.wait(100);
  await expect(plot.labels).toHaveText(["(π/2, 1)", "(π, 0)"]);
  await plot.button("Back to the start view").click();
  await plot.wait(400);
  // A second click closes one, also while the pointer rests there. What else is open isn't said again.
  await plot.click(Math.PI / 2, 1);
  await plot.wait(100);
  await expect(plot.labels).toHaveText(["(π, 0)"]);
  await expect(plot.readout).toBeHidden();
  await plot.move(-8, 6);
  await plot.move(Math.PI / 2, 1);
  await expect(plot.labels).toHaveText(["(π/2, 1)", "(π, 0)"]);
  // They stay when something else is taken, until what is typed changes. That of a point goes where the point goes.
  await plot.click(-5, -2);
  await plot.move(-8, 6);
  await expect(plot.labels).toHaveText(["(−5, −2)", "(π, 0)"]);
  await plot.row(2).getByRole("slider").press("End");
  await expect(plot.labels).toHaveText(["(10, −2)"]);
  await plot.click(-8, 6);
  await expect(plot.labels).toHaveCount(0);
});

test("what is open on one curve stays while another is read off", async ({ open }) => {
  const { plot } = await start(open);
  await plot.type("y=x^2-4", "y=-x");
  await plot.shows(DARK.accent);
  // What is worth knowing on a curve is worked out once it is in hand.
  await plot.click(2.5, 2.25);
  await plot.finds(2, 0, "(2, 0)");
  await plot.click(2, 0);
  await plot.click(-6, 6);
  await plot.finds(0, 0, "(0, 0)");
  await plot.click(0, 0);
  await plot.move(-8, -6);
  await expect(plot.labels).toHaveText(["(0, 0)", "(2, 0)"]);
  // A click closes one, though its curve isn't in hand any more.
  await plot.click(2, 0);
  await plot.move(-8, -6);
  await expect(plot.labels).toHaveText(["(0, 0)"]);
  await plot.click(2, 0);
  await plot.click(-8, -6);
  await expect(plot.labels).toHaveCount(0);
});

test("a curve that was clicked goes with Delete, and Undo brings it back", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x^2-4", "y=-x");
  await plot.shows(DARK.accent);
  // Nothing is in hand after a click on the paper.
  await plot.click(-8, -6);
  await page.keyboard.press("Delete");
  expect(await plot.rows()).toHaveLength(2);
  // A row that is in hand from the list wasn't clicked here.
  await plot.row(1).locator("math-field").click();
  // The field takes the focus over a few frames after the click, and would take it back from the paper.
  await expect(plot.row(1).locator("math-field")).toBeFocused();
  await page.evaluate(() => new Promise((done) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(done)), 100)));
  await page.locator("canvas[aria-label=Plot]").focus();
  await expect(page.locator("canvas[aria-label=Plot]")).toBeFocused();
  await page.keyboard.press("Backspace");
  expect(await plot.rows()).toEqual(["y=x^2-4", "y=-x"]);
  for (const key of ["Delete", "Backspace"]) {
    await plot.click(2.5, 2.25);
    await page.keyboard.press(key);
    await expect.poll(plot.rows).toEqual(["y=-x"]);
    await page.keyboard.press("Control+z");
    await expect.poll(plot.rows).toEqual(["y=x^2-4", "y=-x"]);
    await plot.shows(DARK.accent);
  }
});

test("a point that runs on a curve says where it is, not where the pointer is", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(a,a^2)", "a=1");
  await plot.shows(DARK.accent);
  await plot.move(1, 1);
  await page.mouse.down();
  await plot.move(2, 1.5, 4);
  await expect(plot.readout).toHaveText("(2, 4)");
  expect((await plot.rows())[1]).toBe("a=2");
  // There is one dot, up there, and none by the pointer.
  const [there, here] = [await plot.at(2, 4), await plot.at(2, 1.5)];
  const blue = async ({ x, y }: { x: number; y: number }) => (await plot.blueAt({ x: x - 6, y: y - 6, width: 12, height: 12 })).share;
  expect(await blue(there)).toBeGreaterThan(0.3);
  expect(await blue(here)).toBeLessThan(0.02);
  await page.mouse.up();
  await expect(plot.readout).toHaveText("(2, 4)");
});

test("a trace stays near the pointer where a curve is steep, and in sight", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x^2-4");
  await plot.shows(DARK.accent);
  await plot.move(3, 5);
  await page.mouse.down();
  await expect(plot.readout).toHaveText("(3, 5)");
  // The curve at x = 4 is far above: the dot goes to the side of the pointer instead.
  await plot.move(4, 5);
  await expect(plot.readout).toHaveText(/^\(3\.0[4-8]\d*, 5\.\d+\)$/);
  await plot.move(4, 400);
  await expect(plot.readout).toBeInViewport({ ratio: 1 });
  // It ends with the press, and the arrow keys go on from there, also in another view.
  await plot.move(3, 5);
  await expect(plot.readout).toHaveText("(3, 5)");
  await page.mouse.up();
  await expect(plot.labels).toHaveCount(0);
  await page.mouse.wheel(0, 100);
  await plot.canvas.focus();
  await page.keyboard.press("ArrowLeft");
  // One step to the left of x = 3, as long as a pixel of this window is.
  await expect(plot.readout).toHaveText(/^\(2\.[89]\d*, [34]\.\d+\)$/);
  await page.keyboard.press("Escape");
  await expect(plot.labels).toHaveCount(0);
});

test("a point that can be moved fills under the pointer, and the cursor says which ways it goes", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(2,3)", "(a,-2)", "a=-3");
  await plot.shows(DARK.accent);
  /** How much of the disc about it is as blue as the point itself. */
  const full = async (x: number, y: number) => {
    const at = await plot.at(x, y);
    return (await plot.blueAt({ x: at.x - 8, y: at.y - 8, width: 16, height: 16 })).share;
  };
  const cursor = () => plot.canvas.evaluate((el) => (el as HTMLElement).style.cursor);
  await plot.move(-8, 6);
  const rest = await full(2, 3);
  await plot.move(2, 3);
  await expect.poll(() => full(2, 3)).toBeGreaterThan(0.9);
  expect(rest).toBeLessThan(0.5);
  expect(await cursor()).toBe("move");
  await plot.move(-3, -2);
  await expect.poll(cursor).toBe("ew-resize");
  await expect.poll(() => full(2, 3)).toBeCloseTo(rest, 1);
  // Held as long as it is dragged, and until the pointer goes.
  await plot.move(2, 3);
  await page.mouse.down();
  await plot.move(4, 5, 4);
  await page.mouse.up();
  await expect.poll(() => full(4, 5)).toBeGreaterThan(0.9);
  await plot.move(-8, 6);
  await expect.poll(() => full(4, 5)).toBeCloseTo(rest, 1);
  await expect(plot.labels).toHaveCount(0);
});

test("labels that are near each other don't cover each other", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x(x-1)(x-2)");
  await plot.shows(DARK.accent);
  await plot.click(2.5, 1.875);
  await plot.finds(0, 0, "(0, 0)");
  for (const x of [0, 1, 2]) await plot.click(x, 0);
  await plot.move(-5, 5);
  await expect(plot.labels).toHaveText(["(2, 0)", "(0, 0)", "(1, 0)"]);
  const boxes = await plot.labels.evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  const covers = (a: DOMRect, b: DOMRect) => a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
  expect(boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => covers(a, b)))).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(plot.labels).toHaveCount(0);
});

test("what is read off isn't under the buttons", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(a,b)", "a=1", "b=2");
  await plot.shows(DARK.accent);
  const zoom = (await plot.surface.getByRole("group", { name: "Zoom" }).boundingBox())!;
  const menu = (await plot.button("Plot in 3D").boundingBox())!;
  await plot.move(1, 2);
  await page.mouse.down();
  // Beside them, under them, and up to the group above.
  for (const [dx, dy] of [[-4, 0.5], [0.5, 0.2], [0.5, 0.8], [0.5, -0.1]]) {
    await page.mouse.move(zoom.x + (dx < 0 ? dx : dx * zoom.width), zoom.y + dy * zoom.height, { steps: 4 });
    await expect
      .poll(async () => {
        const { x, y, width, height } = (await plot.readout.boundingBox())!;
        return [zoom, menu].some((b) => x < b.x + b.width && b.x < x + width && y < b.y + b.height && b.y < y + height);
      })
      .toBe(false);
  }
  await page.mouse.up();
});

test("what is read off keeps off the curve, whose row comes into sight", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x", "y=2-x", "a=1", "b=1", "c=1", "d=1", "k=1", "m=1", "n=1");
  await plot.shows(DARK.red);
  await expect(plot.row(0)).not.toBeInViewport();
  /** Whether it is below the place that is pressed. */
  const below = async (x: number, y: number) => {
    await plot.move(x, y);
    await page.mouse.down();
    await expect(plot.readout).toHaveText(`(${x}, ${y})`.replace("-", "−"));
    const [label, at] = [(await plot.readout.boundingBox())!, await plot.at(x, y)];
    await page.mouse.up();
    return label.y > at.y;
  };
  expect(await below(4, 4), "where it rises").toBe(true);
  await expect(plot.row(0)).toBeInViewport({ ratio: 1 });
  expect(await below(-2, 4), "where it falls").toBe(false);
  await expect(plot.row(1)).toBeInViewport({ ratio: 1 });
});

test("from near, two places that differ read differently", async ({ open }) => {
  const { page, plot } = await start(open);
  // It goes from corner to corner once x runs over a hundredth.
  await plot.type("y=2000(x-1234.505)");
  await plot.menu("Axes in detail…");
  const axes = page.getByRole("dialog", { name: "Axes" });
  await axes.getByRole("textbox", { name: "x to" }).fill("1234.51");
  await axes.getByRole("textbox", { name: "x from" }).fill("1234.5");
  // As it is, but said: y would go along with x.
  for (const end of ["y from", "y to"]) {
    const box = axes.getByRole("textbox", { name: end });
    const value = await box.inputValue();
    await box.fill("");
    await box.fill(value);
  }
  await axes.getByRole("button", { name: "Done" }).click();
  await plot.shows(DARK.accent);
  const read: string[] = [];
  for (const along of [2, 2.2]) {
    await plot.move(along, along);
    await page.mouse.down();
    // The one before is still written there for a moment.
    if (read.length) await expect(plot.readout).not.toHaveText(read[0]);
    await expect(plot.readout).toHaveText(/^\(1234\.506\d*, 2(\.\d+)?\)$/);
    read.push((await plot.readout.textContent())!);
    await page.mouse.up();
  }
  expect(read[1]).not.toBe(read[0]);
});

test("points in a table, pasted ones too, and the line that fits them best", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.add("Table");
  await page.keyboard.type("1\n2\n3\n");
  await plot.surface.getByRole("textbox", { name: "y₁, row 1" }).click();
  await page.keyboard.type("3\n5\n7\n");
  expect(await plot.rows()).toEqual(["1|3|2|5|3|7||"]);
  await plot.button("Best fit").click();
  await page.getByRole("menuitem", { name: "Line" }).click();
  await expect(plot.row(1)).toContainText("m = 2");
  await expect(plot.row(1)).toContainText("b = 1");
  await expect(plot.row(1)).toContainText("r² = 1");
  await plot.surface.getByRole("textbox", { name: "x₁, row 4" }).click();
  await page.evaluate(() => navigator.clipboard.writeText("4\t9\n5\t11\n"));
  await page.keyboard.press("Control+v");
  expect((await plot.rows())[0]).toBe("1|3|2|5|3|7|4|9|5|11||");
});

test("a fit of growth: what it leaves over, and by the logarithms", async ({ open }) => {
  const { page, plot } = await start(open);
  await page.evaluate(() => navigator.clipboard.writeText("0\t1\n1\t2.2\n2\t3.9\n3\t9\n4\t15"));
  await page.keyboard.press("Control+v");
  await plot.button("Best fit").click();
  await page.getByRole("menuitem", { name: "Growth or decay" }).click();
  const fit = plot.row(1);
  await expect(fit).toContainText("r² = 0.992");
  await plot.button("Go by the logarithms").click();
  await expect(fit).not.toContainText("r² = 0.992");
  await plot.button("Show how far off each point is").click();
  await expect.poll(async () => (await plot.rows())[2]).toContain("y_{1}-");
});

test("the list with the keyboard: rows, notes and what is left empty", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("a=1", "\"Start here", "y=x");
  expect(await plot.rows()).toEqual(["a=1", "Start here", "y=x"]);
  await page.keyboard.press("ArrowUp");
  await expect(plot.surface.getByRole("textbox", { name: "Note" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("End");
  await page.keyboard.type("0");
  expect((await plot.rows())[0]).toBe("a=10");
  await page.keyboard.press("Alt+ArrowDown");
  expect(await plot.rows()).toEqual(["Start here", "a=10", "y=x"]);
  await page.keyboard.press("Enter");
  expect(await plot.rows()).toHaveLength(4);
  await page.keyboard.press("Backspace");
  expect(await plot.rows()).toEqual(["Start here", "a=10", "y=x"]);
  await page.keyboard.press("Control+/");
  await expect(page.getByRole("dialog", { name: "Shortcuts for plotting" })).toBeVisible();
});

test("the list beside the plot: its width, folded away, rows carried around, and folders", async ({ open }) => {
  const { page, plot } = await start(open, { width: 1800 });
  const list = plot.surface.getByRole("region", { name: "List" });
  await plot.type("y=x", "y=2", "y=3");
  const wide = (await list.boundingBox())!;
  const canvas = async () => (await plot.canvas.boundingBox())!;
  expect((await canvas()).x).toBeCloseTo(wide.x + wide.width, 0);
  const edge = plot.surface.getByRole("separator", { name: "Width of the list" });
  await edge.hover();
  await page.mouse.down();
  await page.mouse.move(wide.x + wide.width + 60, 400, { steps: 4 });
  await page.mouse.up();
  expect((await list.boundingBox())!.width).toBeCloseTo(wide.width + 60, -1);
  await plot.carry(0, 2);
  expect(await plot.rows()).toEqual(["y=2", "y=3", "y=x"]);
  // One around a formula, by its edge and by the keys.
  await plot.row(0).locator("math-field").click();
  await plot.add("Folder");
  await page.keyboard.type("Lines");
  await page.keyboard.press("Enter");
  await page.keyboard.type("y=4");
  await expect(plot.row(1).getByRole("textbox", { name: "Name of the folder" })).toHaveValue("Lines");
  expect(await plot.rows()).toEqual(["y=2", undefined, "y=4", "y=3", "y=x"]);
  await plot.carry(0, 2, 40);
  await page.keyboard.press("Escape");
  await plot.button("Close the folder").click();
  expect(await plot.rows()).toEqual([undefined, "y=3", "y=x"]);
  await expect(plot.row(0)).toContainText("2");
  await plot.shows(DARK.red);
  await plot.button("Hide all in it").click();
  await plot.shows(DARK.red, false);
  await plot.button("Undo").click();
  await plot.shows(DARK.red);
  await plot.button("Hide the list").click();
  await expect(list).toBeHidden();
  expect((await canvas()).x).toBeCloseTo(wide.x, 0);
  await plot.wait(2500);
  await page.reload();
  await plot.ready();
  await expect(list).toBeHidden();
  await plot.button("Show the list").click();
  expect((await list.boundingBox())!.width).toBeCloseTo(wide.width + 60, -1);
  await plot.button("Open the folder").click();
  expect((await plot.rows()).sort()).toEqual(["y=2", "y=3", "y=4", "y=x", undefined]);
});

test("in a narrow panel the list is below the plot, as high as it is dragged", async ({ open }) => {
  const { page, plot } = await start(open);
  const list = plot.surface.getByRole("region", { name: "List" });
  const [above, below] = [(await plot.canvas.boundingBox())!, (await list.boundingBox())!];
  expect(above.y + above.height).toBeCloseTo(below.y, 0);
  expect(above.width).toBeCloseTo(below.width, 0);
  await plot.surface.getByRole("separator", { name: "Height of the list" }).focus();
  await page.keyboard.press("ArrowUp");
  expect((await list.boundingBox())!.height).toBeCloseTo(below.height + 24, 0);
  await page.keyboard.press("Home");
  expect((await list.boundingBox())!.height).toBeCloseTo(below.height, 0);
});

test("formulas are typed as they would be written", async ({ open }) => {
  const { plot } = await start(open);
  await plot.type("(cos t, 2 sin t)", "int_0^3 x^2 dx", "sum_1^10 n^2", "y=x^2 + 1/2 x", "x^2/9 + y^2/4=1", "f(x) = sqrt x + 1", "z=x^2/4 - y^2/4", "y=sinx {-1 < x < 2}", "a_1 = 3");
  expect(await plot.rows()).toEqual([
    "\\left(\\cos t,2\\sin t\\right)",
    "\\int_0^3x^2dx",
    "\\sum_{n=1}^{10}n^2",
    "y=x^2+\\frac12x",
    "\\frac{x^2}{9}+\\frac{y^2}{4}=1",
    "f\\left(x\\right)=\\sqrt{x}+1",
    "z=\\frac{x^2}{4}-\\frac{y^2}{4}",
    "y=\\sin x\\left\\lbrace-1<x<2\\right\\rbrace",
    "a_1=3",
  ]);
  await expect(plot.row(1)).toContainText("= 9");
  await expect(plot.row(2)).toContainText("= 385");
});

test("says what is wrong in words, and nothing typed stops the page", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=2+");
  await expect(plot.message(0)).toBeVisible();
  await plot.type("x");
  await expect(plot.message(0)).toHaveCount(0);
  await plot.shows(DARK.accent);
  for (const nasty of ["f(x)=f(x-1)+f(x-2)", "y=sum_1^1000000000 n^x", "a=b", "b=a", "y=x^x^x^x^x", "((((((", "1/0", "y=sin(1/x)tan(1/x)", "sin(xy)=cos(x^2y)"]) {
    await page.keyboard.press("Enter");
    await page.keyboard.type(nasty);
  }
  const waited = await page.evaluate(async () => {
    const from = performance.now();
    await new Promise((r) => setTimeout(r, 0));
    return performance.now() - from;
  });
  expect(waited).toBeLessThan(1000);
  // What is right is still drawn, and more can be typed.
  await plot.shows(DARK.accent);
  await page.keyboard.press("Enter");
  await page.keyboard.type("c=3");
  await expect(plot.surface.getByRole("slider", { name: "c" })).toBeVisible({ timeout: 20_000 });
});

test("a formula with z offers 3D, which is loaded then, turns, and goes both ways", async ({ open }) => {
  const { page, plot } = await start(open);
  const scripts: string[] = [];
  page.on("request", (r) => r.resourceType() === "script" && scripts.push(r.url()));
  await plot.type("z=x^2/4-y^2/4");
  await expect(plot.row(0).getByRole("button", { name: "Show it in 3D" })).toBeVisible();
  const before = scripts.length;
  await plot.row(0).getByRole("button", { name: "Show it in 3D" }).click();
  await expect(plot.canvas).toHaveAccessibleName("Plot in 3D");
  await expect(plot.button("Plot in 3D")).toHaveAttribute("aria-pressed", "true");
  await expect.poll(plot.blue, { timeout: 20_000 }).toBeGreaterThan(0.05);
  expect(scripts.length, "its scripts come when it is first shown").toBeGreaterThan(before);
  // By hand and with the keys.
  await expect(plot.button("Back to the start view")).toBeDisabled();
  await plot.canvas.focus();
  await page.keyboard.press("ArrowRight");
  await expect(plot.button("Back to the start view")).toBeEnabled();
  await plot.button("Back to the start view").click();
  await expect(plot.button("Back to the start view")).toBeDisabled();
  // The browser may take its memory back.
  await plot.surface.locator("canvas:not([data-graph])").evaluate((el) => {
    (el as HTMLCanvasElement).getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
  });
  await expect.poll(plot.blue, { timeout: 20_000 }).toBeGreaterThan(0.05);
  await page.keyboard.press("Alt+3");
  await expect(plot.canvas).toHaveAccessibleName("Plot");
  await plot.button("Undo").click();
  await expect(plot.canvas).toHaveAccessibleName("Plot in 3D");
});

test("in 3D it turns about 0, 0, 0, whatever the axes hold, and goes on turning for a moment", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(0,0,0)");
  await plot.button("Plot in 3D").click();
  await expect(plot.surface.getByText("Drag to turn it", { exact: false })).toBeAttached({ timeout: 20_000 });
  const same = async (as: { x: number; y: number }, say: string) => {
    const { x, y } = await plot.dot();
    expect(Math.hypot(x - as.x, y - as.y), say).toBeLessThan(1.5);
  };
  const box = () => plot.canvas.evaluate((el) => (el as HTMLElement).getBoundingClientRect().toJSON()) as Promise<{ x: number; y: number; width: number }>;
  const swipe = async (dx: number, dy: number) => {
    const { x, y, width } = await box();
    const [X, Y] = [x + width / 2, y + 150];
    await page.mouse.move(X, Y);
    await page.mouse.down();
    await page.mouse.move(X + dx, Y + dy, { steps: 6 });
    await page.mouse.up();
  };
  const turns = async (say: string) => {
    await expect.poll(async () => (await plot.dot()).share).toBeGreaterThan(0);
    const at = await plot.dot();
    await swipe(70, 40);
    await same(at, say + ", while it goes on");
    await page.waitForTimeout(700);
    await same(at, say + ", afterwards");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("ArrowLeft");
    await page.waitForTimeout(500);
    await same(at, say + ", with the keys");
  };
  await plot.canvas.focus();
  await turns("at the start");
  await plot.button("Zoom in").click();
  await page.waitForTimeout(600);
  await plot.canvas.focus();
  await turns("nearer");
  await plot.menu("Axes in detail…");
  for (const [name, value] of [["x from", "-1"], ["x to", "9"], ["z from", "-2"], ["z to", "12"]]) await page.getByRole("textbox", { name }).fill(value);
  await page.getByRole("button", { name: "Done" }).click();
  await plot.canvas.focus();
  await turns("with 0 beside the middle");
  await plot.button("Hide the list").click();
  await page.waitForTimeout(400);
  await plot.canvas.focus();
  await turns("without the list");
});

test("a notch of the wheel is a sixteenth, at once, and what it zooms at stays in its place", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(0,0)");
  await plot.shows(DARK.accent);
  const box = (await plot.canvas.boundingBox())!;
  /** Turns the wheel so many pixels beside the point, which is there after two frames and doesn't go on. */
  const turn = async (side: number, up: number, notches: number, step: number) => {
    const from = await plot.dot();
    await page.mouse.move(from.x + side, from.y - up);
    for (let i = 0; i < notches; i++) {
      await page.mouse.wheel(0, step);
      await page.waitForTimeout(30);
    }
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    const at = await plot.dot();
    await page.mouse.move(box.x + box.width / 2, box.y + 4);
    await page.waitForTimeout(150);
    const rest = await plot.dot();
    expect(Math.hypot(rest.x - at.x, rest.y - at.y), "nothing goes on").toBeLessThan(0.5);
    return [at.x - from.x, from.y - at.y];
  };
  const about = (all: number[]) => all.map((v) => expect.closeTo(v, 0));
  // The point goes away from the pointer: 60 pixels by a sixteenth. A Mac's slowest notch is as much as any.
  for (const step of [-120, -4.000244140625]) expect(await turn(60, 60, 1, step)).toEqual(about([-60 / 16, -60 / 16]));
  expect(await turn(60, 0, 1, 100)).toEqual(about([60 / 17, 0]));
  // Near 0, 0 that stays, but only on the way in.
  expect(await turn(30, 30, 5, -120)).toEqual(about([0, 0]));
  const out = await turn(48, 0, 2, 120);
  expect(out[0]).toBeGreaterThan(4);
});

test("the wheel zooms a tenth a notch in 3D, about 0, 0, 0, which stays where it is", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(0,0,0)");
  const axes = page.getByRole("dialog", { name: "Axes" });
  const end = async (name: string) => {
    await plot.menu("Axes in detail…");
    const value = Number((await axes.getByRole("textbox", { name }).inputValue()).replace("−", "-"));
    await page.keyboard.press("Escape");
    await expect(axes).toBeHidden();
    return value;
  };
  const notches = async (n: number, way: number) => {
    const { x, y, width } = (await plot.canvas.boundingBox())!;
    await page.mouse.move(x + width / 4, y + 120);
    for (let i = 0; i < n; i++) await page.mouse.wheel(0, 120 * way);
  };
  const wide = async () => (await end("x to")) - (await end("x from"));
  const before = await wide();
  await notches(1, 1);
  expect((await wide()) / before).toBeCloseTo(17 / 16, 4);
  await plot.button("Plot in 3D").click();
  await expect(plot.surface.getByText("Drag to turn it", { exact: false })).toBeAttached({ timeout: 20_000 });
  await plot.menu("Axes in detail…");
  for (const axis of ["x", "y", "z"]) {
    await axes.getByRole("textbox", { name: `${axis} from` }).fill("-9");
    await axes.getByRole("textbox", { name: `${axis} to` }).fill("29");
  }
  await axes.getByRole("button", { name: "Done" }).click();
  await expect.poll(async () => (await plot.dot()).share).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  const at = await plot.dot();
  const stays = async (say: string) => {
    const { x, y } = await plot.dot();
    expect(Math.hypot(x - at.x, y - at.y), say).toBeLessThan(1.5);
  };
  await notches(1, 1);
  await page.waitForTimeout(700);
  await stays("one notch out");
  expect(await end("x to")).toBeCloseTo(31.9, 2);
  expect(await end("z from")).toBeCloseTo(-9.9, 2);
  // Many at once don't fly off.
  await notches(40, -1);
  await stays("while it goes in");
  await page.waitForTimeout(900);
  await stays("further in");
  expect(await end("x to")).toBeGreaterThan(0.3);
  await notches(40, 1);
  await page.waitForTimeout(900);
  await stays("and out again");
});

test("Shift and a drag stretches the axis that is taken, or both", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=sin(x)");
  await plot.shows(DARK.accent);
  await plot.click(1, Math.sin(1));
  const cursor = () => plot.canvas.evaluate((el) => (el as HTMLElement).style.cursor);
  const { y } = await plot.ends();
  // The cursor says what it will be, before anything is pressed, and nothing is read off meanwhile.
  await plot.move(Math.PI, 0);
  await expect(plot.readout).toHaveText("(π, 0)");
  await page.keyboard.down("Shift");
  await expect.poll(cursor).toBe("ew-resize");
  await expect(plot.labels).toHaveCount(0);
  await plot.move(0, 3);
  expect(await cursor()).toBe("ns-resize");
  await plot.move(4, 4);
  expect(await cursor()).toBe("nesw-resize");
  // The number that was taken stays under the pointer: 5 comes to where 8 was.
  await plot.drag([5, 0], [8, 0]);
  expect(await plot.ends()).toEqual({ x: [-6.25, 6.25], y });
  await plot.button("Back to the start view").click();
  await plot.wait(400);
  await plot.drag([3, 3], [6, 6]);
  const half = await plot.ends();
  expect(half.x).toEqual([-5, 5]);
  expect(half.y[1]).toBeCloseTo(y[1] / 2, 3);
  await plot.move(4, 4);
  expect(await cursor()).toBe("nesw-resize");
  await page.keyboard.up("Shift");
  await expect.poll(cursor).toBe("");
});

test("the plot goes with the mouse from the first pixel and stays where it is let go", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("(-2,0)");
  await expect.poll(async () => (await plot.dot()).share).toBeGreaterThan(0);
  const { x: at, y } = await plot.at(4, 4);
  const across = async () => (await plot.dot()).x;
  const before = await across();
  await page.mouse.move(at, y);
  await page.mouse.down();
  await page.mouse.move(at + 1, y);
  await expect.poll(across).toBeCloseTo(before + 1, 1);
  await page.mouse.move(at + 3, y);
  await expect.poll(across).toBeCloseTo(before + 3, 1);
  // So little is a click, which leaves it where it was.
  await page.mouse.up();
  await expect.poll(across).toBeCloseTo(before, 1);
  await expect(plot.button("Back to the start view")).toBeDisabled();
  await page.mouse.move(at, y);
  await page.mouse.down();
  await page.mouse.move(at + 60, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(across).toBeCloseTo(before + 60, 1);
  await page.waitForTimeout(300);
  expect(await across(), "nothing goes on").toBeCloseTo(before + 60, 1);
  await plot.button("Back to the start view").click();
  await page.waitForTimeout(400);
  // A button gets to its zoom in a few steps, and presses that follow each other all count.
  const zoomed = (times: number) => plot.at(-2 * 1.3 ** times, 0).then(({ x }) => x);
  await plot.button("Zoom in").click();
  await page.evaluate((frames) => new Promise<void>((done) => { const on = () => (frames-- ? requestAnimationFrame(on) : done()); on(); }), 12);
  expect(Math.abs((await across()) - (await zoomed(1)))).toBeLessThan(1);
  await plot.button("Zoom in").dblclick();
  await expect.poll(async () => Math.abs((await across()) - (await zoomed(3)))).toBeLessThan(1);
});

test("two fingers on an axis stretch only that one", async ({ open }) => {
  const { plot } = await start(open, { phone: true });
  await plot.keypad.getByRole("button", { name: "Hide the keys" }).tap();
  const before = await plot.ends();
  await plot.fingers([[[-4, 0], [-8, 0]], [[4, 0], [8, 0]]]);
  const after = await plot.ends();
  expect(after.y).toEqual(before.y);
  expect(after.x[0]).toBeCloseTo(-5, 1);
  expect(after.x[1]).toBeCloseTo(5, 1);
  await plot.button("Back to the start view").tap();
  await plot.wait(400);
  await plot.fingers([[[-4, 3], [-8, 3]], [[4, 3], [8, 3]]]);
  const both = await plot.ends();
  expect(both.x[1]).toBeCloseTo(5, 1);
  expect(both.y[1] - both.y[0]).toBeCloseTo((before.y[1] - before.y[0]) / 2, 1);
});

test("with a finger the plot goes on after a flick, until something else is done", async ({ open }) => {
  const { page, plot } = await start(open, { phone: true });
  await plot.keypad.getByRole("button", { name: "Hide the keys" }).tap();
  const { x: middle } = await plot.at(0, 0);
  /** Where 0 is on the screen: the axis is as dark as a line gets, from the top to the bottom. */
  const across = () =>
    plot.canvas.evaluate((el) => {
      const canvas = el as HTMLCanvasElement;
      const { data } = canvas.getContext("2d")!.getImageData(0, 20, canvas.width, 1);
      const light = Array.from({ length: canvas.width }, (_, i) => data[4 * i] + data[4 * i + 1] + data[4 * i + 2]);
      const paper = [...light].sort((a, b) => a - b)[Math.floor(light.length / 2)];
      const far = light.map((l) => Math.abs(l - paper));
      return canvas.getBoundingClientRect().x + (far.indexOf(Math.max(...far)) * canvas.clientWidth) / canvas.width;
    });
  await expect.poll(async () => Math.abs((await across()) - middle)).toBeLessThan(2);
  const swipe = () => plot.fingers([[[-6, 4], [-2, 4]]]);
  const { x: released } = await plot.at(4, 0);
  await swipe();
  await page.waitForTimeout(900);
  const rest = await across();
  expect(rest, "it goes on the same way").toBeGreaterThan(released + 5);
  await page.waitForTimeout(150);
  expect(await across(), "and comes to rest").toBe(rest);
  await plot.button("Back to the start view").tap();
  await page.waitForTimeout(400);
  await swipe();
  await page.keyboard.press("Shift");
  const there = await across();
  await page.waitForTimeout(250);
  expect(await across(), "a key ends it").toBe(there);
  await plot.button("Back to the start view").tap();
  await page.waitForTimeout(400);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await swipe();
  const last = await across();
  await page.waitForTimeout(250);
  expect(await across(), "whoever wants less motion has none").toBe(last);
});

test("what is plotted goes with the message as a picture and in words, and opens again from the chat", async ({ open }) => {
  const { page, plot, ui, db } = await start(open);
  await plot.type("y=2sinx", "z=x+y");
  const going = page.getByRole("group", { name: "Your plot" });
  await expect(going.locator("img")).toBeVisible({ timeout: 15_000 });
  await ui.message.fill("Where does it cross zero?");
  await ui.send.click();
  const sent = page.getByRole("button", { name: /^Open your plot/ });
  await expect(sent.locator("img")).toBeVisible();
  await expect(going).toHaveCount(0);
  await expect.poll(() => db.turns.length).toBe(1);
  const { drawing } = db.turns[0];
  expect(drawing).toMatchObject({ kind: "plot", accent: expect.any(String) });
  expect(drawing.text).toContain("$y=2\\sin x$");
  // A PNG says its size at its start.
  const png = Buffer.from(drawing.images[0].data, "base64");
  const [w, h] = [png.readUInt32BE(16), png.readUInt32BE(20)];
  expect(Math.max(w, h)).toBeLessThanOrEqual(1568);
  expect(w * h, "about 1,300 tokens").toBeLessThan(1_100_000);
  // It stays on the pad, and what was sent can be had back later.
  expect(await plot.rows()).toHaveLength(2);
  await plot.menu("Clear");
  await expect.poll(async () => (await plot.rows()).filter(Boolean)).toEqual([]);
  await sent.click();
  await page.getByRole("button", { name: "Open in the calculator" }).click();
  await expect.poll(plot.rows).toEqual(["y=2\\sin x", "z=x+y"]);
  await plot.shows(DARK.accent);
});

test("zoom, move, the axes in detail and the way back", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x");
  await expect(plot.button("Back to the start view")).toBeDisabled();
  await plot.button("Zoom in").click();
  await expect(plot.button("Back to the start view")).toBeEnabled();
  await plot.move(5, 5);
  await page.mouse.wheel(0, 300);
  await plot.menu("Axes in detail…");
  const axes = page.getByRole("dialog", { name: "Axes" });
  // The zoom that was gliding has ended: its numbers stay as they are while somebody types.
  const from = await axes.getByRole("textbox", { name: "y from" }).inputValue();
  await page.waitForTimeout(300);
  await expect(axes.getByRole("textbox", { name: "y from" })).toHaveValue(from);
  await axes.getByRole("textbox", { name: "x from" }).fill("0");
  await axes.getByRole("textbox", { name: "x to" }).fill("4");
  await axes.getByRole("textbox", { name: "y from" }).fill("100");
  await axes.getByRole("textbox", { name: "y to" }).fill("50");
  await expect(axes.getByRole("button", { name: "Done" })).toBeDisabled();
  await axes.getByRole("textbox", { name: "y from" }).fill("−50");
  await axes.getByRole("button", { name: "Done" }).click();
  await plot.menu("Axes in detail…");
  await expect(axes.getByRole("textbox", { name: "x to" })).toHaveValue("4");
  await expect(axes.getByRole("textbox", { name: "y from" })).toHaveValue("−50");
  await page.keyboard.press("Escape");
  await plot.button("Back to the start view").click();
  await expect(plot.button("Back to the start view")).toBeDisabled();
  await plot.menu("Angles in degrees");
  await plot.menu("Polar grid");
});

test("each drag of the paper and each turn of the wheel is a step to undo, and a click isn't", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x");
  await plot.shows(DARK.accent);
  const home = plot.button("Back to the start view");
  const near = async (x: number) => expect.poll(async () => (await plot.ends()).x[0]).toBeCloseTo(x, 1);
  const undo = () => plot.canvas.press("Control+z");
  await plot.drag([-6, 4], [-4, 4]);
  await near(-12);
  await plot.drag([-6, 4], [-3, 4]);
  await near(-15);
  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 100);
  await undo();
  await near(-15);
  await undo();
  await near(-12);
  // The button does the same.
  await plot.button("Undo").click();
  await expect(home).toBeDisabled();
  expect(await plot.rows()).toEqual(["y=x"]);
  // A press that shakes by a pixel or two leaves neither a trace nor a step.
  const { x, y } = await plot.at(-6, 4);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 2, y + 1);
  await page.mouse.up();
  await expect(home).toBeDisabled();
  await expect(plot.button("Redo")).toBeEnabled();
  await undo();
  expect(await plot.rows()).not.toEqual(["y=x"]);
  await plot.button("Redo").click();
  await plot.button("Redo").click();
  await near(-12);
  // Nor does undoing a formula move the view.
  await plot.row(0).locator("math-field").click();
  await page.keyboard.press("End");
  await page.keyboard.type("+1");
  await plot.button("Undo").click();
  expect(await plot.rows()).toEqual(["y=x"]);
  await near(-12);
});

test("axes in parts of π and in powers of ten, with the same numbers in view", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x^2");
  await plot.menu("Axes in detail…");
  const axes = page.getByRole("dialog", { name: "Axes" });
  const kind = (axis: string, name: string) => axes.getByRole("group", { name: `Numbers along ${axis}` }).getByRole("button", { name }).click();
  await kind("x", "In parts of π");
  const step = axes.getByRole("textbox", { name: "Step of x" });
  await step.fill("pi/2");
  await step.press("Tab");
  await expect(step).toHaveValue("π/2");
  await kind("x", "Powers of ten");
  await expect(step).toBeDisabled();
  await axes.getByRole("textbox", { name: "x from" }).fill("0");
  await expect(axes.getByRole("alert")).toContainText("above 0");
  await axes.getByRole("textbox", { name: "x from" }).fill("1");
  await axes.getByRole("textbox", { name: "x to" }).fill("1000");
  await axes.getByRole("button", { name: "Done" }).click();
  await plot.menu("Axes in detail…");
  await expect(axes.getByRole("textbox", { name: "x to" })).toHaveValue("1000");
  await kind("x", "Plain numbers");
  await expect(axes.getByRole("textbox", { name: "x to" })).toHaveValue("1000");
});

test("chance, charts, and how a row looks and moves", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("D=random(normaldist(0,2),50)", "histogram(D)", "normaldist(0,1).cdf(-1,1)", "(2,5)");
  await expect(plot.row(2).locator("output")).toContainText("0.68268");
  const numbers = () => plot.row(0).locator("output").textContent();
  const before = await numbers();
  await plot.button("Other random numbers").click();
  await expect.poll(numbers).not.toBe(before);
  await plot.row(3).hover();
  await plot.row(3).getByRole("button", { name: "More" }).click();
  await page.getByRole("button", { name: "Only sideways" }).click();
  await page.getByRole("slider", { name: "Opacity" }).fill("0.5");
  await page.getByRole("textbox", { name: "Label on the plot" }).fill("P = ({x}, {y})");
  await page.keyboard.press("Escape");
  await plot.drag([2, 5], [4, 8]);
  await expect.poll(async () => (await plot.rows())[3]).toBe("\\left(4,5\\right)");
});

test("actions: once, over and over, and by a click on what is drawn", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("a->a+1", "a=1", "(a,3)");
  expect((await plot.rows())[0]).toBe("a\\to a+1");
  const a = async () => Number((await plot.rows())[1].slice(2));
  await plot.row(0).getByRole("button", { name: "Do it", exact: true }).click();
  await expect.poll(a).toBe(2);
  await plot.row(0).getByRole("button", { name: "Repeat", exact: false }).or(plot.button("Do it again and again")).first().click();
  await plot.row(0).getByRole("textbox", { name: "Seconds between" }).fill("0.05");
  await page.keyboard.press("Enter");
  expect(await a()).toBe(2);
  await plot.row(0).getByRole("button", { name: "Play" }).click();
  await expect.poll(a).toBeGreaterThan(5);
  await plot.row(0).getByRole("button", { name: "Pause" }).click();
  await plot.button("Undo").click();
  await expect.poll(a).toBe(2);
  // The circle does something when it is clicked, inside it too, and nothing when the plot is moved from there.
  await plot.button("Add a formula").click();
  await plot.type("(x-5)^2+y^2<4");
  await plot.row(3).getByRole("button", { name: "More" }).click();
  await page.getByRole("textbox", { name: "What a click on it does" }).fill("a -> -5");
  await page.getByRole("textbox", { name: "Colour by a formula" }).fill("rgb(200, 0, 100)");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await plot.drag([5, 0], [5.5, 0]);
  expect(await a()).toBe(2);
  const to = await plot.at(6, 0);
  await page.mouse.click(to.x, to.y);
  await expect.poll(a).toBe(-5);
});

test("a picture from a file: put on the plot, moved, sent as it is, and there again", async ({ open }) => {
  const { page, plot, db } = await start(open);
  await plot.type("y=x");
  const png = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 1600, height: 800 });
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#c86414";
    context.fillRect(0, 0, 1600, 800);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await plot.button("Add").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Picture" }).click();
  await (await chooser).setFiles({ name: "Bridge.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  const x = plot.row(1).getByRole("textbox", { name: "Middle, across" });
  await expect(x).toHaveValue("0");
  await expect(plot.row(1).getByRole("textbox", { name: "Name of the picture" })).toHaveValue("Bridge");
  const orange = async () => (await plot.colors()).some((c) => /^#c[5-9a-b]6[0-9]1[0-9]$/.test(c));
  await expect.poll(orange).toBe(true);
  await plot.drag([1, -1], [4, 1]);
  await expect(x).toHaveValue(/^(2\.9|3|3\.0)/);
  await page.getByRole("textbox", { name: "Message" }).fill("What is this?");
  await page.keyboard.press("Enter");
  await expect.poll(() => db.turns.at(-1)?.drawing?.photo).toBe(true);
  expect(db.turns.at(-1).drawing.text).toContain("Picture “Bridge”: its middle at (");
  await page.reload();
  await plot.ready();
  await expect.poll(orange).toBe(true);
  // Something else than a picture is refused in words.
  await plot.button("Add").click();
  const again = page.waitForEvent("filechooser");
  await page.getByRole("menuitem", { name: "Picture" }).click();
  await (await again).setFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not a picture") });
  await expect(page.getByText("This file isn’t a picture that can be opened here.")).toBeVisible();
});

test("the whiteboard and the plot take turns, and each keeps what is on it", async ({ open }) => {
  const { page } = await open(primes);
  const scripts: string[] = [];
  page.on("request", (r) => r.resourceType() === "script" && scripts.push(r.url()));
  const [plot, draw] = [plotting(page), drawing(page)];
  await draw.ready();
  await draw.block();
  const before = scripts.length;
  await plot.open();
  expect(scripts.length, "it is loaded when it is first opened").toBeGreaterThan(before);
  await expect(draw.surface).toHaveCount(0);
  await expect(draw.opener.first()).toHaveAttribute("aria-expanded", "false");
  await plot.type("y=x");
  await draw.opener.first().click();
  await draw.canvas.waitFor();
  await expect(draw.hint).toHaveCount(0);
  await plot.open();
  expect(await plot.rows()).toEqual(["y=x"]);
  // At once, before its picture can have been made, and by leaving the page.
  await plot.type("^3");
  await draw.opener.first().click();
  await plot.open();
  expect(await plot.rows()).toEqual(["y=x^3"]);
  await plot.type("+1");
  await page.reload();
  await plot.ready();
  await expect.poll(plot.rows).toEqual(["y=x^3+1"]);
  // The same button hides it.
  await plot.opener.first().click();
  await expect(plot.surface).toHaveCount(0);
  const elsewhere = scripts.filter((u) => new URL(u).origin !== new URL(page.url()).origin && !u.startsWith("blob:"));
  expect(elsewhere).toEqual([]);
});

test("copy the plot as an image", async ({ open }) => {
  const { page, plot } = await start(open);
  await plot.type("y=x^2");
  await plot.shows(DARK.accent);
  await plot.menu("Copy as image");
  await expect(page.getByText("Copied as an image")).toBeVisible({ timeout: 15_000 });
  const size = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const image = await createImageBitmap(await item.getType("image/png"));
    return [image.width, image.height];
  });
  expect(Math.min(...size)).toBeGreaterThan(400);
});

test("a finger that scrolls the list from a slider leaves its value, and one along it moves it", async ({ open }) => {
  const { page, plot } = await start(open, { phone: true });
  await plot.type("a=1", "y=ax", "b=2", "c=3", "d=4", "k=5");
  const slider = plot.surface.getByRole("slider", { name: "a" });
  await slider.scrollIntoViewIfNeeded();
  const box = (await slider.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const swipe = async (dx: number, dy: number) => {
    const [x, y] = [box.x + box.width * 0.2, box.y + box.height / 2];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x + (dx * i) / 8, y: y + (dy * i) / 8 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await swipe(0, -60);
  await expect.poll(async () => (await slider.boundingBox())!.y).toBeLessThan(box.y - 20);
  expect((await plot.rows())[0]).toBe("a=1");
  await slider.scrollIntoViewIfNeeded();
  Object.assign(box, await slider.boundingBox());
  await swipe(box.width * 0.6, 0);
  await expect.poll(async () => Number((await plot.rows())[0]!.slice(2))).toBeGreaterThan(4);
});

test("on a phone: typed with its own keys, over the chat, and done", async ({ open }) => {
  const { page, plot } = await start(open, { phone: true });
  const key = (name: string) => plot.keypad.getByRole("button", { name, exact: true }).tap();
  await expect(plot.keypad).toBeVisible();
  for (const k of ["y", "=", "x", "Squared", "Minus", "4"]) await key(k);
  expect(await plot.rows()).toEqual(["y=x^2-4"]);
  await key("Next row");
  await plot.keypad.getByRole("tab", { name: "Functions" }).tap();
  for (const k of ["sin"]) await key(k);
  await plot.keypad.getByRole("tab", { name: "Numbers" }).tap();
  await key("x");
  await key("Delete back");
  await key("x");
  expect(await plot.rows()).toEqual(["y=x^2-4", "\\sin\\left(x\\right)"]);
  await noOverflow(page);
  await key("Hide the keys");
  await expect(plot.keypad).toHaveCount(0);
  // The keys come up under the finger, and take nothing of that touch.
  await plot.row(1).locator("math-field").tap();
  await expect(plot.keypad).toBeVisible();
  await page.waitForTimeout(400);
  expect((await plot.rows())[1]).toBe("\\sin\\left(x\\right)");
  await key("Hide the keys");
  // Every button can be hit with a thumb.
  const small = await plot.surface.locator("[data-graph] ~ div, [aria-label=List]").getByRole("button").evaluateAll((all) =>
    all.flatMap((b) => {
      const { width, height } = b.getBoundingClientRect();
      return width && (height < 44 || width < 44) ? [`${b.getAttribute("aria-label") ?? b.textContent}: ${width}×${height}`] : [];
    }),
  );
  expect(small).toEqual([]);
  await plot.button("Done").tap();
  await expect(plot.surface).toHaveCount(0);
});
