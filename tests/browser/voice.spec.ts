// Dictation: a microphone in each text box, whose words are read and edited
// before anything is sent. Conversations are in conversation.spec.ts.
import type { Page } from "@playwright/test";
import { seed } from "../support/account";
import { learner, teach } from "../support/ear";
import { elevenService } from "../support/elevenlabs";
import { at, expect, noOverflow, test } from "../support/app";
import { voice } from "../support/controls";
import { ask, heavier, pendulum } from "../support/questions";
import { maybe, running, say, speechCall, talk, tracks, waveHeight } from "../support/speech";

const released = async (page: Page) => {
  await expect.poll(() => running(page), "nobody listens").toBe(0);
  await expect.poll(async () => (await tracks(page)).every((t: string) => t === "ended"), "the microphone is released").toBe(true);
};
const alert = (page: Page, text: string) => page.getByRole("alert").filter({ hasText: text });
const primes = { at: "/c/c_PrimeSeed001" };

test("words go in at the caret to be edited, nothing is sent, and nothing moves", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "ok" });
  const v = voice(page);
  await ui.message.fill("So why  exactly?");
  await ui.message.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(7, 7));
  const places = async () => [await ui.composer.boundingBox(), await ui.replies.last().boundingBox()];
  const before = await places();
  await v.mic.click();
  await v.finish.waitFor();
  await expect(v.wave).toHaveAttribute("data-source", "level");
  await expect(ui.send, "the message can't go off by accident").toHaveCount(0);
  expect((await places())[0]).toEqual(before[0]);
  await talk(page, true);
  await expect.poll(async () => (await waveHeight(v.wave)) > 8).toBe(true);
  await say(page, "are there", maybe("infinitely"));
  await expect(ui.message, "not before it's finished").toHaveValue("So why  exactly?");
  await say(page, "infinitely many");
  await v.finish.click();
  await expect(ui.message).toHaveValue("So why are there infinitely many exactly?");
  await expect(ui.message).toBeFocused();
  expect(await ui.message.evaluate((el: HTMLTextAreaElement) => el.selectionStart), "the caret is after the words").toBe(32);
  await released(page);
  expect(await places()).toEqual(before);
  expect(db.turns).toEqual([]);
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0]).toEqual({ chatId: "c_PrimeSeed001", text: "So why are there infinitely many exactly?", attachments: [] });
});

test("the keyboard starts, finishes and cancels it", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "ok" });
  const v = voice(page);
  await page.keyboard.press("Control+Shift+M");
  await v.finish.waitFor();
  await say(page, "first");
  await page.keyboard.press("Control+Shift+M");
  await expect(ui.message).toHaveValue("first");
  await ui.message.press("Control+Shift+M");
  await v.finish.waitFor();
  await say(page, "second");
  await page.keyboard.press("Enter");
  await expect(ui.message).toHaveValue("first second");
  await ui.message.press("Control+Shift+M");
  await v.finish.waitFor();
  await say(page, "never");
  await page.keyboard.press("Escape");
  await expect(v.mic).toBeVisible();
  await released(page);
  await expect(ui.message).toHaveValue("first second");
  await v.mic.click();
  await v.finish.waitFor();
  await v.cancel.click();
  await released(page);
  expect(db.turns).toEqual([]);
});

test("a question card has the same microphone for its own box", async ({ open }) => {
  const { page, form, submit, ui, db, slider, thinking } = await ask(open, pendulum, { speech: "ok" });
  const v = voice(page);
  const before = await form.boundingBox();
  await form.getByRole("button", { name: "Dictate" }).click();
  await v.finish.waitFor();
  expect((await form.boundingBox())!.height, "the card keeps its size").toBe(before!.height);
  await say(page, "the period goes with the root");
  await ui.option("It doubles").click();
  await slider.fill("70");
  await expect(thinking, "not before it's finished").toHaveValue("");
  // One press ends the dictation and sends the answer with it.
  await submit.click();
  await page.getByText("Right, and your reason holds").waitFor();
  expect(db.turns.at(-1)).toMatchObject({ answer: { choice: 1, thinking: "the period goes with the root", dictated: true } });
  expect(db.turns.at(-1)).not.toHaveProperty("spoken");
});

test("an open question can be answered by dictating", async ({ open }) => {
  const { page, form, submit, db, slider } = await ask(open, heavier, { speech: "ok" });
  await form.getByRole("textbox").click();
  await page.keyboard.press("Control+Shift+M");
  await voice(page).finish.waitFor();
  await say(page, "the mass cancels out");
  await page.keyboard.press("Enter");
  await expect(form.getByRole("textbox")).toHaveValue("the mass cancels out");
  await slider.fill("60");
  await submit.click();
  await expect.poll(() => db.turns.at(-1)?.answer).toMatchObject({ text: "the mass cancels out", dictated: true });
});

test("leaving the chat writes down what was said, in that chat", async ({ open }) => {
  const { page, ui } = await open({ ...primes, speech: "ok" });
  const v = voice(page);
  await v.mic.click();
  await v.finish.waitFor();
  await say(page, "keep this");
  await ui.nav.getByRole("link", { name: /^Graph \d/ }).click();
  await ui.graph.waitFor();
  await released(page);
  await ui.section("Chats").getByRole("link", { name: "Prime numbers" }).click();
  await expect(ui.message).toHaveValue("keep this");
});

test("a blocked microphone says what to do, and a missing one too", async ({ open }) => {
  const { page, ui } = await open({ speech: "denied" });
  await ui.message.fill("Keep me");
  await voice(page).mic.click();
  await alert(page, "Your browser is blocking the microphone. Allow it in the site settings, then try again.").waitFor();
  await expect(voice(page).mic).toBeEnabled();
  await expect(ui.message).toHaveValue("Keep me");
  await page.getByRole("button", { name: "Dismiss", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  const without = await open({ speech: "no-device" });
  await voice(without.page).mic.click();
  await alert(without.page, "No microphone found.").waitFor();
});

test("without a level the words still work; without any recognition there is no voice", async ({ open }) => {
  const { page, ui } = await open({ speech: "no-media" });
  const v = voice(page);
  await v.mic.click();
  await v.finish.waitFor();
  await expect(v.wave).toHaveAttribute("data-source", "words");
  await say(page, "words without a level");
  await v.finish.click();
  await expect(ui.message).toHaveValue("words without a level");
  await v.mic.click();
  await v.finish.click();
  await page.getByRole("status").filter({ hasText: "No words were heard." }).waitFor();
  const none = await open({ speech: "none" });
  await expect(none.ui.send, "Send is where it was").toBeDisabled();
  await expect(voice(none.page).mic).toHaveCount(0);
  await expect(voice(none.page).talk).toHaveCount(0);
  await none.ui.message.press("Control+Shift+M");
  await expect(voice(none.page).finish).toHaveCount(0);
});

test("a browser that recognises speech but has no voices can only dictate", async ({ open }) => {
  const { page, ui } = await open({
    speech: "ok",
    init: () => {
      Object.defineProperty(window, "SpeechSynthesisUtterance", { value: undefined });
      delete (window as any).speechSynthesis;
      delete (Window.prototype as any).speechSynthesis;
      delete (window as any).SpeechSynthesisUtterance;
    },
  });
  await expect(voice(page).mic).toBeVisible();
  await expect(voice(page).talk).toHaveCount(0);
  await expect(ui.send).toBeDisabled();
});

test("a second tab takes the microphone over, and what was said here is written down", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok" });
  await voice(page).mic.click();
  await voice(page).finish.waitFor();
  await say(page, "in the first tab");
  const other = await page.context().newPage();
  await other.goto(page.url());
  await voice(other).mic.click();
  await page.getByText("Voice is on in another Learnbetter tab now").waitFor();
  await expect(ui.message).toHaveValue("in the first tab");
  await released(page);
  await expect.poll(() => running(other)).toBe(1);
});

test("signing out throws it away", async ({ open }) => {
  const { page } = await open({ speech: "ok" });
  await voice(page).mic.click();
  await voice(page).finish.waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("learnbetter:signed-out")));
  await released(page);
});

test("what a microphone that was left on had heard still shows in older chats", async ({ open }) => {
  const db = seed();
  db.chats[0].messages[0].spoken = "um the product plus one is not always prime";
  const { page } = await open({ ...primes, db, speech: "ok" });
  const v = voice(page);
  await expect(v.aloud).toHaveAttribute("aria-expanded", "false");
  await v.aloud.click();
  await expect(v.aloud).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByText("um the product plus one is not always prime").last()).toBeVisible();
});

// Phones ---------------------------------------------------------------------------------
for (const width of [320, 390])
  test("dictation fits a phone " + width + " px wide and brings up no keyboard", async ({ open }) => {
    const { page, ui } = await open({ ...primes, phone: true, width, speech: "ok" });
    const v = voice(page);
    const before = await ui.composer.boundingBox();
    for (const target of [v.mic, v.talk]) {
      const box = (await target.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    }
    await v.mic.tap();
    await v.finish.waitFor();
    await expect(v.wave).toBeVisible();
    expect(await ui.composer.boundingBox(), "no jump").toEqual(before);
    for (const target of [v.cancel, v.finish]) {
      const box = (await target.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await noOverflow(page);
    await say(page, "said on a phone");
    await v.finish.tap();
    await expect(ui.message).toHaveValue("said on a phone");
    await expect(ui.message).not.toBeFocused();
    await noOverflow(page);
  });

test("a phone that hides the page finishes it", async ({ open }) => {
  const { page, ui } = await open({ ...primes, phone: true, speech: "ok" });
  await voice(page).mic.tap();
  await voice(page).finish.waitFor();
  await say(page, "before the call");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(ui.message).toHaveValue("before the call");
  await released(page);
});

test("a lost connection writes down what was heard and says so", async ({ open }) => {
  const { page, ui } = await open({ ...primes, speech: "ok" });
  await voice(page).mic.click();
  await voice(page).finish.waitFor();
  await say(page, "the first half", maybe("is safe"));
  await expect(async () => {
    await speechCall(page, "fail", "network");
    await speechCall(page, "end");
    await expect(alert(page, "Couldn’t reach your browser’s speech service.")).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 20_000 });
  await expect(ui.message).toHaveValue("the first half is safe");
  await at(page, "/c/c_PrimeSeed001");
});

// With ElevenLabs (a scripted one; the rules of the protocol are tested in
// lib/voice/elevenlabs-speech.test.ts) ------------------------------------------------
test("a service of ours: words show quietly while they are said, then go in the box", async ({ open }) => {
  const service = elevenService({ sentences: ["the period goes with the root of the length"] });
  const { page, ui, db } = await open({ ...primes, speech: "ok", service });
  const v = voice(page);
  const before = await ui.composer.boundingBox();
  await v.mic.click();
  await v.finish.waitFor();
  await expect(page.getByRole("note"), "nothing to click away").toHaveCount(0);
  expect(await page.evaluate(() => window.__speech.starts), "the browser's own isn't used").toBe(0);
  await talk(page, true);
  const row = page.getByRole("group", { name: "Dictation" });
  await expect(row).toContainText("the period goes");
  await expect(ui.message, "they may still change").toHaveValue("");
  await expect(row).toContainText("the root of the length");
  expect(await ui.composer.boundingBox(), "nothing jumps").toEqual(before);
  await expect.poll(async () => (await waveHeight(v.wave)) > 8).toBe(true);
  await talk(page, false);
  await v.finish.click();
  await expect(ui.message).toHaveValue("the period goes with the root of the length");
  await released(page);
  expect(service.state).toMatchObject({ broken: [], open: 0, passes: 1 });
  expect(db.voiceUsed, "said with the next pass, or later").toEqual({});
  await v.mic.click();
  await expect.poll(() => service.state.connections.length).toBe(2);
  expect(db.voiceUsed["id-1"]).toBeCloseTo(service.state.amounts["id-1"], 5);
  await v.cancel.click();
  expect(service.state.connections[0]).toMatchObject({ commit_strategy: "manual", language_code: "en" });
  expect(service.state.terms[0], "of this chat").toEqual(["Euclid", "Prime"]);
  expect(db.turns).toEqual([]);
});

test("in a chat about a language they learn, dictation hears that too, and nowhere else", async ({ open }) => {
  const service = elevenService({ sentences: ["what does xin chào mean", "it is a greeting", "a prime"] });
  const { page, ui } = await teach(open, { service, db: learner() });
  const v = voice(page);
  const dictate = async (words: string) => {
    await v.finish.waitFor();
    await talk(page, true);
    await page.getByRole("group", { name: "Dictation" }).getByText(words).waitFor();
    await talk(page, false);
    await v.finish.click();
  };
  await v.mic.click();
  await dictate("what does xin chào mean");
  await expect(ui.message).toHaveValue("what does xin chào mean");
  expect(service.state.connections[0]).toMatchObject({ language_code: "en" });
  expect(service.state.others, "French is in that chat too, but they don't learn it").toEqual([["vi"]]);
  await ui.message.fill("");
  await ui.section("Chats").getByRole("link", { name: "Prime numbers" }).click();
  await v.mic.click();
  await dictate("it is a greeting");
  await expect.poll(() => service.state.others).toEqual([["vi"], []]);
  expect(service.state.broken).toEqual([]);
});

test("the service's connection ends with dictation: cancelled, left or closed", async ({ open }) => {
  const service = elevenService({ sentences: ["one", "two", "three"] });
  const { page, ui, db } = await open({ ...primes, speech: "ok", service });
  const v = voice(page);
  const start = async (n: number) => {
    await v.mic.click();
    await expect.poll(() => service.state.connections.length).toBe(n);
    await v.finish.waitFor();
  };
  await start(1);
  await v.cancel.click();
  await expect.poll(() => service.state.open).toBe(0);
  await start(2);
  await talk(page, true);
  await expect(page.getByRole("group", { name: "Dictation" })).toContainText("two");
  await ui.nav.getByRole("link", { name: /^Graph \d/ }).click();
  await ui.graph.waitFor();
  await expect.poll(() => service.state.open).toBe(0);
  await ui.section("Chats").getByRole("link", { name: "Prime numbers" }).click();
  await expect(ui.message).toHaveValue("two");
  await start(3);
  // Some requests of a page that is going away pass Playwright by, so the page notes them.
  await page.evaluate(() => {
    const { fetch } = window;
    window.fetch = (url, init) => (init?.keepalive && localStorage.setItem("test-left", url + " " + init.body), fetch(url, init));
  });
  const { origin } = new URL(page.url());
  await page.goto("about:blank");
  await expect.poll(() => service.state.open).toBe(0);
  expect(service.state.broken).toEqual([]);
  expect(Object.keys(db.voiceUsed)).toEqual(expect.arrayContaining(["id-1", "id-2"]));
  await page.goto(origin + "/icon.svg");
  expect(await page.evaluate(() => localStorage.getItem("test-left")), "it says what it used as it closes").toMatch(/^\/v2\/voice\/used .*"id-3"/);
});

test("without a network the sound waits for another try", async ({ open }) => {
  const service = elevenService({ sentences: ["kept words"] });
  let offline = true;
  const { page, ui } = await open({ ...primes, speech: "ok", service, allowErrors: [/ERR_/] });
  await page.route("**/v2/voice", async (route) => {
    if (!offline) return route.fallback();
    await new Promise((resolve) => setTimeout(resolve, 400));
    await route.abort("internetdisconnected");
  });
  const v = voice(page);
  await talk(page, true);
  await v.mic.click();
  await expect(alert(page, "Couldn’t turn that into text.")).toBeVisible();
  offline = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(ui.message).toHaveValue(/^kept/);
  await released(page);
  expect(service.state).toMatchObject({ broken: [], open: 0 });
});

test("when the service won't, the browser listens instead and a note says so", async ({ open }) => {
  const service = elevenService();
  service.state.refuse.push("quota_exceeded");
  const { page, ui, db } = await open({ ...primes, speech: "ok", service });
  const v = voice(page);
  await v.mic.click();
  await expect(page.getByRole("status").filter({ hasText: "The speech service isn’t available, so your browser listens for now." })).toBeVisible();
  await expect.poll(() => running(page)).toBe(1);
  await say(page, "said to the browser");
  await v.finish.click();
  await expect(ui.message).toHaveValue("said to the browser");
  await released(page);
  await v.mic.click();
  await expect.poll(() => running(page)).toBe(1);
  await v.cancel.click();
  expect(service.state, "it isn't asked again at once").toMatchObject({ broken: [], open: 0, passes: 1 });
  expect(db.turns).toEqual([]);
});

test("a used-up day goes on with the browser too", async ({ open }) => {
  const service = elevenService();
  const { page, db } = await open({ ...primes, speech: "ok", service, allowErrors: [/429/] });
  db.fail["/v2/voice"] = { status: 429, error: "Today's limit for voice is reached." };
  await voice(page).mic.click();
  await expect(page.getByRole("status").filter({ hasText: "Today’s limit for voice is reached, so your browser takes over" })).toBeVisible();
  await expect.poll(() => running(page)).toBe(1);
  await voice(page).cancel.click();
  await released(page);
});
