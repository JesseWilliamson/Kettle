// How the app looks: every main state, on a desktop and a phone, dark and light.
// Taken from the app as it was on 26 December 2026 (28a2c1d). Update a picture
// only for a change to the design: npm run test:visual -- -u
import type { Locator, Page } from "@playwright/test";
import { scopeOf } from "../../lib/account";
import { account, iso, seed, server, sourceId, written } from "../support/account";
import { expect, go, stream, test as base, type OpenOptions } from "../support/app";
import { reading, voice } from "../support/controls";
import { elevenService } from "../support/elevenlabs";
import { listNote, readingList, rowNote } from "../support/databases";
import { graph } from "../support/graph";
import { grouped } from "../support/groups";
import { drawn, withDiagrams } from "../support/diagram";
import { charted, sketched, withSketches } from "../support/sketch";
import { circle, market, mast } from "../../lib/diagram/examples";
import { frameOf, withPages } from "../support/interactive";
import { herd } from "../../lib/server/interactive/demo";
import { openGraph, type GraphOptions } from "../support/graph-view";
import { claim, id as noteId, known, learning } from "../support/knowledge";
import { cites, question, sources } from "../support/lookups";
import { trigonometry, wide } from "../support/pathway";
import { lines, makePdf } from "../support/pdf";
import { square } from "../support/png";
import { nothing, review } from "../support/review";
import { ask, heavier, limit, openAnswer, pendulum, ramblingAnswer, unknownAnswer } from "../support/questions";
import { readThrough, test as visitor } from "../support/visitor";
import { block, drawing } from "../support/draw";
import { connectPath } from "../../lib/schema/desktop-link";
import { askToSay, early, greeted, learner, longPhrase, longSaid, mismatched, speaking, speakStill, still, teach } from "../support/ear";
import { askToWrite } from "../support/lesson";
import { plotting } from "../support/plot";
import { say } from "../support/speech";
import { checkOf, writes } from "../support/writing";

// A Saturday morning, so "Yesterday" and the dates always read the same.
const now = Date.parse("2026-12-26T10:00:00+11:00");
const real = server.now;
base.beforeAll(() => void (server.now = () => now));
base.afterAll(() => void (server.now = real));

const looks = [
  { look: "desktop-dark", phone: false, theme: "dark" },
  { look: "desktop-light", phone: false, theme: "light" },
  { look: "phone-dark", phone: true, theme: "dark" },
  { look: "phone-light", phone: true, theme: "light" },
] as const;

type Tools = {
  open: (o?: OpenOptions) => ReturnType<any>;
  options: OpenOptions;
  shot: (page: Page, name: string) => Promise<void>;
  phone: boolean;
};
/** Parts of the page that load late are only shown once the clock goes on. */
const shown = (page: Page, what: Locator) =>
  expect(async () => {
    await page.clock.runFor(50);
    expect(await what.isVisible()).toBe(true);
  }).toPass({ timeout: 15_000 });
function state(name: string, run: (t: Tools) => Promise<void>) {
  for (const { look, phone, theme } of looks)
    base(name + ", " + look, async ({ open }) => {
      const options: OpenOptions = {
        phone,
        theme,
        scale: 1,
        clock: "paused",
        now,
        speech: "quiet-level",
        // It has pictures of its own.
        pad: "closed",
      };
      await run({
        open: (o) => open({ ...options, ...o }),
        options,
        phone,
        shot: async (page, picture) => {
          await page.evaluate(() => document.fonts.ready);
          await page.clock.runFor(400);
          // The address agents connect to has this run's port in it.
          for (const address of await page.locator("code").filter({ hasText: "/mcp" }).all())
            await address.evaluate((el) => void (el.textContent = "https://learnbetter.dev/mcp"));
          await expect(page).toHaveScreenshot(`${picture}-${look}.png`);
        },
      });
    });
}

/** Longer than the window. */
const primeLesson = `A **prime** has exactly two divisors: 1 and itself. There is no largest one, and Euclid’s argument for it needs nothing but division.

## The argument

1. Take any finite list of primes $p_1, \\dots, p_n$.
2. Multiply them all and add one: $N = p_1 p_2 \\cdots p_n + 1$.
3. Dividing $N$ by any prime on the list leaves 1, so none of them divides it.

$N$ is greater than 1, so [[n_PrimeFactor1]] applies to it: some prime divides $N$, and that prime isn’t on the list.

## What it doesn’t say

- $N$ needn’t be prime itself. $2 \\cdot 3 \\cdot 5 \\cdot 7 \\cdot 11 \\cdot 13 + 1 = 30031$, which is $59 \\cdot 509$.
- It gives no rule for the next prime. It only promises that there is one.

| List | $N$ | A new prime |
| --- | --- | --- |
| 2, 3 | 7 | 7 |
| 2, 3, 5 | 31 | 31 |
| 3, 5 | 16 | 2 |

So no finite list holds every prime: however far you have counted, there is another one further on.`;

state("start", async ({ open, shot, phone }) => {
  const { page, ui } = await open({ db: { ...seed(), totals: { sent: 1204, answered: 318 } } });
  await page.getByRole("region", { name: "Today’s review" }).waitFor();
  await shot(page, "start");
  const done = await open({ db: { ...seed(), review: review(now, { done: 10 }) } });
  await done.page.getByText("Done for today").last().waitFor();
  await shot(done.page, "start-done");
  const fresh = await open({ db: { ...seed({ empty: true }), review: nothing(now) } });
  await fresh.page.getByText("The days you learned on will be here").waitFor();
  await shot(fresh.page, "start-new");
  if (!phone) return;
  await ui.openMenu.click();
  await ui.menu.getByRole("link", { name: "Prime numbers" }).first().waitFor();
  await shot(page, "menu");
});

state("chat", async ({ open, shot }) => {
  const { page, ui } = await open();
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.send.click();
  await ui.replies.getByText("Euclid proved").waitFor();
  await page.waitForLoadState("networkidle");
  await page.mouse.move(1, 1);
  await shot(page, "chat");
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).waitFor();
  await shot(page, "chat-menu");
});

state("reply on its way", async ({ open, shot }) => {
  const { page, ui } = await open({ live: true });
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.send.click();
  await page.getByText("Thinking").waitFor();
  await shot(page, "thinking");
  await stream(
    page,
    { type: "chat", id: "c_Live00000001", title: "Infinitely many primes" },
    {
      type: "tool",
      name: "search_graph",
      label: "Searched your graph",
      detail: "primes",
    },
    {
      type: "text",
      text: "Euclid proved it by contradiction. Start from a [[n_FiniteList01]], and multiply the primes",
    },
  );
  await page.clock.runFor(100);
  await ui.replies.getByText("Euclid proved").waitFor();
  await shot(page, "streaming");
  await stream(
    page,
    {
      type: "error",
      message: "Replies are busy right now. Try again in a moment.",
    },
    { type: "done", messageId: null },
    null,
  );
  await page.getByRole("button", { name: "Retry" }).waitFor();
  await shot(page, "reply-failed");
});

state("looking something up", async ({ open, shot }) => {
  const { page, ui } = await open({ live: true, at: "/c/c_PrimeSeed001" });
  await ui.message.fill("Which is the largest one we know, and where can I read about it?");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_PrimeSeed001", title: "Prime numbers" }, { type: "lookup", question });
  await page.clock.runFor(1000);
  await page.getByText("Looking it up").waitFor();
  await shot(page, "lookup");
  await stream(page, { type: "lookup", question, sources }, { type: "tool", name: "look_up", label: "Looked it up on the web", detail: question }, { type: "text", text: cites }, { type: "done", messageId: "m_new1", usd: 0.04 }, null);
  await page.clock.runFor(2500);
  await page.getByRole("list", { name: "Sources" }).waitFor();
  await page.mouse.move(1, 1);
  await shot(page, "lookup-sources");
});

state("attaching propositions", async ({ open, shot }) => {
  const { page, ui } = await open();
  await page.getByRole("button", { name: "Attach", exact: true }).click();
  await page.getByRole("option", { name: "Propositions" }).click();
  await page.getByRole("option", { name: "Twin primes" }).waitFor();
  await shot(page, "attach");
  await page.getByRole("option", { name: /Twin primes/ }).click();
  await ui.message.fill("Tell me more");
  await shot(page, "attached");
});

state("attached files", async ({ open, shot }) => {
  const { page, ui } = await open();
  const sheets = [["The river carries sand from the hills", "to the wide flat coast."], ["Every spring the banks move a little", "and the fields are wet."]].map((text) => ({ marks: lines(text, 60, 90) }));
  await page.getByLabel("Files and images", { exact: true }).setInputFiles([
    { name: "A photo of the whiteboard.png", mimeType: "image/png", buffer: square("#cc3311") },
    { name: "Rivers.pdf", mimeType: "application/pdf", buffer: makePdf({ pages: sheets }) },
  ]);
  await expect(async () => {
    await page.clock.runFor(50);
    expect(await ui.composer.getByText("PDF · 2 pages").isVisible()).toBe(true);
  }).toPass({ timeout: 15_000 });
  await ui.message.fill("What do these say?");
  await shot(page, "files");
  await ui.send.click();
  await page.clock.runFor(1000);
  await ui.replies.getByText("Euclid proved").waitFor();
  await page.mouse.move(1, 1);
  await shot(page, "files-sent");
});

state("questions", async ({ open, options, shot }) => {
  const asked = (question: any, more = {}) => ask(open as any, question, { ...options, ...more });
  const choice = await asked(pendulum);
  await shot(choice.page, "question-choice");
  await choice.ui.option("It doubles").click();
  await choice.slider.fill("70");
  await choice.thinking.fill("Because L is under the root");
  await shot(choice.page, "question-filled");
  const open_ = await asked(heavier);
  await open_.submit.click({ force: true });
  await open_.page.getByText("Write, say or draw an answer first.").waitFor();
  await shot(open_.page, "question-open");
  await shot((await asked(limit)).page, "question-maths");
});
/** Opens a sound of the chosen word, and waits until it was heard: its tile shows that it plays. */
async function openSound({ page, card: c }: any, name: RegExp) {
  const tile = c.root.getByRole("list", { name: /^Sounds in/ }).getByRole("button", { name });
  await tile.click();
  await c.root.getByRole("group", { name: /^About/ }).waitFor();
  await page.clock.runFor(100);
  await expect(c.root.locator(".text-brand-ink").and(tile.locator("span"))).toHaveCount(0);
  await page.mouse.move(0, 0);
}
/** Says the phrase of a card, and holds the picture of the recording still. */
async function said({ page, card: c }: any) {
  await c.record.click();
  await speakStill(page, c);
  await page.clock.runFor(1_000);
  await still(page);
}
state("saying a phrase", async ({ open, options, shot }) => {
  const asked = (script?: any, more = {}) => askToSay(open as any, { ...options, ...speaking(script), ...more });
  const short = await asked({ readings: [early(greeted)] });
  await shot(short.page, "say-ask");
  await said(short);
  await shot(short.page, "say-result");
  await short.card.details.click();
  await still(short.page);
  await shot(short.page, "say-details");
  const long = await asked({ readings: [early(longSaid)] }, { phrase: longPhrase });
  await said(long);
  await shot(long.page, "say-long");
  const offline = await asked({ state: { at: "failed", why: "offline" } });
  await said(offline);
  await shot(offline.page, "say-offline");
  const unmatched = await asked({ readings: [mismatched] });
  await said(unmatched);
  await shot(unmatched.page, "say-unmatched");
  const answered = await asked(undefined, { answer: { reading: greeted, tries: 2 } });
  await answered.card.root.page().getByRole("radio").nth(1).check({ force: true });
  await shot(answered.page, "say-answered");
  await shot((await asked(undefined, { answer: {} })).page, "say-not-now");
});
state("the sounds of a word", async ({ open, options, shot }) => {
  // The words lie where the voice is, so that it has a pitch.
  // The card grows while it glides into sight, and where that ends is never quite the same: here it jumps.
  const later = <T extends { start: number; end: number }>(part: T): T => ({ ...part, start: part.start + 0.7, end: part.end + 0.7 });
  const sung = early(greeted);
  const { page, card: c } = await askToSay(open as any, { ...options, ...speaking({ readings: [{ ...sung, words: sung.words.map((w) => ({ ...later(w), sounds: w.sounds.map(later) })) }] }), reducedMotion: "reduce" });
  await said({ page, card: c });
  await openSound({ page, card: c }, /^long a/);
  await shot(page, "say-sound");
  await openSound({ page, card: c }, /^huyền tone/);
  // Their own line is found in what was recorded, which is never quite the same.
  const own = page.locator("[data-own]");
  await expect(own.first()).toBeAttached();
  await own.evaluateAll((all: Element[]) => all.forEach((line, i) => line.setAttribute("d", i ? "" : "M30 62L62 66L94 75L126 82L158 95L188 101")));
  await shot(page, "say-tone");
});
state("phrases in a reply", async ({ open, options, shot }) => {
  const { page, phrase, about, practice: c } = await teach(open as any, { ...options, ...speaking({ readings: [early(greeted)] }) });
  await phrase("xin chào anh").click();
  await about.waitFor();
  await page.clock.runFor(2_000);
  await shot(page, "phrase");
  await about.getByRole("button", { name: "Practise" }).click();
  await c.record.click();
  await speakStill(page, c);
  await page.clock.runFor(1_000);
  await still(page);
  await page.mouse.move(0, 0);
  await shot(page, "phrase-practised");
});

state("writing in a language", async ({ open, options, shot }) => {
  const asked = (task: keyof typeof writes, more = {}) => askToWrite(open as any, task, { ...options, ...more });
  const typing = await asked("translate");
  await typing.field.fill("Tôi uông cà phê sửa");
  await shot(typing.page, "write-translate");
  for (const task of ["gap", "listen", "copy", "own"] as const) await shot((await asked(task)).page, "write-" + task);
  const answered = async (picture: string, task: keyof typeof writes, text: string) =>
    shot((await asked(task, { answer: { text, check: checkOf(writes[task], { text }) } })).page, "write-" + picture);
  await answered("marks", "translate", "Tôi uông cà phê sửa");
  await answered("compare", "translate", "Tôi muốn sữa");
  await answered("right", "understand", "I don't drink water");
  const left = await asked("own");
  await left.field.fill("Buổi sáng tôi uống cà phê.\nMẹ tôi");
  await left.ui.message.fill("How do I say tea?");
  await left.ui.send.click();
  await left.summary.getByText("Not sent").waitFor();
  await shot(left.page, "write-left");
});
state("new words", async ({ open, options, shot }) => {
  const { page } = await askToWrite(open as any, "translate", { ...options, fresh: true });
  await shot(page, "words-new");
  const db: any = learner();
  db.words.vi = Object.entries({ sữa: "milk", cô: "you (a woman)", uống: "to drink", không: "not" }).map(([word, meaning]) => ({ word, meaning, status: word === "sữa" ? "new" : "learning" }));
  const text = 'The word **sữa** is milk, and [cà phê](say:vi "coffee") is coffee. To offer a woman milk, ask “Cô uống sữa không?”\n\n- **không** at the end makes it a question\n- **no**, the rest doesn’t change its place';
  const at = iso(now - 60_000);
  const messages = [{ id: "m_milk1", role: "user", text: "How do I offer milk? And I’d rather learn the southern accent.", at }, { id: "m_milk2", role: "assistant", text, at, usd: 0.01, learning: [{ lang: "vi", did: "changed", accent: "Saigon" }] }];
  db.chats.push({ id: "c_OfferMilk001", title: "Offering milk", createdAt: at, updatedAt: at, messages });
  const reply = await open({ ...speaking(), ...options, db, at: "/c/c_OfferMilk001" });
  await reply.page.getByRole("button", { name: "sữa", exact: true }).click();
  await reply.page.getByRole("dialog").getByRole("button", { name: "I know this" }).waitFor();
  await reply.page.clock.runFor(2_000);
  await shot(reply.page, "words-reply");
});
state("the words of a language", async ({ open, options, shot }) => {
  const { page } = await open({ ...speaking(), ...options, at: "/settings/languages" });
  const card = page.getByRole("region", { name: "Vietnamese", exact: true });
  await card.getByRole("button", { name: "Show your Vietnamese words" }).click();
  const list = card.getByRole("list", { name: "Your Vietnamese words" });
  await list.waitFor();
  await list.evaluate((el: Element) => el.scrollIntoView({ block: "center" }));
  await shot(page, "words-list");
});

state("answered questions", async ({ open, options, shot }) => {
  const asked = (question: any, more = {}) => ask(open as any, question, { ...options, ...more });
  const done = await asked(pendulum, { answer: ramblingAnswer });
  await shot(done.page, "answered");
  await done.summary.getByRole("button", { name: "Show more" }).click();
  await done.summary.getByText("All options").click();
  await shot(done.page, "answered-expanded");
  await shot((await asked(heavier, { answer: openAnswer })).page, "answered-open");
  await shot((await asked(pendulum, { answer: unknownAnswer })).page, "answered-unknown");
  await shot((await asked(pendulum, { typed: "Just show me" })).page, "question-replied");
});

state("drawing", async ({ open, options, shot, phone }) => {
  base.slow();
  const { page, form, submit, slider } = await ask(open as any, block, { ...options, pad: undefined });
  const pad = drawing(page, { touch: phone, paused: true });
  await form.getByText("A drawing would help here.").waitFor();
  if (phone) await form.getByRole("button", { name: "Draw", exact: true }).click();
  // A paused clock has to be moved for the editor to load and to settle.
  const settle = async (ready: () => Promise<void>) =>
    expect(async () => {
      await page.clock.runFor(500);
      await ready();
    }).toPass({ timeout: 20_000 });
  await settle(() => expect(pad.hint).toBeVisible({ timeout: 100 }));
  await pad.still();
  await shot(page, "draw-empty");
  await pad.block();
  await (await pad.options("Colour")).getByRole("button", { name: "Red", exact: true }).last().click();
  await page.mouse.move(1, 1);
  await shot(page, "draw-colours");
  await page.keyboard.press("Escape");
  await pad.stroke([[0.6, 0.5], [0.9, 0.5], [0.85, 0.46]]);
  await pad.stroke([[0.35, 0.5], [0.1, 0.5], [0.15, 0.46]]);
  if (phone) await pad.surface.getByRole("button", { name: "Done", exact: true }).click();
  await settle(() => expect(pad.going.locator("img")).toBeVisible({ timeout: 100 }));
  await slider.fill("70");
  await page.mouse.move(1, 1);
  await shot(page, "draw");
  await pad.going.getByRole("button", { name: "View your drawing" }).click();
  await settle(() => expect(pad.viewer.locator("img")).toBeVisible({ timeout: 100 }));
  await shot(page, "draw-viewer");
  await page.keyboard.press("Escape");
  await submit.click();
  await settle(() => expect(pad.sent.locator("img")).toBeVisible({ timeout: 100 }));
  await page.mouse.move(1, 1);
  await shot(page, "draw-sent");
});

state("plot", async ({ open, shot, phone }) => {
  base.slow();
  const { page } = await open({ at: "/c/c_PrimeSeed001", pad: undefined });
  const plot = plotting(page, { paused: true });
  const settle = async (ready: () => Promise<void>) =>
    expect(async () => {
      await page.clock.runFor(500);
      await ready();
    }).toPass({ timeout: 20_000 });
  await plot.opener.first().click();
  await settle(() => expect(plot.canvas).toBeVisible({ timeout: 100 }));
  await settle(() => expect(plot.surface.locator("math-field")).toBeFocused({ timeout: 100 }));
  await shot(page, "plot-empty");
  await plot.type("y=asin(x)", "x^2/9 + y^2/4=1", "y<x/2 - 3", "(2, 1)");
  await settle(() => expect(plot.button("Add a slider for a")).toBeVisible({ timeout: 100 }));
  await plot.button("Add a slider for a").click();
  if (phone) await plot.button("Hide the keys").click();
  await page.mouse.move(1, 1);
  await settle(() => expect(plot.surface.getByRole("slider", { name: "a" })).toBeVisible({ timeout: 100 }));
  await plot.wait(1500);
  await shot(page, "plot");
  // On a phone only the row in hand has it.
  if (!phone) await plot.row(0).hover();
  await plot.row(0).getByRole("button", { name: "More" }).click();
  await page.mouse.move(1, 1);
  await shot(page, "plot-options");
  await page.keyboard.press("Escape");
  await plot.menu("Clear");
  await plot.surface.locator("math-field").first().click();
  await plot.type("z=sinx cosy");
  await settle(() => expect(plot.button("Show it in 3D")).toBeVisible({ timeout: 100 }));
  await plot.button("Show it in 3D").click();
  await page.mouse.move(1, 1);
  await settle(async () => expect(await plot.blue()).toBeGreaterThan(0.03));
  await plot.wait(1500);
  await shot(page, "plot-space");
});

state("options of a drawing", async ({ open, options, shot, phone }) => {
  const { page, form } = await ask(open as any, block, { ...options, pad: undefined, ...(phone ? {} : { width: 1900 }) });
  const pad = drawing(page, { touch: phone, paused: true });
  await form.getByText("A drawing would help here.").waitFor();
  if (phone) await form.getByRole("button", { name: "Draw", exact: true }).click();
  await expect(async () => {
    await page.clock.runFor(500);
    await expect(pad.hint).toBeVisible({ timeout: 100 });
  }).toPass({ timeout: 20_000 });
  await pad.still();
  await pad.tool("Arrow").click();
  if (phone) await pad.options("Arrow options");
  await page.mouse.move(1, 1);
  await shot(page, "draw-options");
  await page.keyboard.press("Escape");
  await pad.tool("Menu").click();
  await shot(page, "draw-menu");
});

state("dictation", async ({ open, options, shot }) => {
  const card = await ask(open as any, pendulum, options);
  await card.form.getByRole("button", { name: "Dictate" }).click();
  await voice(card.page).finish.waitFor();
  await say(card.page, "the period goes with the root of the length");
  await card.page.locator("[data-scroller]").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await card.page.clock.runFor(1000);
  await shot(card.page, "voice-question");
});
state("conversation", async ({ open, shot }) => {
  const { page, ui } = await open({ at: "/c/c_PrimeSeed001", speech: "no-media" });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await shot(page, "voice-listening");
  await page.evaluate(() => void (window.__speech.pace = 1e6));
  await say(page, "why are there infinitely many primes");
  await page.clock.runFor(3000);
  await ui.replies.getByText("Euclid proved").waitFor();
  await v.says(/^Speaking…/).waitFor();
  await shot(page, "voice-speaking");
  await ui.message.fill("Typed meanwhile");
  await shot(page, "voice-typing");
});
state("reading aloud", async ({ open, shot, phone }) => {
  const db = seed();
  db.chats[0].messages[1].text = primeLesson;
  const { page, ui } = await open({ db, at: "/c/c_PrimeSeed001" });
  await page.evaluate(() => void (window.__speech.pace = 1e6));
  const { read, sounds, pill } = reading(page);
  await read(ui.replies.last()).click();
  await sounds.waitFor();
  await page.mouse.move(1, 1);
  // The formulas' letters can come after the page was scrolled to its end.
  await page.evaluate(() => document.fonts.ready);
  await ui.scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await shot(page, "voice-reading");
  // So that the button is far enough away for a second one.
  if (!phone) await page.setViewportSize({ ...page.viewportSize()!, height: 640 });
  await ui.scroller.evaluate((el) => (el.scrollTop = 0));
  await pill.waitFor();
  await shot(page, "voice-reading-above");
});
state("voice in trouble", async ({ open, shot }) => {
  const { page } = await open({ at: "/c/c_PrimeSeed001", speech: "denied" });
  await voice(page).mic.click();
  await page.getByRole("alert").waitFor();
  await shot(page, "voice-blocked");
});

state("pathway", async ({ open, shot }) => {
  const { page, ui } = await open(trigonometry(wide()));
  const inline = page.getByRole("group", { name: "Map of Trigonometry" });
  await inline.locator(".node").first().waitFor();
  await ui.scroller.evaluate((el) => (el.scrollTop = 0));
  await shot(page, "pathway");
  await page.getByRole("button", { name: /^Open the map of/ }).click();
  const large = page.getByRole("dialog").getByRole("group", { name: "Map of Trigonometry" });
  await large.locator(".node").first().waitFor();
  await shot(page, "pathway-map");
  await large.getByRole("button", { name: /^The unit circle/ }).click();
  await page.getByRole("region", { name: "The unit circle" }).waitFor();
  await shot(page, "pathway-piece");
});

/** 200 propositions in clusters. Half of them were tested. */
function clusters() {
  let s = 7;
  const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
  const words = "energy field proof cell market limit series vector theorem price gene ring".split(" ");
  const names = Array.from({ length: 200 }, (_, i) => {
    const text = [0, 1, 2].map(() => words[Math.floor(rand() * words.length)]).join(" ");
    return text[0].toUpperCase() + text.slice(1) + " " + i;
  });
  const chains = names.slice(8).map((n, i) => {
    const from = names[(i % 8) + 8 * Math.floor((rand() * i) / 8)];
    return rand() < 0.2 && from !== names[i % 8] ? `${from} + ${names[i % 8]} > ${n}` : `${from} > ${n}`;
  });
  const g: any = graph(names, chains);
  g.recall = Object.fromEntries(
    g.nodes.filter(() => rand() < 0.5).map((n: { id: string }) => [n.id, { now: Math.round(rand() * 100) / 100, answers: 1 }]),
  );
  return g;
}
const graphOptions = (o: OpenOptions): GraphOptions => {
  const { speech: _speech, ...rest } = o;
  return {
    ...rest,
    ...(o.phone ? {} : { width: 1360, height: 860 }),
  };
};
state("small graph", async ({ open, options, shot, phone }) => {
  const db = seed();
  const { page, ui, rest, button } = await openGraph(
    open,
    {
      nodes: db.nodes,
      chains: db.chains,
      sources: db.sources,
      chats: db.chats,
    },
    graphOptions(options),
  );
  await rest();
  await shot(page, "graph-small");
  await button("Graph settings").click();
  for (const section of ["Groups", "Display", "Forces"]) {
    const toggle = page.getByRole("button", { name: section, exact: true });
    if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
  }
  await rest();
  await shot(page, "graph-settings");
  await button("Close graph settings").click();
  await go(page, "/graph/n_InfPrimes001");
  await rest();
  await ui.details("Infinitely many primes").waitFor();
  await shot(page, "graph-details");
});
state("200 propositions", async ({ open, options, shot }) => {
  const { page, ui, rest, run } = await openGraph(open, clusters(), graphOptions(options));
  await rest();
  await shot(page, "graph-200");
  await ui.unfoldSearch.click();
  await ui.graphSearch.fill("proof");
  await run(1200);
  await shot(page, "graph-search");
});
state("groups", async ({ open, options, shot }) => {
  const { page, rest, button } = await openGraph(open, grouped(), graphOptions(options));
  await button("Fit graph to view").click();
  await rest();
  await shot(page, "graph-groups");
  await button("Graph settings").click();
  await page.getByRole("button", { name: "Groups", exact: true }).click();
  await rest();
  await shot(page, "graph-groups-settings");
});
state("empty graph", async ({ open, shot }) => {
  const { page } = await open({ db: seed({ empty: true }), at: "/graph" });
  await page.getByText("Your graph is empty").waitFor({ state: "attached" });
  await shot(page, "graph-empty");
});

function fullLibrary() {
  const db = seed();
  const ago = (days: number) => iso(now - days * 86400e3);
  const more = (name: string, status: string, days: number, extra = {}) => {
    const path = "Notes/" + name;
    db.sources.push({ id: sourceId(path), name, path, chars: 5120, importedAt: ago(days), status, ...extra } as any);
  };
  more("Sets.md", "partial", 3, { stats: { propositions: 9, chains: 4, linked: 2 }, error: "Two parts couldn’t be read." });
  more("Rings.md", "extracting", 0.02);
  more("Fields.md", "queued", 0.02);
  more("Scan.txt", "failed", 30, { error: "Nothing in this file could be read." });
  db.notes.push(
    written(),
    written({ id: "note_Seed00000002", title: "", text: "Ask why 1 isn’t prime", updatedAt: ago(0.05) }),
    written({ id: "note_Seed00000003", title: "Reading list", updatedAt: ago(9) }),
  );
  const chat = (n: number, title: string, days: number) =>
    db.chats.push({ id: "c_" + ("Look" + n).padEnd(12, "0"), title, createdAt: ago(days), updatedAt: ago(days), messages: [] } as any);
  chat(1, "Why does the derivative of sin give cos?", 0.1);
  chat(2, "Ohm’s law", 2);
  chat(3, "What makes a proof a proof, and who decides", 5);
  chat(4, "Bayes’ rule", 16);
  return Object.assign(db, { still: true });
}
state("sidebar", async ({ open, shot, phone }) => {
  const { page, ui } = await open({ db: fullLibrary() });
  if (phone) await ui.openMenu.click();
  await ui.section("Notes").getByRole("link", { name: "Rings" }).waitFor();
  await shot(page, "sidebar");
  await ui.section("Recents").getByRole("button", { name: "Recents" }).click();
  await ui.section("Chats").getByRole("button", { name: "Chats", exact: true }).click();
  await page.mouse.move(700, 400);
  await shot(page, "sidebar-folded");
  if (phone) return;
  await go(page, "/library");
  await page.clock.runFor(500); // a view that is still on its way is shown a moment later
  await ui.row("Reading list").waitFor();
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  await page.mouse.move(700, 1);
  await shot(page, "sidebar-hidden");
});
state("agents at work", async ({ open, shot, phone }) => {
  const db = fullLibrary();
  const job = (kind: string, target: string, state: string, error?: string) =>
    ({ id: "job_" + kind, kind, target, state, createdAt: iso(now), updatedAt: iso(now), ...(error ? { error } : {}) }) as any;
  db.jobs = [
    job("chat", "c_Look30000000", "running"),
    job("source", sourceId("Notes/Rings.md"), "running"),
    job("check", sourceId("Notes/Sets.md"), "failed", "The service was busy. Try again later."),
  ];
  const { page, ui } = await open({ db, live: true, at: "/c/c_PrimeSeed001" });
  await ui.message.fill("Can you draw why it works?");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_PrimeSeed001", title: "Prime numbers" }, { type: "diagram" });
  await page.clock.runFor(1000);
  // With the sidebar out of sight a dot tells of them.
  if (!phone) await page.getByRole("button", { name: "Hide sidebar" }).click();
  await page.mouse.move(700, 1);
  await shot(page, "at-work-hidden");
  await page.getByRole("button", { name: phone ? "Open menu" : "Show sidebar" }).click();
  await page.getByRole("listitem").filter({ hasText: "drawing a diagram" }).waitFor();
  await page.mouse.move(700, 1);
  await shot(page, "at-work");
});
state("library", async ({ open, shot }) => {
  const { page } = await open({ db: fullLibrary(), at: "/library" });
  const main = page.getByRole("main");
  await main.getByText("Couldn’t read").waitFor();
  await shot(page, "library");
  await page.getByLabel("Choose files to import").setInputFiles([
    { name: "Alpha.md", mimeType: "text/markdown", buffer: Buffer.from("- Alpha comes first.\n") },
    { name: "photo.png", mimeType: "image/png", buffer: Buffer.from([1]) },
  ]);
  await page.getByRole("heading", { name: "1 file imported" }).waitFor();
  await shot(page, "library-imported");
  const db = fullLibrary();
  db.notes[0].text = "---\ntags: [maths, maths/numbers]\nicon: 🔢\n---\n" + db.notes[0].text;
  const tagged = await open({ db, at: "/library" });
  await tagged.page.getByRole("button", { name: "Filter by tag" }).click();
  await tagged.page.getByRole("button", { name: /^maths ?\d/ }).waitFor();
  await shot(tagged.page, "library-tags");
  const none = await open({ db: seed({ empty: true }), at: "/library" });
  await none.page.getByRole("heading", { name: "Your library is empty" }).waitFor();
  await shot(none.page, "library-empty");
});
state("PDF", async ({ open, shot, phone }) => {
  const prose = ["The river carries sand from the hills to the wide flat coast", "and leaves it there when the water slows near the open sea.", "Every spring the banks move a little and the fields are wet."];
  const sheet = (n: number) => ({ marks: [{ text: "Section " + (n + 1), x: 60, y: 60, size: 16, font: "Test-Bold" }, ...lines(prose, 60, 90)] });
  const pdf = (name: string, buffer: Buffer) => ({ name, mimeType: "application/pdf", buffer });
  const files = (page: Page) => page.getByLabel("Choose files to import");
  let write = () => {};
  const written = new Promise<void>((r) => (write = r));
  const db = fullLibrary();
  const { page } = await open({ db, at: "/library", routes: { "/v2/pdf/page": async (_: any, { letters }: any) => (await written, [200, { text: letters.split("\n\n")[0] + "\n\n$$v = \\frac{Q}{A}$$", done: true }]) } });
  const titles: [string, number][] = [["The shape of a river", 5], ["Sand and stones", 21], ["Deltas", 48], ["What people build on them, and how that ends", 80]];
  await files(page).setInputFiles([pdf("The book of rivers.pdf", makePdf({ pages: Array.from({ length: 90 }, (_, n) => sheet(n)), outline: titles.map(([title, page]) => ({ title, page })) }))]);
  const seen = (what: Locator) => shown(page, what);
  await seen(page.getByRole("dialog"));
  await page.getByRole("checkbox", { name: /Sand and stones/ }).uncheck();
  await page.mouse.move(1, 1);
  await shot(page, "pdf-pages");
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const formula = [..."vQAλ"].map((text, i) => ({ text, x: 200 + i * 14, y: 180, font: "CMMI10" }));
  await files(page).setInputFiles([pdf("Flow.pdf", makePdf({ pages: [sheet(0), { marks: [...lines(prose, 60, 60), ...formula, ...formula.map((m) => ({ ...m, y: 210 })), ...formula.map((m) => ({ ...m, y: 240 }))] }] }))]);
  await seen(page.getByText("Formulas and pictures, 1 of 1"));
  await page.clock.runFor(1000);
  if (phone) await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("listitem").filter({ hasText: "PDF reader" }).waitFor();
  await page.mouse.move(700, 1);
  await shot(page, "pdf-reading");
  write();
  if (phone) await page.keyboard.press("Escape");
  await seen(page.getByRole("heading", { name: "1 file imported" }));
  const flow = page.getByRole("main").getByRole("link", { name: /Flow/ }).first();
  await seen(flow);
  await flow.click();
  await seen(page.locator(".ne .katex").first());
  await page.mouse.move(700, 1);
  await shot(page, "pdf-text");
});
const EVERY = `---
tags: [maths, calculus]
icon: 📐
---

It comes from the *product rule*, read **backwards**. See [[Primes]] and \`code\`, on [[2026-07-28]] with $e^{i\\pi}=-1$ and #analysis.

$$
\\begin{aligned}\\int u\\,dv &= uv - \\int v\\,du \\\\ &= x e^x - e^x\\end{aligned}
$$

## When to use it

- A product of two *kinds* of function
  - and nested
- Another

1. First
2. Second

- [ ] Try it on $x e^x$
- [x] Done already

> [!toggle]- What is folded

> Quoted words.

> [!tip] Remember
> The order matters.

\`\`\`python
def f(x):
    return x * 2  # twice
\`\`\`

| Name | Value |
| --- | ---: |
| $\\pi$ | 3.14 |

> [!columns]
> > [!column]
> > On the left
>
> > [!column]
> > On the right

The end.`;
state("notes", async ({ open, shot }) => {
  const db = fullLibrary();
  const { page, ui } = await open({ db, at: "/note/note_Seed00000001", allowErrors: [/409/] });
  await shown(page, ui.noteText.getByText("atoms"));
  await shot(page, "note");
  Object.assign(db.notes[0], { text: "Changed", rev: 9 });
  await ui.noteText.fill("They are the atoms of arithmetic.");
  await page.clock.runFor(1000);
  await page.getByRole("button", { name: "Keep both" }).waitFor();
  await shot(page, "note-conflict");
  const file = await open({ db: fullLibrary(), at: "/note/" + sourceId("Maths/Primes.md") });
  await shown(file.page, file.page.getByRole("heading", { name: "Euclid’s argument" }));
  await file.page.getByRole("button", { name: "Details" }).click();
  await file.page.getByRole("region", { name: "In your graph" }).waitFor();
  await shot(file.page, "note-imported");
  const blocks = fullLibrary();
  Object.assign(blocks.notes[0], { title: "Integration by parts", text: EVERY });
  const all = await open({ db: blocks, at: "/note/note_Seed00000001" });
  await shown(all.page, all.ui.noteText.locator(".katex-display").first());
  await all.page.mouse.move(700, 1);
  await shot(all.page, "note-blocks");
  await all.ui.noteText.getByText("The end.").scrollIntoViewIfNeeded();
  await all.ui.noteText.getByText("The end.").click();
  await all.page.keyboard.press("End");
  await all.page.keyboard.type(" /");
  await all.page.getByRole("listbox").waitFor();
  await shot(all.page, "note-menu");
  const fresh = await open({ at: "/note" });
  await expect(fresh.ui.noteTitle).toBeFocused();
  await shot(fresh.page, "note-new");
});

state("databases", async ({ open, shot, phone }) => {
  const db = seed();
  db.databases.db_ReadingList1 = readingList("2026-12-26");
  db.notes.push(structuredClone(rowNote), structuredClone(listNote));
  const { page } = await open({ db, at: "/note/" + listNote.id });
  const seen = (what: Locator) =>
    expect(async () => {
      await page.clock.runFor(50);
      expect(await what.isVisible()).toBe(true);
    }).toPass({ timeout: 15_000 });
  await seen(page.getByRole("grid"));
  await shot(page, "database-table");
  for (const [view, name, ready] of [
    ["By status", "board", "Finished"],
    ["To do", "list", "Abstract Algebra"],
    ["Calendar", "calendar", "December 2026"],
    ["Gallery", "gallery", "Chapter 7 proves"],
  ]) {
    await page.getByRole("tab", { name: view }).click();
    await seen(page.getByText(ready).last());
    await page.mouse.move(700, 1);
    await shot(page, "database-" + name);
  }
  await page.getByRole("tab", { name: "To do" }).click();
  await page.getByRole("button", { name: "1 filter" }).click();
  await seen(page.getByRole("button", { name: "Add a filter" }));
  await shot(page, "database-filter");
  await page.keyboard.press("Escape");
  await page.clock.runFor(400);
  await page.getByRole("tab", { name: "To do" }).click();
  await seen(page.getByRole("button", { name: "Delete view" }));
  await shot(page, "database-view");
  await page.keyboard.press("Escape");
  await page.clock.runFor(400);
  await page.locator("[data-row] button").filter({ hasText: "A Friendly" }).first().click();
  await seen(page.getByRole("checkbox", { name: "Owned" }));
  await seen(page.locator(".ne .katex-display"));
  await page.mouse.move(700, 1);
  await shot(page, "database-row");
  if (phone) return;
  await page.getByRole("tab", { name: "Table" }).click();
  await seen(page.getByRole("grid"));
  await page.locator("[data-row] [data-field]").nth(2).click();
  await seen(page.getByRole("option", { name: "Algebra" }));
  await shot(page, "database-options");
});

state("knowledge", async ({ open, options, shot, phone }) => {
  const data = known([
    claim(),
    claim({ id: "cl_2", quote: "They are the **atoms** of arithmetic.", verdict: "unverified", reason: "A figure of speech." }),
    claim({ id: "cl_3", quote: "Only one way", verdict: "holds", reason: "" }),
  ]);
  Object.assign(data.recall, {
    n_InfPrimes001: { now: 0.61, testedAt: iso(now - 9 * 86400e3), last: 3, answers: 1 },
    n_TwinPrimes01: { now: 0.34, testedAt: iso(now - 40 * 86400e3), last: 1, answers: 2 },
  });
  const { page, ui, rest, button } = await openGraph(open, data, { ...options, settings: { notes: true } });
  await rest();
  await shot(page, "graph-notes");
  await button("Graph settings").click();
  await button("Groups").click();
  await page.getByRole("switch", { name: "Colour by recall" }).click();
  await button("Close graph settings").click();
  await rest();
  await shot(page, "graph-recall");
  await go(page, "/graph/n_Factoring001");
  await rest();
  await ui.details("Products of primes").waitFor();
  await shot(page, "graph-disputed");
  await go(page, "/graph/n_PrimeFactor1");
  await rest();
  await ui.details("Every number has a prime factor").getByText("82 % likely to recall").waitFor();
  await shot(page, "graph-tested");
  const note = await open({ db: data, at: "/note/" + noteId });
  await note.page.clock.runFor(500); // the editor may still be on its way
  await note.ui.noteText.locator(".ne-claim").first().click();
  await expect(async () => {
    await note.page.clock.runFor(200);
    expect(await note.page.getByRole("dialog", { name: "Disputed claim" }).isVisible()).toBe(true);
  }).toPass();
  await note.page.mouse.move(700, 1);
  await shot(note.page, "note-claim");
  const chat = await ask(open, pendulum, { db: learning(), answer: { choice: 2, confidence: 80, thinking: "They cancel." } });
  await chat.page.getByRole("list", { name: "In your graph" }).scrollIntoViewIfNeeded();
  await shot(chat.page, "chat-still-to-learn");
});

state("review", async ({ open, shot, phone, options }) => {
  // The ring at every stage: nothing due, none, all but one, and closed.
  for (const [name, more] of Object.entries({ free: { goal: 0, done: 0 }, none: { done: 0 }, almost: { done: 9 }, closed: { done: 10 } })) {
    const db: any = seed();
    db.review = review(now, more);
    const { page, ui } = await open({ db });
    if (phone) await ui.openMenu.click();
    const ring = page.getByRole("button", { name: /^Review:/ });
    await ring.waitFor();
    await page.clock.runFor(400);
    await page.evaluate(() => document.fonts.ready);
    await expect(ring).toHaveScreenshot(`review-ring-${name}-${looks.find((l) => l.phone === phone && l.theme === (options.theme as string))!.look}.png`);
  }
  const { page, ui } = await open();
  if (phone) await ui.openMenu.click();
  await page.getByRole("button", { name: /^Review:/ }).click();
  await page.getByRole("form", { name: "Question" }).waitFor();
  await shot(page, "review-chat");
});

state("settings", async ({ open, shot }) => {
  const { page } = await open({ at: "/settings/account" });
  await page.getByText("ada@example.com").waitFor();
  await shot(page, "settings-account");
  for (const [section, ready] of [
    ["usage", "It includes reading your files"],
    ["notes", "Look claims up on the web"],
    ["agents", "Create token"],
    ["appearance", "Mint"],
  ]) {
    await go(page, "/settings/" + section);
    await (section === "appearance" ? page.getByRole("radio", { name: ready }) : page.getByText(ready).first()).waitFor();
    await shot(page, "settings-" + section);
  }
  const voices = await open({ at: "/settings/voice", service: elevenService() });
  await voices.page.getByText("100 voices").waitFor();
  await shot(voices.page, "settings-voice");
  const db: any = seed();
  db.learning = [{ lang: "vi", accent: "Hanoi", voice: "v_hien" }, { lang: "pt", accent: "Brazilian" }, { lang: "fr" }];
  db.voices.voices.push({ id: "v_hien", name: "Hien", about: "Warm and deep broadcaster · Vietnamese, Northern accent", sample: true, removable: true });
  const languages = await open({ at: "/settings/languages", service: elevenService(), db });
  await languages.page.getByRole("button", { name: "Change the voice for Vietnamese" }).waitFor();
  await shot(languages.page, "settings-languages");
  await languages.page.getByRole("button", { name: "Change the voice for Vietnamese" }).click();
  await languages.page.getByText("2 voices").waitFor();
  await shot(languages.page, "settings-languages-voices");
});

state("account and usage", async ({ open, shot, phone }) => {
  for (const [name, usd] of [
    ["low", 0.05],
    ["high", 4.25],
    ["full", 5],
  ] as const) {
    const { page, ui } = await open({ db: { ...seed(), usd } });
    if (name === "full") await page.getByText("You’ve used this month’s $5.00 AI budget.").waitFor();
    if (phone) await ui.openMenu.click();
    await ui.usage.click();
    await page.getByRole("group", { name: "Usage this month" }).waitFor();
    await shot(page, "usage-" + name);
    if (name !== "low") continue;
    await ui.accountMenu.click();
    await page.getByRole("menuitem", { name: "Sign out" }).waitFor();
    await shot(page, "account-menu");
  }
});

// Outside the app: the system's theme, and nobody signed in.
for (const { look, phone, theme } of looks) {
  const outside = { ...(phone ? { phone } : {}), theme };
  visitor("sign-in, " + look, async ({ visit }) => {
    const { page } = await visit("/auth/login", outside);
    await page.evaluate(() => document.fonts.ready);
    await expect(page).toHaveScreenshot(`sign-in-${look}.png`);
  });
  visitor("connect, " + look, async ({ visit }) => {
    // Someone who is signed in sees the theme that they chose in the app.
    const before = (page: Page) => page.addInitScript(([key, look]) => localStorage.setItem(key, look), [scopeOf(account) + "learnbetter:appearance", JSON.stringify({ theme })]);
    const { page } = await visit(connectPath({ port: 49152, state: "s".repeat(22), challenge: "c".repeat(43), name: "ada-laptop" }), { ...outside, signedIn: true, before });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.getByRole("button", { name: "Connect" })).toBeEnabled();
    await expect(page).toHaveScreenshot(`connect-${look}.png`);
  });
  visitor("home, " + look, async ({ visit }) => {
    const { page } = await visit("/", outside);
    await readThrough(page);
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
    await expect(page).toHaveScreenshot(`home-${look}.png`);
    for (const [name, title] of [
      ["notes", "Your notes know more analysis than you do"],
      ["graph", "Everything rests on something"],
      ["memory", "You will forget it, so it asks again"],
    ]) {
      const part = page.locator("section", { has: page.getByRole("heading", { name: title }) });
      const { height } = (await part.boundingBox())!;
      // Of what is taller than the window, the picture would be taken as if there was no touch screen.
      await page.setViewportSize({ ...page.viewportSize()!, height: Math.ceil(height) });
      await part.evaluate((el) => el.scrollIntoView({ behavior: "instant" }));
      await expect(page).toHaveScreenshot(`home-${name}-${look}.png`);
    }
  });
}

state("interactive page", async ({ open, shot }) => {
  // The page runs on its own time, which the test's clock would stop.
  const { page } = await open({ ...withPages({ title: "Herd immunity", html: herd }), clock: "flow", allowErrors: [/localStorage.*sandboxed/] });
  await frameOf(page);
  await page.getByRole("figure").evaluate((el) => el.scrollIntoView({ block: "center" }));
  await expect(page.frameLocator("iframe").getByText("3 of 400 infected")).toBeVisible();
  await shot(page, "interactive-page");
});

for (const [name, example, picture] of [
  ["diagram", mast, "diagram"],
  ["playable diagram", circle, "diagram-play"],
  ["graph in a diagram", market, "diagram-graph"],
] as const)
  state(name, async ({ open, shot }) => {
    const { page } = await open(withDiagrams(drawn(example)));
    await page.getByRole("figure").evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot(page, picture);
  });

for (const [name, ref, picture] of [
  ["sketch", async () => sketched("triangle"), "sketch"],
  ["graph in a sketch", async () => sketched("market"), "sketch-graph"],
  ["lanes in a sketch", () => charted("lanes"), "sketch-lanes"],
] as const)
  state(name, async ({ open, shot }) => {
    const { page } = await open(withSketches(await ref()));
    await page.locator(".sk-sheet canvas").waitFor();
    await page.getByRole("figure").evaluate((el) => el.scrollIntoView({ block: "center" }));
    await shot(page, picture);
  });
