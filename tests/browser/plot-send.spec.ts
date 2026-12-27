// What happens with a plot outside the calculator: it goes with a message or an
// answer, shows in the chat, and opens again. The plots here are put straight
// into the browser's storage, as the calculator leaves them there; how one is
// made is tested in plot.spec.ts.
import { gunzipSync, gzipSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { describe } from "@/lib/plot/describe";
import { Engine } from "@/lib/plot/engine";
import { emptyPlot, maths, type Plot, type Row } from "@/lib/plot/state";
import { checkDrawing } from "@/lib/server/drawings";
import { seed } from "../support/account";
import { expect, noOverflow, test, type Opened } from "../support/app";
import { voice } from "../support/controls";
import { block, drawing } from "../support/draw";
import { ask, pendulum } from "../support/questions";
import { say } from "../support/speech";

test.skip(process.env.TEST_APP === "old");
test.describe.configure({ timeout: 60_000 });

const primes = { at: "/c/c_PrimeSeed001" };
const accent = "#339cff";
const row = (latex: string, more: object = {}) => ({ ...maths(latex), ...more }) as Row;
const waves = (a = 2): Plot => ({
  ...emptyPlot(),
  rows: [row("y=a\\sin\\left(x\\right)", { id: "wave", color: "$accent" }), row("a=" + a, { id: "a", slider: { min: 0, max: 5 } }), row("y=\\frac{x}{2}", { id: "line", color: "$red" })],
});
const line = (): Plot => ({ ...emptyPlot(), rows: [row("y=3x", { id: "steep", color: "$green" })] });

/** Runs in the page: draws a picture of these lines and keeps the draft as the calculator does. */
async function store({ key, plot, text, packed, accent, heights, flags }: any) {
  const canvas = Object.assign(document.createElement("canvas"), { width: 900, height: 700 });
  const c = canvas.getContext("2d")!;
  c.fillStyle = "#fff";
  c.fillRect(0, 0, 900, 700);
  const path = (color: string, width: number, points: number[][]) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const [x, y] of points) c.lineTo(450 + x * 45, 350 - y * 45);
    c.stroke();
  };
  for (let i = -10; i <= 10; i++) {
    path(i ? "#e2e2e2" : "#1f1f1f", i ? 1 : 2, [[i, -8], [i, 8]]);
    path(i ? "#e2e2e2" : "#1f1f1f", i ? 1 : 2, [[-10, i], [10, i]]);
  }
  for (const { color, points } of heights) path(color, 5, points);
  const draft = { plot, picture: { src: canvas.toDataURL("image/png"), w: 900, h: 700 }, text, packed, accent, ...flags };
  const drafts = await openDrafts("readwrite");
  await new Promise((r) => (drafts.put(draft, key).onsuccess = r));
  drafts.transaction.db.close();
}
/** Runs in the page: the plots' storage, once the app has made it. */
async function openDrafts(mode: IDBTransactionMode) {
  for (;;) {
    const name = (await indexedDB.databases()).map((d) => d.name!).find((n) => n.endsWith("plots"));
    if (name) {
      const db = await new Promise<IDBDatabase>((r) => (indexedDB.open(name).onsuccess = (e: any) => r(e.target.result)));
      if (db.objectStoreNames.length) return db.transaction("drafts", mode).objectStore("drafts");
      db.close();
    }
    await new Promise((r) => setTimeout(r, 50));
  }
}
const pads = (page: Page) => page.addInitScript(`window.openDrafts = ${openDrafts}`);

/** Leaves this plot on a chat's pad, as if it had been made there, and opens the page anew. */
async function plotted(page: Page, plot: Plot, { chat = "c_PrimeSeed001", ...flags }: { chat?: string; out?: boolean; sent?: boolean } = {}) {
  const at = (color: string, f: (x: number) => number) => ({ color, points: Array.from({ length: 201 }, (_, i) => [i / 10 - 10, f(i / 10 - 10)]).filter(([, y]) => Math.abs(y) <= 8) });
  const steep = plot.rows.some((r) => r.id === "steep");
  await pads(page);
  await page.evaluate(`window.openDrafts = ${openDrafts}`);
  await page.evaluate(store, {
    key: chat + "/message",
    plot,
    text: describe(plot, new Engine().read(plot), accent),
    packed: gzipSync(JSON.stringify([plot])).toString("base64"),
    accent,
    heights: steep ? [at("#12805c", (x) => 3 * x)] : [at("#0f76d8", (x) => 2 * Math.sin(x)), at("#d1343f", (x) => x / 2)],
    flags,
  });
  await page.reload();
  await page.getByRole("log").waitFor();
}
/** What the pad of a chat keeps now. */
const kept = (page: Page, chat = "c_PrimeSeed001") =>
  page.evaluate(async (key) => {
    const drafts = await (window as any).openDrafts("readonly");
    const draft = await new Promise<any>((r) => (drafts.get(key).onsuccess = (e: any) => r(e.target.result)));
    drafts.transaction.db.close();
    return draft && { plot: draft.plot, sent: !!draft.sent, out: !!draft.out };
  }, chat + "/message");

const parts = (page: Page) => ({
  going: page.getByRole("group", { name: "Your plot" }).last(),
  sent: page.getByRole("button", { name: /^Open your plot/ }),
  viewer: page.getByRole("dialog"),
});
const over = (page: Page) => page.getByRole("button", { name: "Stop" }).waitFor({ state: "detached" });
const packedPlot = (sent: any) => JSON.parse(gunzipSync(Buffer.from(sent.scene, "base64")).toString());
declare global {
  interface Window {
    openDrafts: typeof openDrafts;
  }
}

test("a plot goes with a message, stays on the pad, and goes again only once it has changed", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "none" });
  await plotted(page, waves());
  const plot = parts(page);
  await expect(plot.going.locator("img")).toBeVisible();
  await ui.message.fill("Why does it cross three times?");
  await plot.going.getByRole("button", { name: "View your plot" }).click();
  await expect(plot.viewer.getByRole("heading", { name: "Your plot" })).toBeVisible();
  await expect(plot.viewer.locator("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await ui.send.click();
  await expect(ui.sent.last().getByRole("button", { name: /^Open your plot/ }).locator("img")).toBeVisible();
  await expect(plot.going).toHaveCount(0);

  await expect.poll(() => db.turns.length).toBe(1);
  const { text, drawing: sent } = db.turns[0];
  expect(text).toBe("Why does it cross three times?");
  expect(sent.kind).toBe("plot");
  expect(sent.plot).toBeUndefined();
  expect(sent.text.split("\n").slice(1)).toEqual(["1. $y=a\\sin\\left(x\\right)$: blue", "2. $a=2$: slider from 0 to 5", "3. $y=\\frac{x}{2}$: red"]);
  expect(packedPlot(sent)[0].rows.length).toBe(3);
  // The server's own check accepts it.
  expect(checkDrawing(sent)!.kind).toBe("plot");

  await over(page);
  await expect.poll(async () => (await kept(page))?.sent, "it stays on the pad").toBe(true);
  await ui.message.fill("And with only words?");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  expect(db.turns[1].drawing).toBeUndefined();
  await over(page);
  await page.reload();
  await expect(plot.sent.locator("img"), "from the server").toBeVisible();
  await expect(plot.going).toHaveCount(0);
  await expect(ui.send, "nothing to send").toBeDisabled();

  await plotted(page, waves(3));
  await expect(plot.going).toBeVisible();
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(3);
  expect(db.turns[2].text).toBe("");
  expect(db.turns[2].drawing.text).toContain("$a=3$");
});

test("a drawing and a plot go together, and each can be left out", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, width: 1440 });
  await plotted(page, waves());
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  const plot = parts(page);
  await expect(pad.going).toBeVisible();
  await expect(plot.going).toBeVisible();
  await plot.going.getByRole("button", { name: "Leave out plot" }).click();
  await expect(plot.going.getByText("Not sent")).toBeVisible();
  await expect(pad.going.getByText("Not sent")).toHaveCount(0);
  await expect.poll(async () => (await kept(page))?.out).toBe(true);
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0].drawing).toMatchObject({ images: [{}] });
  expect([db.turns[0].drawing.kind, db.turns[0].drawing.plot]).toEqual([undefined, undefined]);
  await over(page);
  await expect(plot.going.getByText("Not sent"), "still there, and still left out").toBeVisible();

  await plot.going.getByRole("button", { name: "Include plot" }).click();
  await pad.stroke([[0.2, 0.2], [0.6, 0.3]]);
  await expect(pad.going).toBeVisible();
  await ui.message.fill("Do these fit?");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(2);
  const { drawing: sent } = db.turns[1];
  expect([sent.kind, sent.plot.kind]).toEqual([undefined, "plot"]);
  const checked = checkDrawing(sent)!;
  expect([checked.kind, checked.plot!.kind]).toEqual([undefined, "plot"]);
  const both = ui.sent.last();
  await expect(both.getByRole("button", { name: /^Open your drawing/ }).locator("img")).toBeVisible();
  await expect(both.getByRole("button", { name: /^Open your plot/ }).locator("img")).toBeVisible();
  await expect(plot.going).toHaveCount(0);
  await over(page);
  await page.reload();
  await expect(both.getByRole("button", { name: /^Open your plot/ }).locator("img"), "both from the server").toBeVisible();
  await expect(both.getByRole("button", { name: /^Open your drawing/ }).locator("img")).toBeVisible();
});

test("a sent plot opens in the calculator again, and Undo brings back the one that was there", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "none", pad: "closed" });
  await plotted(page, waves());
  const plot = parts(page);
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(1);
  await over(page);
  // Something new was started since.
  await plotted(page, line());
  await expect(plot.going).toBeVisible();
  await plot.sent.click();
  await plot.viewer.getByRole("button", { name: "Open in the calculator" }).click();
  await expect(page.getByText("This replaced the plot in the calculator.")).toBeVisible();
  await expect.poll(async () => (await kept(page))?.plot.rows.map((r: any) => r.latex)).toEqual(["y=a\\sin\\left(x\\right)", "a=2", "y=\\frac{x}{2}"]);
  await expect.poll(async () => (await kept(page))?.sent, "the teacher has seen it").toBe(true);
  await expect(plot.going).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).last().click();
  await expect(plot.going).toBeVisible();
  await expect.poll(async () => (await kept(page))?.plot.rows.map((r: any) => r.latex)).toEqual(["y=3x"]);
  expect((await kept(page))?.sent).toBe(false);
});

test("when sending fails the plot isn't lost: it goes with the next message or the next try", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, allowErrors: [/ERR_FAILED|Failed to load/] });
  await plotted(page, waves());
  const plot = parts(page);
  let broken = true;
  await page.route("**/chat", (route) => (broken && route.request().method() === "POST" ? route.abort() : route.fallback()));
  await ui.message.fill("Look at this");
  await ui.send.click();
  await page.getByRole("button", { name: "Retry" }).waitFor();
  await expect(plot.going, "it still has to go").toBeVisible();
  await expect.poll(async () => (await kept(page))?.sent).toBe(false);
  broken = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0].drawing.kind).toBe("plot");
  await over(page);
  await expect(plot.going).toHaveCount(0);

  // One that was taken, and whose reply failed, is sent again with what it had.
  await plotted(page, line());
  await ui.message.fill("fail please");
  await ui.send.click();
  await page.getByRole("button", { name: "Edit message" }).click();
  await expect(ui.message).toHaveValue("fail please");
  await expect(plot.going).toBeVisible();
  await ui.message.fill("Again");
  await ui.send.click();
  await expect.poll(() => db.turns.length).toBe(3);
  expect(db.turns[2]).toMatchObject({ text: "Again", drawing: { kind: "plot" } });
});

for (const phone of [false, true])
  test(`a plot alone answers an open question, on a ${phone ? "phone" : "desktop"}`, async ({ open }) => {
    const { page, form, submit, slider, summary, db } = await ask(open, { ...block, sketch: false }, { phone });
    await plotted(page, waves(), { chat: "c_Pendulum0001" });
    const going = form.getByRole("group", { name: "Your plot" });
    await expect(going).toBeVisible();
    if (!phone) await expect(form.getByText("Your plot goes with it.")).toBeVisible();
    await slider.fill("70");
    // Refused, it is all still there.
    db.answerMode = "limit";
    await submit.click();
    await page.getByText("The monthly AI budget is used up.").waitFor();
    await expect(going).toBeVisible();
    await submit.click();
    await expect.poll(() => db.turns.length).toBe(2);
    expect(db.turns[1]).toMatchObject({ answer: { questionId: block.id, confidence: 70 }, drawing: { kind: "plot" } });
    await expect(summary.getByText("Your plot", { exact: true })).toBeVisible();
    await expect(summary.getByRole("button", { name: /^Open your plot/ }).locator("img")).toBeVisible();
    await expect(summary.getByText("Your drawing")).toHaveCount(0);
    await noOverflow(page);
    await over(page);
    await page.reload();
    await expect(summary.getByRole("button", { name: /^Open your plot/ }).locator("img")).toBeVisible();
    await expect(parts(page).going).toHaveCount(0);
  });

test("a choice isn't made by a plot, which goes with it", async ({ open }) => {
  const { page, form, submit, slider, radio, db } = await ask(open, pendulum);
  await plotted(page, waves(), { chat: "c_Pendulum0001" });
  await slider.fill("70");
  await slider.press("Enter");
  await expect(form.getByText("Choose an answer first.")).toBeVisible();
  await radio("B: It doubles").check({ force: true });
  await submit.click();
  await expect.poll(() => db.turns.at(-1)).toMatchObject({ answer: { choice: 1 }, drawing: { kind: "plot" } });
});

test("it goes with what is said in a conversation, once", async ({ open }) => {
  const { page, db } = await open({ ...primes, speech: "ok", pad: "closed" });
  await plotted(page, waves());
  const v = voice(page);
  // With something to send the button sends, so the conversation starts without it.
  await expect(v.talk).toHaveCount(0);
  await parts(page).going.getByRole("button", { name: "Leave out plot" }).click();
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await parts(page).going.getByRole("button", { name: "Include plot" }).click();
  await say(page, "why does it cross three times");
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(1);
  expect(db.turns[0]).toMatchObject({ text: "why does it cross three times", drawing: { kind: "plot" } });
  await v.says("Listening…").waitFor();
  await say(page, "and if a is one");
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(2);
  expect(db.turns[1].drawing).toBeUndefined();
  await v.stop.click();
});

for (const phone of [false, true])
  test(`Draw and Plot stand beside the attach menu, which leaves them out${phone ? ", on a phone" : ""}`, async ({ open }) => {
    const { page, ui } = await open({ ...primes, pad: "closed", ...(phone ? { phone, width: 320 } : {}) });
    const both = async (when: string) => {
      for (const name of ["Draw", "Plot"]) await expect(ui.composer.getByRole("button", { name, exact: true }), when).toBeInViewport({ ratio: 1 });
      await noOverflow(page);
    };
    await both("in a chat");
    await ui.button("Attach").click();
    await expect(page.getByRole("option")).toHaveText(["Files and images", ...(phone ? ["Take a photo"] : []), "Propositions"]);
    await page.keyboard.press("Escape");
    await ui.message.fill("Quiz me");
    await ui.send.click();
    await ui.replies.getByText("Quick check first.").waitFor();
    await both("with a question open");
    await ui.message.fill("slow");
    await ui.send.click();
    await ui.button("Stop reply").waitFor();
    await both("while a reply is on its way");
    await ui.composer.getByRole("button", { name: "Plot", exact: true }).click();
    await expect(page.getByRole("region", { name: "Plot" }), "the pad is open").toBeVisible();
  });

test("an older chat with pictures that are gone still loads", async ({ open }) => {
  const db = seed();
  const chat = db.chats.find((c: any) => c.id === "c_PrimeSeed001");
  chat.messages[0].drawing = { id: "d_Gone00000001", images: [{ w: 90, h: 70 }], plot: { id: "d_Gone00000002", kind: "plot", images: [{ w: 90, h: 70 }] } };
  const { page } = await open({ ...primes, db, allowErrors: [/404/] });
  await expect(page.getByRole("button", { name: "Couldn’t load the plot. Try again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Couldn’t load the drawing. Try again" })).toBeVisible();
});

for (const width of [320, 390])
  test(`both fit a phone ${width} pixels wide, in the message box and in a card`, async ({ open }) => {
    const db = seed();
    const { page, form, ui } = (await ask(open, block, { db, phone: true, width })) as Opened & { form: any };
    await plotted(page, waves(), { chat: "c_Pendulum0001" });
    const pad = drawing(page, { touch: true });
    await pad.open(form.getByRole("button", { name: "Draw", exact: true }));
    await pad.block();
    await pad.surface.getByRole("button", { name: "Done" }).click();
    for (const place of [form, ui.composer]) {
      await expect(place.getByRole("group", { name: "Your drawing" })).toBeVisible();
      await expect(place.getByRole("group", { name: "Your plot" })).toBeVisible();
      await place.getByRole("button", { name: "Leave out plot" }).click();
      const inside = await place.evaluate((el: HTMLElement) => {
        const { left, right } = el.getBoundingClientRect();
        return [...el.querySelectorAll("button")].every((b) => b.getBoundingClientRect().left >= left && b.getBoundingClientRect().right <= right);
      });
      expect(inside, "every button is inside").toBe(true);
      // The last buttons of the row stay on one line, and round.
      const last = place.getByRole("button", { name: place === form ? "Dictate" : /^(Send message|Start a voice conversation)$/ });
      const [first, end] = [await place.getByRole("button", { name: "Draw", exact: true }).boundingBox(), await last.boundingBox()];
      expect(Math.abs(first!.y + first!.height / 2 - end!.y - end!.height / 2)).toBeLessThan(2);
      expect(end!.width).toBe(end!.height);
      await place.getByRole("button", { name: "Include plot" }).click();
    }
    await noOverflow(page);
  });
