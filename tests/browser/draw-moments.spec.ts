// Pictures of what stood on the whiteboard and the calculator before something was
// said: that they go with it, and that nothing waits or stutters for them.
// Which are chosen is tested in lib/timeline, what the teacher reads in lib/server/moments.test.ts.
import type { Locator, Page } from "@playwright/test";
import { describeMoments } from "@/lib/server/moments";
import { expect, type Opened, type OpenOptions, test } from "../support/app";
import { voice } from "../support/controls";
import { drawing } from "../support/draw";
import { plotting } from "../support/plot";
import { ask, heavier } from "../support/questions";
import { say, talk } from "../support/speech";

test.skip(process.env.TEST_APP === "old");
test.describe.configure({ timeout: 90_000 });
declare global {
  interface Window {
    /** When each small picture was packed, the last thing that is done for it. */
    __packed: number[];
    /** None is ever finished. */
    __stuck?: boolean;
    /** When a message was sent. */
    __went: number[];
  }
}
/** Runs in the page before its scripts. The whiteboard's own scene is packed with gzip. */
function watch() {
  const Real = window.CompressionStream;
  window.__packed = [];
  window.__went = [];
  window.CompressionStream = function (format: CompressionFormat) {
    if (format === "deflate") window.__packed.push(performance.now());
    return format === "deflate" && window.__stuck ? new TransformStream({ transform: () => new Promise(() => {}) }) : new Real(format);
  } as unknown as typeof CompressionStream;
  const send = window.fetch;
  window.fetch = (to, init) => {
    if (/\/chat$/.test(String(to instanceof Request ? to.url : to))) window.__went.push(performance.now());
    return send(to, init);
  };
}
const packed = (page: Page) => page.evaluate(() => window.__packed.length);
const start = { at: "/c/c_PrimeSeed001", speech: "ok", init: watch };
async function listening(open: (o?: OpenOptions) => Promise<Opened>, o: OpenOptions = {}) {
  const opened = await open({ ...start, ...o });
  const pad = drawing(opened.page);
  await pad.ready();
  await voice(opened.page).talk.click();
  await voice(opened.page).says("Listening…").waitFor();
  return { ...opened, pad };
}
const wrong = [0.7, 0.5, 0.85];
/** A block, an arrow beside it that is taken back after a while, and another in its place. */
async function correct(page: Page) {
  const pad = drawing(page);
  await pad.block();
  await page.waitForTimeout(900);
  const [x, y, to] = wrong;
  await pad.stroke([[x, y], [to, y]]);
  await page.waitForTimeout(1500);
  await pad.tool("Undo").click();
  await page.waitForTimeout(900);
  await pad.stroke([[0.2, 0.5], [0.3, 0.5]]);
}
/** The columns of a picture of the board that have ink, as places on the board. */
const ink = (page: Page, { image, part }: { image: string; part: number[] }) =>
  page.evaluate(
    async ([data, x, w]) => {
      const picture = await createImageBitmap(new Blob([Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0))]));
      const canvas = new OffscreenCanvas(picture.width, picture.height);
      const paper = canvas.getContext("2d")!;
      paper.drawImage(picture, 0, 0);
      const { data: dots } = paper.getImageData(0, 0, canvas.width, canvas.height);
      const columns = Array.from({ length: canvas.width }, (_, i) => i).filter((i) => Array.from({ length: canvas.height }, (_, k) => dots[(k * canvas.width + i) * 4]).some((red) => red < 128));
      return columns.map((i) => (x as number) + (i / canvas.width) * (w as number));
    },
    [image, part[0], part[2]] as const,
  );

test("in a conversation, what was taken back goes along as it stood, once", async ({ open }) => {
  const { page, db } = await listening(open);
  await correct(page);
  await say(page, "it pulls that way no this way");
  await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(1);
  const [turn] = db.turns;
  const lost = turn.moments.filter((m: any) => m.lost);
  expect(lost).toHaveLength(1);
  // Where the arrow was, from where the block is.
  const { things } = turn.board;
  const block = things.reduce((a: any, b: any) => (a.w > b.w ? a : b));
  const place = (x: number) => block.x + ((x - 0.35) / 0.25) * block.w;
  const gone = (x: number) => x > place(wrong[0]) && x < place(wrong[2]);
  expect((await ink(page, lost[0])).filter(gone).length).toBeGreaterThan(20);
  expect(things.filter((t: any) => gone(t.x + t.w / 2))).toEqual([]);
  const told = describeMoments(turn).map((b) => (b.type === "text" ? b.text : ""));
  expect(told.filter((t) => /Picture \d+, the whiteboard from \(-?\d+, -?\d+\) to \(\d+, \d+\), just before they erased or changed something in it:$/.test(t))).toHaveLength(1);
  expect([...told.join("\n").matchAll(/<said>\n(.*)\n<\/said>/g)].map((m) => m[1]).join(" "), "the words are around it").toBe("it pulls that way no this way");
  await voice(page).says("Listening…").waitFor();
  await say(page, "and what now");
  await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(2);
  expect(db.turns[1]).not.toHaveProperty("moments");
});

test("what was drawn and erased in a new chat is seen, though nothing is on the board", async ({ open }) => {
  const { page, db } = await open({ ...start, at: "/" });
  const pad = drawing(page);
  await pad.open();
  await voice(page).talk.click();
  await voice(page).says("Listening…").waitFor();
  await pad.stroke([[0.3, 0.7], [0.5, 0.3], [0.7, 0.7], [0.3, 0.7]]);
  await page.waitForTimeout(1500);
  await pad.tool("Undo").click();
  await say(page, "what did I just erase");
  await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(1);
  const [turn] = db.turns;
  expect(turn).not.toHaveProperty("drawing");
  expect(turn.moments).toMatchObject([{ on: "board", lost: true }]);
  expect((await ink(page, turn.moments[0])).length).toBeGreaterThan(100);
  // A small model may have read it as well.
  expect(turn.timeline.changes.map((c: any) => c.do).filter((d: string) => d !== "read")).toEqual(["add", "remove"]);
});

test("the calculator, as it was", async ({ open }) => {
  const { page, db } = await listening(open);
  const plot = plotting(page);
  await plot.open();
  await plot.type("y=x^2");
  await page.waitForTimeout(1500);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("3");
  await say(page, "a square no a cube");
  await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(1);
  expect(db.turns[0].moments).toMatchObject([{ on: "plot", lost: true, image: expect.stringMatching(/^iVBOR/) }]);
  expect(db.turns[0].moments[0]).not.toHaveProperty("part");
});

/** The calculator with a slider for `c`, and its handle from one number to another. */
async function sliding(page: Page) {
  const plot = plotting(page);
  await plot.open();
  await plot.type("y=x^2-4x+c", "c=1");
  const slider = page.getByRole("slider", { name: "c" });
  await slider.waitFor();
  await page.waitForTimeout(1500);
  return async (from: number, to: number) => {
    const { x, y, width, height } = (await slider.boundingBox())!;
    await page.mouse.move(x + 8 + ((to + 10) / 20) * (width - 16), y + height / 2, { steps: Math.round((to - from) * 10) || 1 });
  };
}

test("a slider that is held while they talk is shown where it stopped, though it goes on", async ({ open }) => {
  const { page, db } = await listening(open);
  const go = await sliding(page);
  await go(1, 1);
  await page.mouse.down();
  await go(1, 4);
  await say(page, "now it touches the axis");
  await page.waitForTimeout(1200);
  for (let to = 4; !db.turns.length && to < 200; to++) {
    await go(4, 6 + (to % 3));
    await page.waitForTimeout(100);
  }
  await page.mouse.up();
  expect(db.turns[0].moments.filter((m: any) => m.on === "plot" && m.lost)).toHaveLength(2);
});

test("a slider on its way up: how it was before, and where it stopped", async ({ open }) => {
  const { page, ui, db } = await open(start);
  const go = await sliding(page);
  await voice(page).mic.click();
  await voice(page).finish.waitFor();
  await go(1, 1);
  await page.mouse.down();
  await go(1, 4);
  await say(page, "now it touches the axis");
  await page.waitForTimeout(1500);
  await go(4, 8);
  await page.mouse.up();
  await voice(page).finish.click();
  await expect(ui.message).toHaveValue("now it touches the axis");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(1);
  const { timeline, moments } = db.turns[0];
  // A pixel is about a tenth, so where it stopped isn't always the same to the digit.
  const ways = timeline.changes.filter((c: any) => c.do === "change").map((c: any) => [c.was, c.now].map((text) => Math.round(Number(/^\$c=(.*)\$$/.exec(text)?.[1]))));
  expect(ways).toEqual([[1, 4], [4, 8]]);
  expect(moments.filter((m: any) => m.on === "plot" && m.lost)).toHaveLength(2);
});

test("what was dragged somewhere else is shown where it was", async ({ open }) => {
  const { page, ui, db } = await open(start);
  const pad = drawing(page);
  await pad.ready();
  await pad.block();
  await page.waitForTimeout(1500);
  await voice(page).mic.click();
  await voice(page).finish.waitFor();
  await pad.tool("Select").click();
  // By its left side.
  await pad.stroke([[0.35, 0.51], [0.15, 0.51]], 12);
  await page.waitForTimeout(500);
  await say(page, "does it still balance here");
  await voice(page).finish.click();
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(1);
  const { timeline, moments } = db.turns[0];
  expect(timeline.changes.map((c: any) => [c.do, c.ids.length, !!c.place])).toEqual([["add", 2, false], ["move", 1, true]]);
  const [before, ...more] = moments.filter((m: any) => m.moved);
  expect(more).toEqual([]);
  const left = timeline.changes[1].place[0];
  expect(Math.min(...(await ink(page, before))), "it stands where it was").toBeGreaterThan(left - 10);
  expect(before.part[0], "and there is room for where it went").toBeLessThan(left - 60);
});

for (const [name, prepare] of Object.entries({
  "it is off": (db: any) => (db.moments = "off"),
  "nobody knows whether it is": (db: any) => (db.fail["/v2/moments"] = { status: 500, error: "Try again." }),
}))
  test("nothing is painted when " + name, async ({ open }) => {
    const { page, db } = await listening(async (o) => {
      const opened = await open({ ...o, allowErrors: [/500/] });
      prepare(opened.db);
      return opened;
    });
    await correct(page);
    await say(page, "it pulls that way no this way");
    await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(1);
    expect(db.turns[0].timeline.said).toHaveLength(7);
    expect(db.turns[0]).not.toHaveProperty("moments");
    expect(await packed(page)).toBe(0);
  });

/** Works on the board with the microphone on, and says something before it goes off. */
async function dictate(page: Page, mic: Locator, words: string) {
  await mic.click();
  await voice(page).finish.waitFor();
  await correct(page);
  await say(page, words);
  await voice(page).finish.click();
}
const wordsOf = (turn: any) => turn.timeline.said?.map((w: any) => w.text).join(" ");

test("what was dictated goes with the pictures and when it was said, as far as it is still in the message", async ({ open }) => {
  let refused = 0;
  const { page, ui, db } = await open({ ...start, reply: () => (refused++ ? undefined : [{ type: "error", message: "Not now." }]) });
  await drawing(page).ready();
  await dictate(page, voice(page).mic, "stupid thing this bit here is where I got stuck");
  await expect(ui.message).toHaveValue("stupid thing this bit here is where I got stuck");
  // The draft outlives its box, and so does this.
  await ui.nav.getByRole("link", { name: /^Graph \d/ }).click();
  await ui.graph.waitFor();
  await ui.section("Chats").getByRole("link", { name: "Prime numbers" }).click();
  await ui.message.fill("This bit here is where I got stuck, look:");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(1);
  const [first] = db.turns;
  expect(first).toMatchObject({ text: "This bit here is where I got stuck, look:" });
  expect(wordsOf(first)).toBe("This bit here is where I got stuck,");
  expect(first.moments.filter((m: any) => m.lost)).toHaveLength(1);
  expect(JSON.stringify(first), "what was deleted is never told").not.toContain("stupid");

  // It wasn't taken, and is put right once more.
  await ui.replies.getByText("Not now.").waitFor();
  await page.getByRole("button", { name: "Edit message" }).click();
  await ui.message.press("End");
  await page.keyboard.type(" there");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(2);
  expect(wordsOf(db.turns[1])).toBe(wordsOf(first));
  expect(db.turns[1].moments.filter((m: any) => m.lost)).toHaveLength(1);
  expect(db.turns[1].timeline.changes).toEqual(first.timeline.changes);

  // Most of it is written anew by hand, and what is typed has no pictures.
  await page.getByRole("button", { name: "Stop reply" }).waitFor({ state: "detached" });
  await dictate(page, voice(page).mic, "and what about that one");
  await expect(ui.message).toHaveValue("and what about that one");
  // They are made ready as soon as the words are there.
  await page.waitForTimeout(1500);
  const before = await packed(page);
  await ui.message.fill("And what does it mean?");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(3);
  expect(db.turns[2].timeline.changes.length).toBeGreaterThan(0);
  expect(wordsOf(db.turns[2])).toBeUndefined();
  expect(db.turns[2]).not.toHaveProperty("moments");
  await page.getByRole("button", { name: "Stop reply" }).waitFor({ state: "detached" });
  await correct(page);
  await ui.message.fill("And what about this?");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(4);
  expect(wordsOf(db.turns[3])).toBeUndefined();
  expect(db.turns[3]).not.toHaveProperty("moments");
  await page.waitForTimeout(1000);
  expect(await packed(page)).toBe(before);
});

test("an answer that was dictated has them too", async ({ open }) => {
  const { page, form, submit, answers, db } = await ask(open, { ...heavier, confidence: false }, start);
  await drawing(page).ready();
  await dictate(page, form.getByRole("button", { name: "Dictate" }), "this arrow is the same for both");
  await expect(form.getByRole("textbox")).toHaveValue("this arrow is the same for both");
  await submit.click();
  await expect.poll(() => answers().length).toBe(1);
  expect(answers()[0]).toEqual({ questionId: heavier.id, text: "this arrow is the same for both", dictated: true });
  expect(wordsOf(db.turns[0])).toBe("this arrow is the same for both");
  expect(db.turns[0].moments.filter((m: any) => m.lost)).toHaveLength(1);
});

test("in a chat that nobody speaks in, nothing is painted, and nobody asks whether it may be", async ({ open }) => {
  const { page, ui, db } = await open(start);
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await drawing(page).ready();
  await correct(page);
  const plot = plotting(page);
  await plot.open();
  await plot.type("y=x^2");
  await page.waitForTimeout(1500);
  await page.keyboard.press("Backspace");
  await page.keyboard.type("3");
  await ui.message.fill("Look");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0].timeline.changes.length).toBeGreaterThan(0);
  expect(db.turns[0]).not.toHaveProperty("moments");
  await page.waitForTimeout(1000);
  expect(await packed(page)).toBe(0);
  expect(asked.filter((to) => to.endsWith("/moments"))).toEqual([]);
});

test("nothing is painted for what is typed", async ({ open }) => {
  const { page, ui, db } = await listening(open);
  await correct(page);
  await ui.message.fill("Look");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0].timeline.changes.length).toBeGreaterThan(0);
  expect(db.turns[0]).not.toHaveProperty("moments");
  expect(await packed(page)).toBe(0);
});

test("a message that wasn't taken goes again with its pictures, and without them where they are too much", async ({ open }) => {
  let refused = 0;
  const { page, ui, db } = await listening(open, { reply: () => (refused++ ? undefined : [{ type: "error", message: "Not now." }]), allowErrors: [/413/] });
  await correct(page);
  await say(page, "it pulls that way no this way");
  await ui.replies.getByText("Not now.").waitFor({ timeout: 15_000 });
  await voice(page).stop.click();
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => db.turns.length).toBe(2);
  const [first, second] = db.turns;
  expect(first.moments.length).toBeGreaterThan(0);
  expect(second.moments).toEqual(first.moments);
  expect(second.timeline).toEqual(first.timeline);
  // A proxy on the way that takes less.
  await page.route("**/chat", (route) => (route.request().postDataJSON().moments ? route.fulfill({ status: 413, body: "Too large" }) : route.fallback()));
  await page.getByRole("button", { name: "Stop reply" }).waitFor({ state: "detached" });
  await voice(page).talk.click();
  await voice(page).says("Listening…").waitFor();
  const went = await page.evaluate(() => window.__went.length);
  await correct(page);
  await say(page, "and here it is the same");
  await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(3);
  expect(await page.evaluate(() => window.__went.length)).toBe(went + 2);
  expect(db.turns[2].text).toBe("and here it is the same");
  expect(db.turns[2]).not.toHaveProperty("moments");
});

test("nothing is painted while the pen is down", async ({ open }) => {
  const { page, db, pad } = await listening(open);
  await correct(page);
  const box = (await pad.canvas.boundingBox())!;
  /** A stroke that goes on for so long, with the pictures counted at its end. */
  async function hold(y: number, ms: number) {
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * y);
    await page.mouse.down();
    const before = await packed(page);
    const end = Date.now() + ms;
    for (let i = 0; Date.now() < end; i++) await page.mouse.move(box.x + box.width * (0.2 + (i % 40) / 100), box.y + box.height * (y + (i % 3) / 200));
    return (await packed(page)) - before;
  }
  // Still talking, so the turn isn't over, though no word came for a while.
  await talk(page, true);
  await say(page, "it pulls that way no this way");
  expect(await hold(0.85, 2500), "they had probably finished").toBe(0);
  await page.mouse.up();
  await expect.poll(() => packed(page), "with the pen up it is made ready").toBeGreaterThan(0);
  await talk(page, false);
  await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(1);
  expect(db.turns[0].moments.some((m: any) => m.lost)).toBe(true);
  await voice(page).says("Listening…").waitFor();
  const before = await packed(page);
  await correct(page);
  await say(page, "and the same down here");
  expect(await hold(0.9, 4000), "nor for the message that goes meanwhile").toBe(0);
  expect(db.turns).toHaveLength(2);
  expect(db.turns[1]).not.toHaveProperty("moments");
  await page.mouse.up();
  await page.waitForTimeout(1000);
  expect(await packed(page), "nor after it has gone").toBe(before);
});

test("a message doesn't wait for pictures that don't come", async ({ open }) => {
  const { page, db } = await listening(async (o) => {
    const opened = await open(o);
    opened.db.moments = "off";
    return opened;
  });
  /** From the last word until it is sent. */
  async function sent(n: number) {
    await correct(page);
    const said = await page.evaluate(() => performance.now());
    await say(page, "it pulls that way no this way");
    await expect.poll(() => db.turns.length, { timeout: 15_000 }).toBe(n);
    return (await page.evaluate(() => window.__went.at(-1)!)) - said;
  }
  const without = await sent(1);
  await voice(page).says("Listening…").waitFor();
  await voice(page).stop.click();
  db.moments = "usual";
  await page.evaluate(() => void (window.__stuck = true));
  await voice(page).talk.click();
  await voice(page).says("Listening…").waitFor();
  const stuck = await sent(2);
  expect(await packed(page), "it was begun").toBeGreaterThan(0);
  expect(db.turns[1]).not.toHaveProperty("moments");
  // It waits 250 ms at most (lib/timeline/shoot.test.ts); the rest is the machine's.
  expect(stuck - without).toBeLessThan(600);
});

test("how much goes along is chosen with the keyboard, and stays", async ({ open }) => {
  const { page, db } = await open({ at: "/settings/voice", speech: "ok", allowErrors: [/503/] });
  const choice = page.getByRole("radiogroup", { name: "Pictures while you talk" });
  const level = (name: string) => choice.getByRole("radio", { name });
  await expect(level("Normal")).toBeChecked();
  await expect(choice).toHaveAccessibleDescription(/even if you have erased it since/);
  await page.getByText("Up to 8 small pictures with a message").waitFor();
  await level("Normal").focus();
  // It is chosen while the key is down.
  const right = () => page.keyboard.press("ArrowRight", { delay: 50 });
  await right();
  await expect(level("Detailed")).toBeChecked();
  await page.getByText("Up to 16 pictures with a message").waitFor();
  await expect.poll(() => db.moments).toBe("detailed");
  await right();
  await expect(level("Off")).toBeChecked();
  await page.getByText("No pictures. A short list of what you changed, and when, still goes to the teacher.").waitFor();
  await expect.poll(() => db.moments).toBe("off");
  db.fail["/v2/moments"] = { status: 503, error: "Try again in a moment." };
  await level("A few").click();
  await page.getByText("Couldn’t save the setting. Try again in a moment.").waitFor();
  await expect(level("Off"), "as it is on the server").toBeChecked();
});
