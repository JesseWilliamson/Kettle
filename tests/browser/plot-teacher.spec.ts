// The teacher on the calculator: its rows appear beside the chat while it
// replies, are a step to undo, and stay in the reply. What the tool makes of a
// call is the server's own code here; its tests are in lib/server/calculator.test.ts.
import type { Page } from "@playwright/test";
import { emptyPlot } from "@/lib/plot/state";
import { perform } from "@/lib/server/calculator";
import { expect, noOverflow, test } from "../support/app";
import { plotting } from "../support/plot";

test.skip(process.env.TEST_APP === "old");
test.describe.configure({ timeout: 60_000 });

const primes = { at: "/c/c_PrimeSeed001" };
type Steps = Parameters<typeof perform>[1];
/** A reply that does this on the calculator, as the server sends and stores it. */
const teaching = (steps: Steps, shows = "Where the vertex is") => (input: any, { db, chat }: any) => {
  if (!/show/i.test(input.text)) return;
  const { plot, patch, changed } = perform(input.calculator?.plot ?? emptyPlot(), steps);
  const ref = { plot, shows, ...(changed.length ? { changed } : {}) };
  const id = "m_a" + ++db.seq;
  chat.messages.push({ id, role: "assistant", text: "Move $h$. What happens?", at: new Date().toISOString(), calculator: ref, steps: [{ tool: "use_calculator", label: "Used the calculator", detail: shows }] });
  return [
    { type: "calculator", ref, patch },
    { type: "tool", name: "use_calculator", label: "Used the calculator", detail: shows },
    { type: "text", text: "Move $h$. What happens?" },
    { type: "done", messageId: id, usd: 0.01 },
  ];
};
const slide: Steps = [
  { do: "add", formula: "y=(x-h)^2", color: "red" },
  { do: "add", formula: "h=3", slider: [-5, 5] },
  { do: "mark", label: "vertex", at: [3, 0] },
];
const card = (page: Page) => page.getByRole("figure", { name: /^On the calculator:/ });
const byTeacher = (page: Page) => page.getByRole("region", { name: "Plot", exact: true }).getByRole("img", { name: "By the teacher" });
const over = (page: Page) => page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });

test("the teacher's rows appear beside the person's, are one step to undo, and aren't sent back as a plot", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, reply: teaching(slide) });
  const plot = plotting(page);
  await plot.open();
  await plot.type("y=x^2+3");
  await ui.message.fill("Show me what's wrong");
  await ui.send.click();
  await expect(byTeacher(page)).toHaveCount(3);
  expect((await plot.rows()).slice(0, 3)).toEqual(["y=x^2+3", "y=(x-h)^2", "h=3"]);
  expect(db.turns[0].calculator.plot.rows[0].latex).toBe("y=x^2+3");
  await over(page);
  await expect(card(page).locator("img")).toBeVisible();
  await expect(page.getByRole("group", { name: "Your plot" }), "nothing of the person's is new").toHaveCount(0);

  await ui.message.fill("Go on");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].drawing).toBeUndefined();
  expect(db.turns[1].calculator.plot.rows.length).toBe(4);
  await over(page);

  await plot.button("Undo").click();
  await expect.poll(plot.rows).toEqual(["y=x^2+3"]);
  await plot.button("Redo").click();
  await expect(byTeacher(page)).toHaveCount(3);
  await plot.button("Menu").click();
  await page.getByRole("menuitem", { name: "Remove the teacher’s rows" }).click();
  await expect.poll(plot.rows).toEqual(["y=x^2+3"]);
  await page.reload();
  await expect(card(page).locator("img"), "the reply keeps it").toBeVisible();
});

test("the calculator opens by itself, leaves the caret in the message, and can undo what was done", async ({ open }) => {
  const { page, ui } = await open({ ...primes, pad: "closed", reply: teaching(slide) });
  const plot = plotting(page);
  await ui.message.fill("Show me");
  await ui.message.press("Enter");
  await plot.ready();
  await expect(byTeacher(page)).toHaveCount(3);
  await expect(ui.message).toBeFocused();
  await over(page);
  await plot.button("Undo").click();
  await expect(byTeacher(page)).toHaveCount(0);
  await plot.button("Redo").click();
  await expect(byTeacher(page)).toHaveCount(3);
});

test("a plot that is left out isn't sent as text either, until it is included again", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, reply: teaching([{ do: "add", formula: "y=2x" }]) });
  const plot = plotting(page);
  await plot.open();
  await plot.type("y=x^2+3");
  await page.getByRole("button", { name: "Leave out plot" }).click();
  await ui.message.fill("Show me something");
  await ui.send.click();
  await expect(byTeacher(page)).toHaveCount(1);
  expect((await plot.rows()).slice(0, 2)).toEqual(["y=x^2+3", "y=2x"]);
  expect(db.turns[0].calculator).toEqual({ out: true });
  expect(db.turns[0].drawing).toBeUndefined();
  await over(page);
  await expect(page.getByText("Not sent"), "still left out").toBeVisible();
  await page.getByRole("button", { name: "Include plot" }).click();
  await ui.message.fill("And with it?");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].calculator.plot.rows.length).toBe(2);
  expect(db.turns[1].drawing.kind).toBe("plot");
});

test("a row the person changes meanwhile stays theirs, and the teacher is told", async ({ open }) => {
  let turn: any;
  let go = () => {};
  let asked = () => {};
  const waiting = new Promise<void>((done) => (asked = done));
  const { page, ui, db } = await open({
    ...primes,
    reply: (input: any, about: any) => {
      turn = input;
      return teaching([{ do: "change", row: 1, formula: "y=(x-3)^2" }, { do: "add", formula: "y=1" }])(input, about);
    },
  });
  const plot = plotting(page);
  await plot.open();
  await plot.type("y=x^2+3");
  // The reply waits until the person has typed on.
  await page.route("**/chat", async (route) => {
    if (route.request().method() === "POST") await new Promise<void>((done) => (go = done, asked()));
    await route.fallback();
  });
  await ui.message.fill("Show me");
  await ui.send.click();
  await waiting;
  await plot.row(0).locator("math-field").click();
  await page.keyboard.press("End");
  await page.keyboard.type("+1");
  go();
  await expect(byTeacher(page)).toHaveCount(1);
  expect((await plot.rows()).slice(0, 2)).toEqual(["y=x^2+3+1", "y=1"]);
  expect(turn.calculator.missed).toBeUndefined();
  await over(page);
  await page.unroute("**/chat");
  await ui.message.fill("And now?");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].calculator.missed).toEqual([db.turns[0].calculator.plot.rows[0].id]);
});

test("on a phone the reply stays in view, and opens the calculator", async ({ open }) => {
  const { page, ui } = await open({ ...primes, phone: true, reply: teaching(slide) });
  const plot = plotting(page);
  await ui.message.fill("Show me");
  await ui.send.click();
  await over(page);
  await expect(card(page).locator("img")).toBeVisible();
  await expect(plot.surface).toHaveCount(0);
  await noOverflow(page);
  await card(page).getByRole("button", { name: "Open in the calculator" }).click();
  await plot.ready();
  await expect(byTeacher(page)).toHaveCount(3);
  await expect(page.getByText("This replaced the plot")).toHaveCount(0);
  await plot.button("Undo").click();
  await expect(byTeacher(page)).toHaveCount(0);
});
