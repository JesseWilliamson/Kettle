// Voice: one switch that listens all the while, and words that go with the next message.
import type { Page } from "@playwright/test";
import { at, expect, noOverflow, stream, test } from "../support/app";
import { voice } from "../support/controls";
import { ask, heavier, pendulum } from "../support/questions";
import { listening, maybe, ramble, running, say, speechCall, tidyRow, tracks, waveHeight } from "../support/speech";

const released = async (page: Page) => {
  await expect.poll(() => running(page), "nobody listens").toBe(0);
  await expect.poll(async () => (await tracks(page)).every((t) => t === "ended"), "the microphone is released").toBe(true);
};
const alert = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
const spoken = (db: any) => db.turns.map((t: any) => t.spoken);

test("a long session: several messages, two chats, an answer and a streaming reply, nothing lost, repeated or misplaced", async ({
  open,
}) => {
  const { page, ui, db, submit, slider } = await ask(open, pendulum, { speech: "ok" });
  const v = voice(page);
  // Home lists a chat under Recents too.
  const chats = ui.nav.getByRole("region", { name: "Chats" });
  await v.start.click();
  await listening(page);
  await page.getByRole("button", { name: "Got it" }).click();
  // Thinking while choosing. The last words aren't settled yet when it's sent.
  await say(page, "um the period goes with the root");
  await ui.option("It doubles").click();
  await slider.fill("70");
  await say(page, maybe("so it doubles"));
  await submit.click();
  await page.getByText("Right, and your reason holds").waitFor();
  expect(db.turns.at(-1)).toMatchObject({ answer: { choice: 1 }, spoken: "um the period goes with the root so it doubles" });
  expect(db.turns.at(-1).answer).not.toHaveProperty("thinking");
  // They settle now, revised, with more after them: only that is new.
  await say(page, "So it doubles okay", maybe("what about"));
  await expect(v.line).toContainText("okay what about");
  // Silence ends the browser's session. Voice goes on.
  await speechCall(page, "fail", "no-speech");
  await speechCall(page, "end");
  await expect.poll(() => running(page)).toBe(1);
  await say(page, "the mass");
  await ui.message.fill("Does it matter?");
  await ui.message.press("Enter");
  await ui.replies.nth(2).getByText("Not directly").waitFor();
  expect(db.turns.at(-1)).toMatchObject({ text: "Does it matter?", spoken: "okay what about the mass" });
  await expect(v.line).toHaveCount(0);
  // Said during a reply: for the message after it.
  await ui.message.fill("A slow question");
  await ui.message.press("Enter");
  await ui.stop.waitFor();
  expect(db.turns.at(-1).spoken).toBeUndefined();
  await say(page, "while it thinks I wonder", maybe("about air"));
  // In another chat, what follows belongs to that one.
  await chats.getByRole("link", { name: "Prime numbers" }).click();
  await at(page, "/c/c_PrimeSeed001");
  await expect(v.line).toHaveCount(0);
  await say(page, "about air and primes are fun");
  await expect(v.line).toContainText("and primes are fun");
  await expect(v.line).not.toContainText("wonder");
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)).toMatchObject({ chatId: "c_PrimeSeed001", spoken: "and primes are fun" });
  // Other views show that it's on, and keep the words for the last chat.
  await ui.nav.getByRole("link", { name: /^Graph \d/ }).click();
  await ui.graph.waitFor();
  await v.elsewhere.waitFor();
  await say(page, "said over the graph");
  await chats.getByRole("link", { name: "Pendulums" }).click();
  await expect(v.line).toContainText("while it thinks I wonder about air");
  await expect(v.elsewhere, "one switch at a time").toHaveCount(0);
  const sent = db.turns.length;
  await ui.stop.click();
  await page.getByText("You stopped this reply.").waitFor();
  await expect(ui.send).toBeEnabled();
  expect(db.turns.length, "stopping a reply sends nothing").toBe(sent);
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)).toMatchObject({ chatId: "c_Pendulum0001", spoken: "while it thinks I wonder about air" });
  await chats.getByRole("link", { name: "Prime numbers" }).click();
  await expect(v.line).toContainText("said over the graph");
  expect(spoken(db).filter(Boolean)).toHaveLength(4);
  expect(await running(page)).toBe(1);
  await v.stop.click();
  await released(page);
  await expect(v.line, "the words wait on").toContainText("said over the graph");
  // Off is off: a reload doesn't turn it on again.
  await page.reload();
  await v.start.waitFor();
  expect(await page.evaluate(() => window.__speech.starts)).toBe(0);
});

test("turning it on moves nothing, and typing goes on", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", at: "/c/c_PrimeSeed001" });
  const v = voice(page);
  await ui.message.fill("Primes:");
  const places = async () => [await ui.composer.boundingBox(), await v.row.boundingBox(), await ui.replies.last().boundingBox()];
  const before = await places();
  expect(before[1].y, "the row is under the box").toBeGreaterThanOrEqual(before[0].y + before[0].height);
  await v.start.click();
  await listening(page);
  await expect(page.getByRole("note")).toContainText("your browser may send everything it hears");
  await page.getByRole("button", { name: "Got it" }).click();
  await say(page, "so why are there", maybe("infinitely many"));
  await expect(v.unsettled).toHaveText("infinitely many");
  await expect(v.line, "it says what will be sent").toContainText("so why are there infinitely many");
  expect((await places()).slice(0, 2)).toEqual(before.slice(0, 2));
  await ui.message.click();
  await ui.message.press("End");
  await ui.message.pressSequentially(" hello");
  await say(page, "infinitely many of them");
  await expect(ui.message).toHaveValue("Primes: hello");
  await expect(ui.message).toBeFocused();
  await expect(v.wave).toHaveAttribute("data-source", "level");
  await expect.poll(async () => (await waveHeight(v.wave)) > 8).toBe(true);
  await tidyRow(v.row);
  await page.keyboard.press("Escape");
  await expect(v.line, "Escape discards nothing").toContainText("of them");
  await v.stop.click();
  await released(page);
  expect((await places()).slice(0, 2)).toEqual(before.slice(0, 2));
  // The note shows once.
  await page.reload();
  await v.start.click();
  await listening(page);
  await expect(page.getByRole("note")).toHaveCount(0);
});

test("everything said can be read, edited, cleared and brought back while words keep coming", async ({ open }) => {
  const { page, ui, db } = await open({ speech: "ok", at: "/c/c_PrimeSeed001" });
  const v = voice(page);
  await v.start.click();
  await listening(page);
  await page.getByRole("button", { name: "Got it" }).click();
  await say(page, "um the product plus one", maybe("is not"));
  await v.line.click();
  await expect(v.words).toHaveValue("um the product plus one");
  await v.words.press("Home");
  for (let i = 0; i < 3; i++) await page.keyboard.press("Delete");
  await say(page, "is not always prime");
  await expect(v.words).toHaveValue("the product plus one is not always prime");
  expect(await v.words.evaluate((el: HTMLTextAreaElement) => el.selectionStart), "the caret stays").toBe(0);
  await v.panel.getByRole("button", { name: "Clear" }).click();
  await expect(v.words).toHaveValue("");
  await say(page, "or so");
  await v.panel.getByRole("button", { name: "Undo" }).click();
  await expect(v.words).toHaveValue("the product plus one is not always prime or so");
  await page.keyboard.press("Escape");
  await expect(v.panel).toHaveCount(0);
  expect(await running(page)).toBe(1);
  await ui.send.click();
  await expect.poll(() => db.turns.at(-1)?.spoken).toBe("the product plus one is not always prime or so");
  // In the history it's a part of its own.
  await expect(v.aloud).toHaveAttribute("aria-expanded", "false");
  await v.aloud.click();
  await expect(v.aloud).toHaveAttribute("aria-expanded", "true");
  await page.reload();
  await expect(v.aloud, "stored with the message").toContainText("the product plus one");
});

test("speech that wasn't taken waits for the next try; taken speech doesn't repeat", async ({ open }) => {
  const { page, ui, db } = await open({ speech: "ok", at: "/c/c_PrimeSeed001" });
  const v = voice(page);
  await v.start.click();
  await listening(page);
  await say(page, "does it hold");
  await page.route("**/chat", (route) =>
    route.fulfill({ contentType: "application/x-ndjson", body: '{"type":"error","message":"Replies are busy right now."}\n' }),
  );
  const count = await ui.replies.count();
  await ui.send.click();
  await alert(page, "Replies are busy right now.").waitFor();
  await expect(v.line).toContainText("does it hold");
  await expect(ui.replies, "no empty message stays").toHaveCount(count);
  await expect(v.aloud).toHaveCount(0);
  // With typed text the message stays, to try again with the words.
  await ui.message.fill("Hm?");
  await ui.message.press("Enter");
  await page.getByRole("button", { name: "Retry" }).waitFor();
  await say(page, "or not");
  await page.unroute("**/chat");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => db.turns.at(-1)).toMatchObject({ text: "Hm?", spoken: "does it hold or not" });
  await expect(v.line).toHaveCount(0);
});

test("said while a new chat gets its first reply, it goes to that chat", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", live: true });
  const v = voice(page);
  await ui.message.fill("Why are there infinitely many primes?");
  await ui.message.press("Enter");
  await v.start.click();
  await listening(page);
  await say(page, "and is there a largest");
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Primes" }, { type: "text", text: "Euclid proved it." });
  await at(page, "/c/c_Live00000001");
  await ui.replies.getByText("Euclid proved it.").waitFor();
  await say(page, maybe("one"));
  await expect(v.line).toContainText("and is there a largest one");
});

test("the keyboard turns it on and off anywhere", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", at: "/graph" });
  const v = voice(page);
  await ui.graph.waitFor();
  await page.keyboard.press("Control+Shift+M");
  await v.elsewhere.waitFor();
  await expect.poll(() => running(page)).toBe(1);
  await page.keyboard.press("Control+Shift+M");
  await expect(v.elsewhere).toHaveCount(0);
  await released(page);
  await page.keyboard.press("Control+Shift+M");
  await v.elsewhere.click();
  await released(page);
});

test("signing out turns it off", async ({ open }) => {
  const { page } = await open({ speech: "ok" });
  const v = voice(page);
  await v.start.click();
  await listening(page);
  await page.evaluate(() => window.dispatchEvent(new Event("fillament:signed-out")));
  await released(page);
});

test("a second tab takes the microphone over", async ({ open }) => {
  const { page } = await open({ speech: "ok" });
  const v = voice(page);
  await v.start.click();
  await listening(page);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await voice(other).start.click();
  await alert(page, "Voice is on in another Fillament tab now").waitFor();
  await released(page);
  await expect.poll(() => running(other)).toBe(1);
});

test("a blocked microphone says what to do", async ({ open }) => {
  const { page, ui } = await open({ speech: "denied" });
  const v = voice(page);
  await ui.message.fill("Keep me");
  await v.start.click();
  await alert(page, "Your browser is blocking the microphone. Allow it in the site settings, then try again.").waitFor();
  await v.start.waitFor();
  await expect(ui.message).toHaveValue("Keep me");
  expect(await page.evaluate(() => window.__speech.asked), "a refused microphone isn't asked for again").toBe(0);
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a lost connection pauses it and keeps the words; it goes on by itself", async ({ open }) => {
  const { page } = await open({ speech: "ok" });
  const v = voice(page);
  await v.start.click();
  await listening(page);
  await say(page, "the first half", maybe("is safe"));
  await speechCall(page, "fail", "network");
  const paused = page.getByRole("status").filter({ hasText: "Can’t reach your browser’s speech service." });
  await paused.waitFor();
  await v.row.getByText("Paused").waitFor();
  await expect(v.stop, "it can still be turned off").toBeVisible();
  await listening(page);
  await expect(paused).toHaveCount(0);
  await say(page, "and so is the second");
  await expect(v.line).toContainText("the first half is safe and so is the second");
  // The level taking the microphone away costs the picture, not the words.
  await expect(v.wave).toHaveAttribute("data-source", "level");
  await speechCall(page, "fail", "audio-capture");
  await expect(v.wave).toHaveAttribute("data-source", "words");
  await expect.poll(() => running(page)).toBe(1);
});

test("without a level the words still work; without speech recognition there is no switch", async ({ open }) => {
  const { page } = await open({ speech: "no-media" });
  const v = voice(page);
  await v.start.click();
  await listening(page);
  await say(page, "words without a level");
  await expect(v.wave).toHaveAttribute("data-source", "words");
  await expect(v.line).toContainText("words without a level");
  const none = await open({ speech: "none" });
  await none.ui.message.waitFor();
  await expect(none.page.getByRole("button", { name: "Think aloud" })).toHaveCount(0);
  await none.ui.message.press("Control+Shift+M");
  await expect(none.page.getByRole("button", { name: "Stop listening" })).toHaveCount(0);
});

for (const width of [320, 390])
  test("voice fits a phone " + width + " px wide", async ({ open }) => {
    const { page, ui } = await open({ phone: true, width, speech: "ok", at: "/c/c_PrimeSeed001" });
    const v = voice(page);
    await v.start.waitFor();
    const before = await ui.composer.boundingBox();
    await v.start.tap();
    await listening(page);
    expect(await ui.composer.boundingBox(), "no jump").toEqual(before);
    await noOverflow(page);
    await page.getByRole("button", { name: "Got it" }).tap();
    await say(page, ramble, maybe("and that's the whole argument"));
    await tidyRow(v.row);
    await noOverflow(page);
    const stop = await v.stop.boundingBox();
    expect(stop.height).toBeGreaterThanOrEqual(44);
    expect((await v.wave.boundingBox()).width).toBeGreaterThan(100);
    await v.line.tap();
    await v.words.waitFor();
    await expect(v.words, "no keyboard jumps up").not.toBeFocused();
    await noOverflow(page);
    await page.keyboard.press("Escape");
    await ui.openMenu.click();
    await ui.menu.getByRole("link", { name: /^Graph \d/ }).click();
    await v.elsewhere.waitFor();
    await noOverflow(page);
    const search = await page.getByRole("combobox", { name: "Search propositions" }).boundingBox();
    expect(search.x + search.width, "the search still fits").toBeLessThanOrEqual(width);
  });

test("a phone that hides the page pauses it, and it goes on when you're back", async ({ open }) => {
  const { page } = await open({ phone: true, speech: "quiet-level", at: "/c/c_PrimeSeed001" });
  const v = voice(page);
  await v.start.tap();
  await listening(page);
  await say(page, "before the call");
  const show = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await show(true);
  await v.row.getByText("Paused").waitFor();
  await released(page);
  await show(false);
  await listening(page);
  await say(page, "and after it");
  await expect(v.line).toContainText("before the call and after it");
});

test("reduced motion: the waveform is a still meter", async ({ open }) => {
  const { page } = await open({ speech: "ok", reducedMotion: "reduce" });
  const v = voice(page);
  await v.start.click();
  await expect(v.wave).toHaveAttribute("data-source", "level");
  await expect.poll(async () => (await waveHeight(v.wave)) > 8).toBe(true);
});

test("in a question card, Think aloud turns on the same switch and speech alone answers", async ({ open }) => {
  const { page, form, summary, submit, db, slider } = await ask(open, heavier, { speech: "ok" });
  const v = voice(page);
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  const before = await form.boundingBox();
  await form.getByRole("button", { name: "Think aloud" }).click();
  await listening(page);
  await v.stop.waitFor();
  await form.getByText("Think aloud. What you say goes with your answer.").waitFor();
  expect((await form.boundingBox()).height, "the card keeps its size").toBe(before.height);
  await say(page, maybe("uh the mass cancels out"));
  await slider.fill("60");
  await expect(submit).not.toHaveAttribute("aria-disabled", "true");
  await submit.click();
  await expect(summary.getByText("Said aloud")).toBeVisible();
  await expect(summary).toContainText("uh the mass cancels out");
  expect(db.turns.at(-1)).toMatchObject({ answer: { questionId: heavier.id, confidence: 60 }, spoken: "uh the mass cancels out" });
  expect(db.turns.at(-1).answer).not.toHaveProperty("text");
  expect(await running(page), "still on").toBe(1);
});

test("an answer that wasn't taken keeps its speech for the next try", async ({ open }) => {
  const { page, submit, ui, db, slider } = await ask(open, pendulum, { speech: "ok" });
  const v = voice(page);
  await v.start.click();
  await listening(page);
  await ui.option("It doubles").click();
  await slider.fill("70");
  await say(page, "it doubles because root four");
  db.answerMode = "limit";
  await submit.click();
  await page.getByText("The monthly AI budget is used up.").first().waitFor();
  await expect(v.line).toContainText("it doubles because root four");
  await submit.click();
  await page.getByText("Right, and your reason holds").waitFor();
  expect(spoken(db)).toEqual(["it doubles because root four", "it doubles because root four"]);
  await expect(v.line).toHaveCount(0);
});
