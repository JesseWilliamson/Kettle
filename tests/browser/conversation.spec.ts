// Conversations: it listens, sends when the person has finished, reads the
// reply aloud and listens again. The rules for when are tested without a
// browser in lib/voice/conversation.test.ts.
import type { Page } from "@playwright/test";
import { silent } from "../support/account";
import { learner, teach } from "../support/ear";
import { elevenService } from "../support/elevenlabs";
import { at, expect, noOverflow, stream, test } from "../support/app";
import { voice } from "../support/controls";
import { ask, pendulum } from "../support/questions";
import { listenIn, maybe, played, readAloud, running, say, talk, tracks, whoReads } from "../support/speech";

const primes = { at: "/c/c_PrimeSeed001" };
const released = async (page: Page) => {
  await expect.poll(() => running(page), "nobody listens").toBe(0);
  await expect.poll(async () => (await tracks(page)).every((t: string) => t === "ended"), "the microphone is released").toBe(true);
};
/** Slows the reading down, so there is time to talk over it. */
const slowly = (page: Page, pace = 60_000) => page.evaluate((pace) => void (window.__speech.pace = pace), pace);

test("a whole conversation: heard, sent, read aloud, heard again", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "ok" });
  const v = voice(page);
  const before = await ui.composer.boundingBox();
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await expect(v.dots).toHaveAttribute("data-state", "listening");
  await expect(ui.send).toHaveCount(0);
  expect(await ui.composer.boundingBox(), "nothing jumps").toEqual(before);
  expect(await page.evaluate(() => window.__speech.unlocked), "sound is unlocked in the tap").toBe(true);
  expect(await page.evaluate(() => window.__speech.constraints.echoCancellation)).toBe(true);
  await talk(page, true);
  await say(page, "why are there", maybe("infinitely many"));
  await say(page, "infinitely many primes");
  await talk(page, false);
  await expect(ui.sent.last(), "an ordinary message").toContainText("why are there infinitely many primes");
  await v.says("Listening…").waitFor();
  const read = await readAloud(page);
  expect(read[0]).toBe("Euclid proved it by contradiction.");
  expect(read.join(" ")).toContain("N equals p sub one p sub two and so on p sub n plus one.");
  expect(read.join(" "), "nothing that only the eye can use").not.toMatch(/[$\\*[\]_]|n_[A-Z]/);
  expect(await page.evaluate(() => window.__speech.finished)).toEqual(read);
  expect(db.turns[0]).toEqual({ chatId: "c_PrimeSeed001", text: "why are there infinitely many primes", attachments: [], aloud: "spoken" });
  // Again, without touching anything.
  await say(page, "and is the new number prime");
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(2);
  await v.says("Listening…").waitFor();
  expect((await readAloud(page)).at(-1)).toMatch(/^Not directly|^Reply two/);
  await v.stop.click();
  await released(page);
  await expect(v.talk).toBeVisible();
  expect(await ui.composer.boundingBox()).toEqual(before);
  await ui.message.fill("Typed");
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(3);
  expect(db.turns[2], "over is over").not.toHaveProperty("aloud");
});

test("the reply is read while it streams; a tap interrupts, and it goes on in the chat", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", live: true });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await slowly(page);
  await say(page, "tell me about primes");
  await v.says("Thinking…").waitFor();
  await expect(v.dots).toHaveAttribute("data-state", "thinking");
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Primes" }, { type: "text", text: "A prime has two divisors. One" });
  await v.says(/^Speaking…/).waitFor();
  await expect(v.dots).toHaveAttribute("data-state", "speaking");
  expect(await readAloud(page)).toEqual(["A prime has two divisors."]);
  await at(page, "/c/c_Live00000001");
  await ui.message.click();
  await v.says("Listening…").waitFor();
  await stream(page, { type: "text", text: " has only one." }, { type: "done", messageId: "m_live1", usd: 0.01 }, null);
  await ui.replies.getByText("One has only one.").waitFor();
  expect(await readAloud(page), "the rest is only shown").toEqual(["A prime has two divisors."]);
});

test("talking over it interrupts, and sends the new words", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "ok" });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await slowly(page);
  await say(page, "why are there infinitely many");
  await v.says(/^Speaking…/).waitFor();
  await page.waitForTimeout(500);
  await talk(page, true);
  await v.says("Listening…").waitFor();
  await say(page, "wait what is a divisor");
  await talk(page, false);
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(2);
  expect(db.turns[1]).toMatchObject({ text: "wait what is a divisor", aloud: "spoken" });
  await expect(ui.sent.last()).toContainText("wait what is a divisor");
});

test("an open question is read with its options, and what is said answers it in the chat", async ({ open }) => {
  const { page, ui, db } = await open({
    speech: "ok",
    reply: (input: any) =>
      /quiz/.test(input.text)
        ? [
            { type: "text", text: "Quick check." },
            { type: "question", question: pendulum },
            { type: "done", messageId: "m_quiz1", usd: 0.01 },
          ]
        : undefined,
  });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await say(page, "quiz me on pendulums");
  await page.getByRole("form", { name: "Question" }).waitFor();
  await expect(page.getByRole("form", { name: "Question" }).getByRole("button", { name: "Dictate" }), "one microphone at a time").toBeDisabled();
  await v.says("Listening…").waitFor();
  const read = await readAloud(page);
  expect(read[0]).toBe("Quick check.");
  expect(read).toContain("B: It doubles.");
  await say(page, "it doubles I think");
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(2);
  expect(db.turns[1]).toMatchObject({ text: "it doubles I think", aloud: "spoken" });
  expect(db.turns[1]).not.toHaveProperty("answer");
  await page.getByText("Replied in chat").waitFor();
  await expect(ui.sent.last()).toContainText("it doubles I think");
});

test("an answer given on the card is read out too", async ({ open }) => {
  const { page, ui, submit, slider, db } = await ask(open, pendulum, { speech: "ok" });
  await voice(page).talk.click();
  await voice(page).says("Listening…").waitFor();
  await ui.option("It doubles").click();
  await slider.fill("70");
  await submit.click();
  await expect.poll(() => readAloud(page)).toEqual(["Right, and your reason holds: N can be composite."]);
  expect(db.turns.at(-1)).toMatchObject({ aloud: "typed", answer: { choice: 1 } });
});

test("typing, attaching and the microphone button work during it", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "ok" });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await ui.composer.getByRole("button", { name: /^Attach|^Add/ }).first().click();
  await page.keyboard.press("Escape");
  await v.mute.click();
  await v.says("Microphone off").waitFor();
  await expect(v.dots).toHaveAttribute("data-state", "off");
  await expect.poll(() => running(page)).toBe(0);
  await ui.message.fill("Typed instead");
  await expect(ui.send).toBeEnabled();
  await expect(v.stop, "Send comes beside it").toBeVisible();
  await ui.message.press("Enter");
  await expect.poll(() => db.turns.length).toBe(1);
  expect(db.turns[0]).toMatchObject({ text: "Typed instead", aloud: "typed" });
  await v.says("Microphone off").waitFor();
  expect((await readAloud(page)).length).toBeGreaterThan(0);
  await page.keyboard.press("Control+Shift+M");
  await v.says("Listening…").waitFor();
  await expect.poll(() => running(page)).toBe(1);
});

test("leaving the chat ends it, and the reply goes on without it", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", live: true });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await slowly(page);
  await say(page, "tell me about primes");
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Primes" }, { type: "text", text: "A prime has two divisors. " });
  await v.says(/^Speaking…/).waitFor();
  await ui.nav.getByRole("link", { name: /^Graph \d/ }).click();
  await ui.graph.waitFor();
  await released(page);
  await stream(page, { type: "text", text: "One has only one." }, { type: "done", messageId: "m_live1", usd: 0.01 }, null);
  await page.goBack();
  await ui.replies.getByText("One has only one.").waitFor();
  await expect(v.stop).toHaveCount(0);
  expect(await readAloud(page)).toEqual(["A prime has two divisors."]);
});

test("a blocked microphone, another tab and signing out end it", async ({ open }) => {
  const denied = await open({ speech: "denied" });
  await voice(denied.page).talk.click();
  await denied.page.getByRole("alert").filter({ hasText: "Your browser is blocking the microphone." }).waitFor();
  await expect(voice(denied.page).talk).toBeVisible();
  const { page } = await open({ speech: "ok" });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  const other = await page.context().newPage();
  await other.goto(page.url());
  await voice(other).talk.click();
  await page.getByText("Voice is on in another Learnbetter tab now").waitFor();
  await released(page);
  await voice(other).says("Listening…").waitFor();
  await other.evaluate(() => window.dispatchEvent(new Event("learnbetter:signed-out")));
  await released(other);
});

test("the teacher has no name and no face, and nothing glows", async ({ open }) => {
  const { page } = await open({ ...primes, speech: "ok" });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await slowly(page);
  await say(page, "why are there infinitely many");
  await v.says(/^Speaking…/).waitFor();
  const text = await page.evaluate(() =>
    [document.body.innerText, ...[...document.querySelectorAll("*")].flatMap((e) => ["aria-label", "title", "placeholder", "alt"].map((a) => e.getAttribute(a) || ""))].join("\n"),
  );
  expect(text).not.toMatch(/claude/i);
  expect(await v.dots.evaluate((el) => [el, ...el.children, el.parentElement!].map((e) => [getComputedStyle(e).boxShadow, getComputedStyle(e).filter]).flat().every((x) => x === "none"))).toBe(true);
});

test("reduced motion: the dots stay still", async ({ open }) => {
  const { page } = await open({ ...primes, speech: "ok", reducedMotion: "reduce" });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await talk(page, true);
  await page.waitForTimeout(300);
  const dot = v.dots.locator("i").nth(1);
  expect(await dot.evaluate((e) => [getComputedStyle(e).height, getComputedStyle(e).animationName])).toEqual(["5px", "none"]);
});

for (const width of [320, 390])
  test("a conversation fits a phone " + width + " px wide", async ({ open }) => {
    const { page, ui, db } = await open({ ...primes, phone: true, width, speech: "ok" });
    const v = voice(page);
    const before = await ui.composer.boundingBox();
    await v.talk.tap();
    await v.says("Listening…").waitFor();
    await expect(ui.message, "no keyboard").not.toBeFocused();
    expect(await ui.composer.boundingBox()).toEqual(before);
    for (const target of [v.stop, v.mute]) {
      const box = (await target.boundingBox())!;
      expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    }
    await noOverflow(page);
    await slowly(page);
    await say(page, "why are there infinitely many");
    await v.says("Speaking… Tap to interrupt").waitFor();
    await ui.message.tap();
    await v.says("Listening…").waitFor();
    await expect(ui.message, "a tap to talk brings up no keyboard").not.toBeFocused();
    await ui.message.fill("typed");
    await expect(ui.send).toBeVisible();
    await noOverflow(page);
    expect(db.turns).toHaveLength(1);
    // Out of sight a phone stops the microphone.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.getByRole("status").filter({ hasText: "The conversation ended when you left the page." }).waitFor();
    await released(page);
  });

// With ElevenLabs, a scripted one; its protocols are tested in lib/voice/elevenlabs-*.test.ts.
test("the service hears and reads: connected only while someone talks", async ({ open }) => {
  const service = elevenService({ sentences: ["why are there infinitely many primes", "and is it prime"], pace: 5 });
  const asked: string[] = [];
  const spoken = (_: unknown, { text }: { text: string }) => (asked.push(text), [200, { said: "N is the product of all of them, plus one." }]);
  const { page, ui, db } = await open({ ...primes, speech: "ok", service, routes: { "/v2/voice/maths": spoken } });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await page.waitForTimeout(600);
  expect(service.state, "a pass is ready, and nothing is open yet").toMatchObject({ passes: 1, open: 0, connections: [] });
  await talk(page, true);
  await page.waitForTimeout(1600);
  await talk(page, false);
  await expect(ui.sent.last()).toContainText("why are there infinitely many primes");
  await v.says(/^Speaking…/).waitFor();
  expect(service.state.open, "only the one that reads").toBe(1);
  await v.says("Listening…").waitFor();
  expect(service.state.open).toBe(0);
  expect(service.state.read).toHaveLength(1);
  expect(service.state.passes, "one to hear, one to read, and one ready for the next turn").toBe(3);
  expect(service.state.read[0], "maths in the words of a model").toContain("N is the product of all of them, plus one.");
  expect(asked, "only what holds maths").toEqual([expect.stringContaining("\\cdots")]);
  expect(service.state.voices, "the voice the account chose").toEqual(["v_adam"]);
  expect(await readAloud(page), "the browser's voice stays silent").toEqual([]);
  await talk(page, true);
  await page.waitForTimeout(1000);
  await talk(page, false);
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(2);
  expect(db.turns[1]).toMatchObject({ text: "and is it prime", aloud: "spoken" });
  await v.stop.click();
  await released(page);
  await expect.poll(() => service.state.open).toBe(0);
  expect(service.state.broken).toEqual([]);
  expect(service.state.connections).toHaveLength(2);
  expect(service.state.terms).toEqual([["Euclid", "Prime"], ["Euclid", "Prime"]]);
  expect(service.state.others, "nothing here is about a language").toEqual([[], []]);
  expect(service.state.connections[0]).toMatchObject({ commit_strategy: "turn_prediction", vad_silence_threshold_secs: "3" });
});

test("interrupted, the service isn't asked for the rest", async ({ open }) => {
  const service = elevenService({ sentences: ["ask me"], pace: 60 });
  const { page } = await open({ ...primes, speech: "ok", service, live: true });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  // It learns first how quiet the room is.
  await page.waitForTimeout(500);
  await talk(page, true);
  await page.waitForTimeout(700);
  await talk(page, false);
  await v.says("Thinking…").waitFor();
  await stream(page, { type: "text", text: "The first sentence. The second one. The third one. The fourth one. " });
  await v.says(/^Speaking…/).click();
  await v.says("Listening…").waitFor();
  await page.waitForTimeout(500);
  expect(service.state.read).toEqual([["The first sentence.", "The second one."]]);
  expect(service.state).toMatchObject({ broken: [], open: 0 });
  await v.stop.click();
  await released(page);
});

test("in a language lesson it hears both languages, and says each in its own voice", async ({ open }) => {
  const service = elevenService({ sentences: ["how do I say goodbye", "tạm biệt"], pace: 20 });
  const { page, ui, db } = await teach(open, { service, db: learner(), init: listenIn, live: true });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await page.waitForTimeout(500);
  await talk(page, true);
  await page.waitForTimeout(1200);
  await talk(page, false);
  await v.says("Thinking…").waitFor();
  expect(service.state.others, "French is in that chat too, but they don't learn it").toEqual([["vi"]]);
  await stream(page, { type: "text", text: 'You say [tạm biệt](say:vi "goodbye") to ' });
  await expect.poll(() => db.said, "made while the rest of its sentence is still being written").toEqual(["vi: tạm biệt"]);
  expect(await whoReads(page)).toEqual([]);
  await stream(page, { type: "text", text: "anyone. Or **cà phê**. Now you." }, { type: "done", messageId: "m_live1", usd: 0.01 }, null);
  await v.says(/^Speaking…/).waitFor();
  await v.says("Listening…").waitFor();
  expect(await whoReads(page)).toEqual(["usual", "phrase", "usual", "phrase", "usual"]);
  expect(service.state.read).toEqual([["You say", "to anyone.", "Or", "Now you."]]);
  expect(db.said, "a word of theirs that isn't marked, too").toEqual(["vi: tạm biệt", "vi: cà phê"]);
  await page.waitForTimeout(400);
  await talk(page, true);
  await page.waitForTimeout(700);
  await talk(page, false);
  await expect(ui.sent.last()).toContainText("tạm biệt");
  await v.stop.click();
  await released(page);
  expect(service.state).toMatchObject({ broken: [], others: [["vi"], ["vi"]] });
});

test("a tap in the middle of a phrase interrupts too", async ({ open }) => {
  const service = elevenService({ sentences: ["how do I say goodbye"], pace: 20 });
  const { page } = await teach(open, { service, db: learner(), init: listenIn, live: true, routes: { "/v2/voice/say": () => [200, silent(20)] } });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await page.waitForTimeout(500);
  await talk(page, true);
  await page.waitForTimeout(1200);
  await talk(page, false);
  await v.says("Thinking…").waitFor();
  await stream(page, { type: "text", text: 'You say [tạm biệt](say:vi "goodbye") to anyone. Now you.' }, { type: "done", messageId: "m_live1", usd: 0.01 }, null);
  await expect.poll(() => whoReads(page)).toEqual(["usual", "phrase", "usual"]);
  await v.says(/^Speaking…/).click();
  await v.says("Listening…").waitFor();
  expect((await played(page)).slice(-2).map((sound) => sound.stopped), "the phrase, and what was ready after it").toEqual([true, true]);
  await page.waitForTimeout(400);
  expect(service.state).toMatchObject({ read: [["You say", "to anyone."]], broken: [], open: 0 });
  await v.stop.click();
  await released(page);
});

test("when the service won't, the conversation goes on with the browser's ears and voice", async ({ open }) => {
  const service = elevenService();
  service.state.refuse.push("quota_exceeded");
  service.state.mute.push("quota_exceeded", "quota_exceeded", "quota_exceeded");
  const { page, ui } = await open({ ...primes, speech: "ok", service });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await page.waitForTimeout(500);
  await talk(page, true);
  await page.getByRole("status").filter({ hasText: "so your browser listens for now" }).waitFor();
  await expect.poll(() => running(page)).toBe(1);
  await talk(page, false);
  await say(page, "are there infinitely many primes");
  await expect(ui.sent.last()).toContainText("infinitely many primes");
  await page.getByRole("status").filter({ hasText: "so your browser reads aloud for now" }).waitFor();
  await expect.poll(() => readAloud(page).then((all) => all.length)).toBeGreaterThan(0);
  await v.stop.click();
  await released(page);
  expect(service.state).toMatchObject({ broken: [], open: 0 });
});

test("with the month's budget used up, the browser's voice reads on and a note says why", async ({ open }) => {
  const service = elevenService({ sentences: ["are there infinitely many primes"], pace: 5 });
  let spent = false;
  const refuse = [429, { error: "The monthly AI budget is used up.", limit: "budget" }];
  const { page, ui } = await open({
    ...primes,
    speech: "ok",
    service,
    allowErrors: [/429/],
    routes: { "/v2/voice": (_: unknown, { use }: { use: string }) => (spent || use === "speak" ? refuse : ((spent = true), [200, service.state.pass(use)])) },
  });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await page.waitForTimeout(500);
  await talk(page, true);
  await page.waitForTimeout(1200);
  await talk(page, false);
  await expect(ui.sent.last()).toContainText("are there infinitely many primes");
  const why = page.getByRole("status").filter({ hasText: "This month’s AI budget is used up, so your browser listens and reads aloud until it resets." });
  await why.waitFor();
  await expect.poll(() => readAloud(page).then((all) => all[0]), "from the first sentence").toBe("Euclid proved it by contradiction.");
  // And it goes on hearing, with the browser's recognition.
  await v.says("Listening…").waitFor();
  await talk(page, true);
  await expect.poll(() => running(page)).toBe(1);
  await expect(why).toBeVisible();
  await v.stop.click();
  await released(page);
  expect(service.state).toMatchObject({ broken: [], open: 0 });
});
