import type { Page } from "@playwright/test";
import { at, expect, noOverflow, quiz, stream, test } from "../support/app";
import { voice } from "../support/controls";
import { heardText, listening, maybe, ramble, running, say, speechCall, tidyRow, tracks, waveHeight } from "../support/speech";

test("recording is a mode of the composer: live words, a real waveform, and Done puts the text in the box", async ({ open }) => {
  const { page, ui, db } = await open({ speech: "ok" });
  const v = voice(page);
  const composer = ui.composer;
  const send = ui.send;
  await v.box.fill("Primes:");
  const before = [await composer.boundingBox(), await send.boundingBox()];
  await v.mic.click();
  await v.words.waitFor();
  await page.getByText("Listening…").waitFor();
  expect([await composer.boundingBox(), await send.boundingBox()], "the composer keeps its size and Send its place").toEqual(
    before,
  );
  await expect(v.words, "the recording has focus").toBeFocused();
  await expect(v.box).not.toBeVisible();
  await expect(page.getByRole("button", { name: "Attach propositions" })).toHaveCount(0);
  // The privacy note has its own place, outside the box.
  const note = page.getByRole("note");
  await expect(note).toHaveText(/Chrome sends the audio to Google/);
  await expect(composer.getByRole("note")).toHaveCount(0);
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(note).toHaveCount(0);
  // Settled words read as text, the unsettled tail is dimmer.
  await say(page, "so um why are there", maybe("infinitely many"));
  expect(await heardText(v.words)).toBe("Primes: so um why are there infinitely many");
  const colour = (el: Element) => getComputedStyle(el).color;
  const [text, tail] = [await v.words.evaluate(colour), await v.unsettled.evaluate(colour)];
  expect(text).not.toBe(tail);
  await expect(v.box, "the draft is untouched while recording").toHaveValue("Primes:");
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: "why are" }),
    "words aren't announced one by one",
  ).toHaveCount(0);
  // The waveform follows the microphone.
  await expect(v.wave).toHaveAttribute("data-source", "level");
  await expect.poll(async () => (await waveHeight(v.wave)) > 10).toBeTruthy();
  expect(await tracks(page)).toEqual(["live"]);
  await expect.poll(async () => /^0:0[1-9]$/.test(await page.getByRole("timer").textContent())).toBeTruthy();
  await tidyRow(v.row);
  // Done: the last words settle and land in the box, unsent.
  await page.evaluate(() => (window.__speechSlow = true));
  await v.done.click();
  await page.getByText("Finishing…").waitFor();
  await say(page, "infinitely many of them");
  await speechCall(page, "end");
  await v.box.waitFor();
  await expect(v.box).toHaveValue("Primes: so um why are there infinitely many of them");
  expect(
    await v.box.evaluate((el: HTMLTextAreaElement) => [el === document.activeElement, el.selectionStart === el.value.length]),
    "ready to edit at the end",
  ).toEqual([true, true]);
  expect(await tracks(page), "the microphone is released").toEqual(["ended"]);
  await expect.poll(async () => (await running(page)) === 0).toBeTruthy();
  expect(db.turns.length, "nothing was sent").toBe(0);
  // The note shows once, even after a reload.
  await page.reload();
  await v.mic.click();
  await page.getByText("Listening. Take your time.").waitFor();
  await expect(page.getByRole("note")).toHaveCount(0);
});

test("cancelling a recording restores the draft exactly, and Undo brings the words back", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok" });
  const v = voice(page);
  const draft = "First line \n  second, with odd  spaces ";
  await v.box.fill(draft);
  await v.mic.click();
  await say(page, "never mind this", maybe("bit"));
  await page.keyboard.press("Escape");
  await v.box.waitFor();
  await expect(v.box).toHaveValue(draft);
  await expect(v.box).toBeFocused();
  await expect.poll(async () => (await running(page)) === 0).toBeTruthy();
  await expect.poll(async () => (await tracks(page)).every((t) => t === "ended")).toBeTruthy();
  await page.getByText("Recording discarded.").first().waitFor();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(v.box).toHaveValue(draft + "never mind this bit");
  // Cancelled before a word was said: nothing to undo. The keyboard starts it.
  await v.box.press("Control+Shift+M");
  await v.words.waitFor();
  await v.cancel.click();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  // The shortcut finishes too, also right after a cancel.
  await v.box.press("Control+Shift+M");
  await listening(page);
  await say(page, "and more");
  await page.keyboard.press("Control+Shift+M");
  await v.box.waitFor();
  await expect(v.box).toHaveValue(draft + "never mind this bit and more");
});

test("Enter or Send sends a recording mid-phrase, and Escape spares the reply", async ({ open }) => {
  const { page, ui, db } = await open({ speech: "ok" });
  const v = voice(page);
  const send = ui.send;
  await v.mic.click();
  await v.words.waitFor();
  await expect(send, "nothing to send yet").toBeDisabled();
  await say(page, "so um why are primes", maybe("infinite"));
  await send.click();
  await ui.replies.getByText("Euclid proved").waitFor();
  expect(db.turns[0].text).toBe("so um why are primes infinite");
  await expect(v.box).toHaveValue("");
  await expect.poll(async () => (await tracks(page)).every((t) => t === "ended")).toBeTruthy();
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  await v.mic.click();
  await say(page, maybe("does the argument give the next prime"));
  await page.keyboard.press("Enter");
  await ui.replies.nth(1).getByText("Not directly").waitFor();
  expect(db.turns[1].text).toBe("does the argument give the next prime");
  // Speaking while a reply streams: Escape ends the recording, not the reply.
  await v.box.fill("A slow question");
  await v.box.press("Enter");
  await ui.stop.waitFor();
  await v.mic.click();
  await say(page, "while it thinks");
  await expect(ui.stop, "no second stop beside the recording").toHaveCount(0);
  await expect(send).toBeDisabled();
  await page.keyboard.press("Escape");
  await ui.stop.waitFor();
  await expect(page.getByText("You stopped this reply.")).toHaveCount(0);
});

test("long pauses are fine: it keeps listening for minutes, and a forgotten microphone keeps its words", async ({ open }) => {
  const { page, ui } = await open({ speech: "quiet-level", clock: "flow" });
  const v = voice(page);
  await v.mic.click();
  await say(page, "hmm let me think");
  await page.clock.runFor(6000);
  await v.quiet.waitFor();
  await expect(v.wave, "no pretend level without a microphone level").toHaveAttribute("data-source", "words");
  await tidyRow(v.row);
  // The browser gives up on silence every few seconds; the recording doesn't.
  for (let i = 0; i < 30; i++) {
    await speechCall(page, "fail", "no-speech");
    await speechCall(page, "end");
    await page.clock.fastForward(8000);
  }
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.getByRole("timer")).toHaveText(/^4:[01]\d$/);
  expect(await running(page)).toBe(1);
  await say(page, "right it's the remainder");
  await expect(v.quiet).toHaveCount(0);
  expect(await heardText(v.words)).toBe("hmm let me think right it's the remainder");
  await page.clock.fastForward(11 * 60_000);
  await page
    .getByRole("alert")
    .filter({
      hasText: "Recording stopped after a long silence. Your words are in the box.",
    })
    .waitFor();
  await expect(v.box).toHaveValue("hmm let me think right it's the remainder");
  await expect.poll(async () => (await running(page)) === 0).toBeTruthy();
});

const alert = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text }).waitFor();
const released = (page: Page) => expect.poll(async () => (await tracks(page)).every((t) => t === "ended")).toBe(true);

test("a blocked microphone says what to do and keeps the draft", async ({ open }) => {
  const { page } = await open({ speech: "denied" });
  const v = voice(page);
  await v.box.fill("Keep me");
  await v.mic.click();
  await alert(page, "Your browser is blocking the microphone. Allow it in the site settings, then try again.");
  await expect(v.box).toHaveValue("Keep me");
  expect(await page.evaluate(() => window.__speech.asked), "a refused microphone isn't asked for again").toBe(0);
  expect(
    await page.evaluate(() => localStorage.getItem("fillament:dictation-notice")),
    "the note waits for a real recording",
  ).toBe(null);
});

test("a dropped connection, leaving the chat and a lost level never lose words", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok" });
  const v = voice(page);
  await v.mic.click();
  await page.getByRole("button", { name: "Got it" }).click();
  await say(page, "the first half of my thought", maybe("is safe"));
  await speechCall(page, "fail", "network");
  await alert(
    page,
    "Couldn’t reach your browser’s speech service. Check your connection, then try again. Your words are in the box.",
  );
  await expect(v.box).toHaveValue("the first half of my thought is safe");
  await released(page);
  await page.getByRole("button", { name: "Keep going" }).click();
  await listening(page);
  await say(page, "and so is the second");
  await v.done.click();
  await expect(v.box).toHaveValue("the first half of my thought is safe and so is the second");
  // Leaving the chat mid-recording keeps the words in its draft.
  await v.mic.click();
  await listening(page);
  await say(page, maybe("plus this"));
  await ui.nav.getByRole("link", { name: /^Sources/ }).click();
  await page.getByRole("region", { name: "Imported files" }).waitFor();
  await ui.nav.getByRole("button", { name: "New chat" }).click();
  await expect(v.box).toHaveValue("the first half of my thought is safe and so is the second plus this");
  await expect.poll(() => running(page)).toBe(0);
  // The level taking the microphone away costs the waveform, not the words.
  await v.mic.click();
  await expect(v.wave).toHaveAttribute("data-source", "level");
  await speechCall(page, "fail", "audio-capture");
  await expect.poll(() => running(page)).toBe(1);
  await released(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await say(page, "still here");
  expect(await heardText(v.words)).toMatch(/still here$/);
  await expect(v.wave).toHaveAttribute("data-source", "words");
});

test("without a microphone level the words still work; without speech recognition there is no mic", async ({ open }) => {
  const { page } = await open({ speech: "no-media" });
  const v = voice(page);
  await v.mic.click();
  await say(page, "words without a level");
  await expect(v.wave).toHaveAttribute("data-source", "words");
  await v.done.click();
  await expect(v.box).toHaveValue("words without a level");
  const none = voice((await open({ speech: "none" })).page);
  await none.box.waitFor();
  await expect(none.mic).toHaveCount(0);
});

test("a long transcript grows the box, follows the newest words and lets you scroll back", async ({ open }) => {
  const { page, ui, db } = await open({
    speech: "ok",
    at: "/c/c_PrimeSeed001",
  });
  const v = voice(page);
  await v.mic.click();
  await page.getByRole("button", { name: "Got it" }).click();
  const words = ramble.split(" ");
  for (let i = 0; i < words.length; i += 12) await say(page, words.slice(i, i + 12).join(" "));
  await say(page, maybe("and that's the whole"));
  const place = () => v.words.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight - el.scrollTop, el.clientHeight]);
  await say(page, ramble + " " + ramble, maybe("and that's the whole"));
  let [top, below, height] = await place();
  expect(top > 0 && below < 2, "the newest words are in view").toBeTruthy();
  expect(height).toBeLessThanOrEqual(860 * 0.4 + 1);
  await v.words.evaluate((el) => (el.scrollTop = 0));
  // Two frames, for the scroll to be noticed.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await say(page, maybe("and that's the whole argument"));
  [top] = await place();
  expect(top, "scrolling back to reread isn't fought").toBe(0);
  await page.keyboard.press("Enter");
  await expect.poll(async () => db.turns.length).toBeTruthy();
  expect(db.turns[0].text.endsWith("and that's the whole argument")).toBeTruthy();
});

for (const width of [320, 390])
  test("recording fits a phone " + width + " px wide", async ({ open }) => {
    const { page, ui } = await open({
      phone: true,
      width,
      speech: "ok",
      clock: "flow",
      at: "/c/c_PrimeSeed001",
    });
    const v = voice(page);
    const send = ui.send;
    await v.mic.waitFor();
    const before = await ui.composer.boundingBox();
    await v.mic.tap();
    await page.getByRole("note").waitFor();
    expect(await ui.composer.boundingBox(), "no jump").toEqual(before);
    await say(page, "so if I multiply them all", maybe("and add one"));
    await tidyRow(v.row);
    await noOverflow(page);
    for (const b of [v.cancel, v.done, send]) {
      const r = await b.boundingBox();
      expect(r.height >= 44 && r.width >= 44, "big enough to tap").toBeTruthy();
    }
    await page.getByRole("button", { name: "Got it" }).tap();
    await page.evaluate(() => window.__speech.streams.forEach((s) => s.getTracks().forEach((t) => (t.enabled = false))));
    await page.clock.runFor(6000);
    await v.quiet.waitFor();
    await tidyRow(v.row);
    await say(page, ramble, maybe("and that's the whole argument"));
    await tidyRow(v.row);
    await noOverflow(page);
    await speechCall(page, "fail", "aborted");
    await page
      .getByRole("alert")
      .filter({
        hasText: "The recording was interrupted. Your words are in the box.",
      })
      .waitFor();
    await noOverflow(page);
  });

test("reduced motion: the waveform is a still meter", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", reducedMotion: "reduce" });
  const v = voice(page);
  await v.mic.click();
  await expect(v.wave).toHaveAttribute("data-source", "level");
  await expect.poll(async () => (await waveHeight(v.wave)) > 10).toBeTruthy();
});

test("in a question card, thinking aloud is the main way to answer, one microphone at a time", async ({ open }) => {
  const { page, ui, db, submit } = await quiz(open, { speech: "ok" });
  const card = voice(page, page.getByRole("form", { name: "Question" }));
  const composer = voice(page);
  await ui.option("its prime factors are new").click();
  const box = await card.mic.boundingBox();
  expect(box.width > 110 && box.height >= 40, "a full button, not a corner icon").toBeTruthy();
  await composer.mic.click();
  await say(page, maybe("skip this"));
  await card.mic.click();
  await listening(page);
  await expect(composer.box, "starting one finishes the other").toHaveValue("skip this");
  await say(page, "um 30031 is 59 times 509 so", maybe("it isn't prime itself"));
  await tidyRow(card.row);
  // Choosing an option mid-thought doesn't end it.
  await ui.option("I don't know").click();
  await ui.option("its prime factors are new").click();
  await say(page, maybe("it isn't prime itself but"));
  // Growing keeps the controls on screen.
  await say(page, ramble, maybe("so B"));
  const [row, view] = [await card.row.boundingBox(), await ui.scroller.boundingBox()];
  expect(row.y + row.height, "Cancel and Done stay in view").toBeLessThanOrEqual(view.y + view.height);
  await submit.click();
  await page.getByText("Right, and your reason holds").waitFor();
  const { answer } = db.turns.at(-1);
  expect(answer.dictated).toBe(true);
  expect(answer.thinking.startsWith("um 30031 is 59 times 509 so") && answer.thinking.endsWith("so B")).toBeTruthy();
  await expect.poll(async () => (await tracks(page)).every((t) => t === "ended")).toBeTruthy();
});

test("a recording goes on while a new chat gets its first reply", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", live: true });
  const v = voice(page);
  await v.box.fill("Why are there infinitely many primes?");
  await v.box.press("Enter");
  await v.mic.click();
  await say(page, "and is there a largest");
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Primes" }, { type: "text", text: "Euclid proved it." });
  await at(page, "/c/c_Live00000001");
  await ui.replies.getByText("Euclid proved it.").waitFor();
  await expect(v.words, "still recording").toBeFocused();
  await say(page, maybe("one"));
  expect(await heardText(v.words)).toBe("and is there a largest one");
});
