// The teacher on the whiteboard: its marks appear beside the chat while it
// replies, are a step to undo, never touch what the person drew, and stay in the
// reply. What the tool makes of a call is the server's own code here; its tests
// are in lib/server/whiteboard.test.ts.
import type { Page } from "@playwright/test";
import { gunzipSync } from "node:zlib";
import { loadTypesetter } from "@/lib/maths/load";
import { perform } from "@/lib/server/whiteboard";
import { expect, noOverflow, test } from "../support/app";
import { drawing } from "../support/draw";
import { plotting } from "../support/plot";

test.skip(process.env.TEST_APP === "old");
test.describe.configure({ timeout: 90_000 });
test.beforeAll(() => loadTypesetter());

const primes = { at: "/c/c_PrimeSeed001" };
type Steps = Parameters<typeof perform>[1];
/** A reply that does this on the whiteboard, as the server sends and stores it. */
const teaching = (steps: Steps, shows = "Where to look again") => (input: any, { db, chat }: any) => {
  if (!/show/i.test(input.text)) return;
  const { things = [], seen } = input.board ?? {};
  const { patch } = perform(things, steps, seen && { x: seen[0], y: seen[1], w: seen[2], h: seen[3] });
  const marks = patch.put.flatMap((p) => p.marks);
  const base = [...chat.messages].reverse().find((m: any) => m.drawing?.id)?.drawing.id;
  const ref = { ...(base ? { base } : {}), marks: marks.map((m) => ({ ...m, typeset: undefined })), fresh: marks.map((m) => m.id), shows };
  const id = "m_b" + ++db.seq;
  const step = { label: "Used the whiteboard", detail: shows };
  chat.messages.push({ id, role: "assistant", text: "Look at the ring.", at: new Date().toISOString(), board: ref, steps: [{ tool: "use_whiteboard", ...step }] });
  return [{ type: "board", ref, patch }, { type: "tool", name: "use_whiteboard", ...step }, { type: "text", text: "Look at the ring." }, { type: "done", messageId: id, usd: 0.01 }];
};
const ring: Steps = [{ do: "circle", on: ["b1"] }, { do: "write", text: "Try $\\frac{a}{b}$", place: "below", of: "b1" }];
const card = (page: Page) => page.getByRole("figure", { name: /^On the whiteboard:/ });
const over = (page: Page) => page.getByRole("button", { name: "Stop reply" }).waitFor({ state: "detached" });
const own = (things: any[]) => things.filter((t) => !t.id.startsWith("teacher"));
const theirs = (things: any[] = []) => things.filter((t) => t.id.startsWith("teacher"));

test("marks appear on the person's board, are one step to undo, and don't send it again", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, reply: teaching(ring) });
  const pad = drawing(page);
  const say = async (text: string) => {
    const n = db.turns.length;
    await ui.message.fill(text);
    await ui.send.click();
    await expect.poll(() => db.turns.length).toBe(n + 1);
    await over(page);
    return db.turns.at(-1);
  };
  await pad.ready();
  await pad.block();
  const first = await say("Show me what's wrong");
  expect(first.drawing.images).toHaveLength(1);
  expect(first.board.things).toHaveLength(2);
  expect(first.board.frame).toHaveLength(3);
  expect(first.board.seen).toHaveLength(4);
  await expect(card(page).locator("img")).toBeVisible();
  await expect(pad.going, "nothing of the person's is new").toHaveCount(0);

  const second = await say("Go on");
  expect(second.drawing).toBeUndefined();
  expect(theirs(second.board.things).map((t) => t.made)).toEqual(["circle", "text"]);
  expect(own(second.board.things)).toEqual(first.board.things);
  expect(second.board.frame, "of the picture that was sent").toEqual(first.board.frame);

  await pad.tool("Undo").click();
  const third = await say("Undone");
  expect(third.board.things).toEqual(first.board.things);
  await pad.tool("Redo").click();
  await pad.menu("Hide the teacher’s marks");
  expect(theirs((await say("Hidden")).board.things).every((t) => t.hidden)).toBe(true);
  await pad.menu("Show the teacher’s marks");
  expect(theirs((await say("Again")).board.things).some((t) => t.hidden)).toBe(false);
  await pad.menu("Remove the teacher’s marks");
  const last = await say("Gone");
  expect(last.board.things).toEqual(first.board.things);
  expect(last.drawing, "only the teacher's marks have changed").toBeUndefined();
  // Their strokes are the very same after all that.
  await pad.stroke([[0.15, 0.1], [0.25, 0.1]]);
  const more = await say("More");
  const strokes = (turn: any) => JSON.parse(gunzipSync(Buffer.from(turn.drawing.scene, "base64")).toString()).map((e: any) => [e.id, e.version, e.points]);
  expect(strokes(more).slice(0, 2)).toEqual(strokes(first));
  await page.reload();
  await card(page).scrollIntoViewIfNeeded();
  await expect(card(page).locator("img"), "the reply keeps it").toBeVisible();
});

test("the whiteboard opens by itself, leaves the caret in the message, and can undo what was done", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, pad: "closed", reply: teaching([{ do: "write", text: "Finish this: $x^2=$" }]) });
  const pad = drawing(page);
  await ui.message.fill("Show me");
  await ui.message.press("Enter");
  await pad.canvas.waitFor();
  await expect(ui.message).toBeFocused();
  await over(page);
  await expect(pad.tool("Undo")).toBeEnabled();
  await expect(pad.hint).toHaveCount(0);
  await pad.tool("Undo").click();
  await expect(pad.tool("Redo")).toBeEnabled();
  await pad.tool("Redo").click();
  await ui.message.fill("Done");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(theirs(db.turns[1].board.things)[0]).toMatchObject({ text: "Finish this: $x^2=$", maths: true });
});

test("while somebody draws, marks wait for the stroke, and the view stays where it is", async ({ open }) => {
  const { page, ui } = await open({ ...primes, reply: teaching([{ do: "draw", shapes: [{ kind: "rectangle", points: [[0, 0], [500, 500]] }], place: "right", of: "b1" }]) });
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  let go = () => {};
  const asked = new Promise<void>((done) =>
    page.route("**/chat", async (route) => {
      if (route.request().method() === "POST") await new Promise<void>((on) => ((go = on), done()));
      await route.fallback();
    }),
  );
  await ui.message.fill("Show me");
  await ui.message.press("Enter");
  await asked;
  // Holding the pen when the reply comes.
  const box = (await pad.canvas.boundingBox())!;
  await page.mouse.move(box.x + 200, box.y + 80);
  await page.mouse.down();
  await page.mouse.move(box.x + 260, box.y + 90, { steps: 5 });
  go();
  await over(page);
  const there = page.getByRole("button", { name: "Marked over there" });
  await expect(there).toHaveCount(0);
  await page.mouse.move(box.x + 300, box.y + 80, { steps: 5 });
  await page.mouse.up();
  await expect(there).toBeVisible();
  await there.click();
  await expect(there).toHaveCount(0);
  await expect(pad.surface.getByRole("button", { name: /%, back to actual size/ }), "it is larger than the room there is").not.toHaveAccessibleName(/^100 %/);
});

test("it takes the calculator's place, unless that is being used", async ({ open }) => {
  const { page, ui } = await open({ ...primes, reply: teaching([{ do: "write", text: "Here" }]) });
  const plot = plotting(page);
  const pad = drawing(page);
  await plot.open();
  await plot.type("y=x");
  await ui.message.fill("Show me");
  await ui.message.press("Enter");
  await plot.canvas.hover();
  await page.mouse.wheel(0, 100);
  await over(page);
  const there = page.getByRole("button", { name: "On the whiteboard", exact: true });
  await expect(there).toBeVisible();
  await expect(plot.canvas).toBeVisible();
  await there.click();
  await expect(pad.canvas).toBeVisible();
  // Nobody is at it now.
  await page.getByRole("button", { name: "Plot", exact: true }).first().click();
  await plot.ready();
  await page.waitForTimeout(2600);
  await ui.message.fill("Show me again");
  await ui.message.press("Enter");
  await expect(pad.canvas).toBeVisible();
});

test("a board that is left out isn't sent as a list either", async ({ open }) => {
  const { page, ui, db } = await open(primes);
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await pad.going.getByRole("button", { name: "Leave out drawing" }).click();
  await ui.message.fill("Something else");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0].board).toEqual({ out: true });
});

test("on a phone the reply stays in view, and opens the whiteboard", async ({ open }) => {
  const { page, ui } = await open({ ...primes, phone: true, reply: teaching([{ do: "write", text: "Finish this: $x^2=$" }]) });
  const pad = drawing(page, { touch: true });
  await ui.message.fill("Show me");
  await ui.send.click();
  await over(page);
  await expect(card(page).locator("img")).toBeVisible();
  await expect(pad.surface).toHaveCount(0);
  await noOverflow(page);
  await card(page).getByRole("button", { name: "Open on the whiteboard" }).click();
  await pad.canvas.waitFor();
  await expect(page.getByText("This replaced")).toHaveCount(0);
  await expect(pad.tool("Undo")).toBeEnabled();
});
