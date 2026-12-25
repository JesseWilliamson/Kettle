// Thinking aloud in a question card.
import type { Page } from "@playwright/test";
import { expect, test, type Opened, type OpenOptions } from "../support/app";
import { voice } from "../support/controls";
import { ask, heavier, pendulum } from "../support/questions";
import { listening, maybe, say, speechCall, tidyRow, tracks } from "../support/speech";

type Open = (o?: OpenOptions) => Promise<Opened>;
async function card(open: Open, question = pendulum as any, options: OpenOptions = {}) {
  const asked = await ask(open, question, {
    speech: "ok",
    clock: "flow",
    ...options,
  });
  return { ...asked, v: voice(asked.page, asked.form) };
}
const starts = (page: Page) => page.evaluate(() => window.__speech.starts);
const latest = (page: Page) =>
  page.evaluate(() => {
    const { continuous, interimResults, running } = window.__speech.instances.at(-1);
    return { continuous, interimResults, running };
  });

test("Think aloud turns the box into a recording, with the one-time note below it", async ({ open }) => {
  const { page, thinking, v } = await card(open);
  const area = v.box.locator("..");
  const before = await area.boundingBox();
  await v.mic.click();
  await page.getByText("Listening. Take your time.").waitFor();
  expect(await latest(page)).toEqual({
    continuous: true,
    interimResults: true,
    running: true,
  });
  expect(await area.boundingBox(), "the box doesn't jump").toEqual(before);
  const note = page.getByRole("note");
  expect((await note.boundingBox()).y, "the note has a place of its own under the box").toBeGreaterThanOrEqual(
    before.y + before.height,
  );
  await expect(note).toContainText("Chrome sends the audio to Google");
  await expect(v.words).toBeFocused();
  await expect(thinking, "the text box waits").toHaveCount(0);
  await v.done.click();
  await page.reload();
  await v.mic.click();
  await listening(page);
  await expect(note, "the note shows only once").toHaveCount(0);
});

test("words show live, the unsettled tail apart, and survive the browser restarting", async ({ open }) => {
  const { page, v } = await card(open);
  await v.mic.click();
  await listening(page);
  await say(page, maybe("so the period"));
  await expect(v.unsettled).toHaveText("so the period");
  await say(page, "so the period doubles");
  await expect(v.words).toContainText("so the period doubles");
  await expect(v.unsettled).toHaveCount(0);
  await say(page, maybe(" because of the root"));
  await speechCall(page, "end");
  await expect(v.words).toContainText("so the period doubles because of the root");
  await expect.poll(() => starts(page)).toBe(2);
  await say(page, maybe(""));
  await speechCall(page, "fail", "no-speech");
  await speechCall(page, "end");
  await expect.poll(() => starts(page), "silence is not an error").toBe(3);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the shortcut finishes and starts, Escape cancels, Undo brings words back", async ({ open }) => {
  const { page, thinking, v } = await card(open);
  await v.mic.click();
  await listening(page);
  await say(page, "so the period doubles");
  await page.keyboard.press("Control+Shift+M");
  await expect(thinking).toHaveValue("so the period doubles");
  await expect(thinking, "ready to edit").toBeFocused();
  expect(await starts(page), "finishing doesn't restart").toBe(1);
  await page.keyboard.press("Control+Shift+M");
  await listening(page);
  expect(await starts(page)).toBe(2);
  await say(page, "scrap that");
  await page.keyboard.press("Escape");
  await expect(thinking).toHaveValue("so the period doubles");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(thinking).toHaveValue("so the period doubles scrap that");
});

for (const [error, message] of [
  ["not-allowed", "Your browser is blocking the microphone. Allow it in the site settings, then try again."],
  ["audio-capture", "No microphone found. Connect one, then try again."],
  ["network", "Couldn’t reach your browser’s speech service. Check your connection, then try again."],
  ["aborted", "The recording was interrupted."],
])
  test("a recording that fails says what to do: " + error, async ({ open }) => {
    const { page, thinking, v } = await card(open);
    await v.mic.click();
    await listening(page);
    if (error === "audio-capture") {
      // The first one only costs the waveform; without it, it's the microphone.
      await expect(v.wave).toHaveAttribute("data-source", "level");
      await speechCall(page, "fail", error);
      await expect(v.wave).toHaveAttribute("data-source", "words");
      await expect.poll(async () => (await latest(page)).running).toBe(true);
    }
    // In its first seconds an interruption is blamed on the waveform too.
    if (error === "aborted") await page.clock.runFor(3100);
    const before = await starts(page);
    await speechCall(page, "fail", error);
    await page.getByRole("alert").filter({ hasText: message }).waitFor();
    await thinking.waitFor();
    await speechCall(page, "end");
    expect(await starts(page), "it does not restart").toBe(before);
    await page.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

test("submitting while recording sends the words so far, marked dictated, and frees the microphone", async ({ open }) => {
  const { page, summary, submit, answers, v, ui } = await card(open);
  await ui.option("It doubles").click();
  await v.mic.click();
  await listening(page);
  await say(page, "it doubles");
  await say(page, maybe("because root four"));
  await submit.click();
  await summary.getByText("Dictated").waitFor();
  expect(answers()).toEqual([
    {
      questionId: pendulum.id,
      choice: 1,
      confidence: 50,
      thinking: "it doubles because root four",
      dictated: true,
    },
  ]);
  await expect.poll(async () => (await latest(page)).running).toBe(false);
  await expect.poll(async () => (await tracks(page)).every((t) => t === "ended")).toBe(true);
});

test("Enter submits a recording, and cancelled words are not sent", async ({ open }) => {
  const { page, db, thinking, submit, answers, v, ui } = await card(open);
  await ui.option("It doubles").click();
  await thinking.fill("typed");
  await v.mic.click();
  await listening(page);
  await say(page, "never mind");
  await v.cancel.click();
  db.answerMode = "limit"; // refused, so the card opens again
  await submit.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  expect(answers().at(-1).thinking).toBe("typed");
  await page.clock.runFor(1100);
  await v.mic.click();
  await listening(page);
  await say(page, maybe("and spoken"));
  await page.keyboard.press("Enter");
  await expect.poll(() => answers().length).toBe(2);
  expect(answers().at(-1)).toMatchObject({
    thinking: "typed and spoken",
    dictated: true,
  });
});

test("in an open question, words go into the answer", async ({ open }) => {
  const { page, summary, submit, answers, v } = await card(open, heavier);
  await v.box.fill("Gravity and inertia cancel");
  await v.mic.click();
  await listening(page);
  await say(page, "uh the mass cancels out");
  await submit.click();
  await summary.waitFor();
  expect(answers()).toEqual([
    {
      questionId: heavier.id,
      text: "Gravity and inertia cancel uh the mass cancels out",
      confidence: 50,
      dictated: true,
    },
  ]);
});

test("without speech recognition there is no mic, and the shortcut does nothing", async ({ open }) => {
  const { page, thinking, v } = await card(open, pendulum, { speech: "none" });
  await expect(thinking).toHaveAttribute("placeholder", "How did you get there?");
  await expect(page.getByRole("button", { name: "Think aloud" })).toHaveCount(0);
  await thinking.press("Control+Shift+M");
  await expect(v.words).toHaveCount(0);
});

for (const width of [390, 320])
  test("on a " + width + " px phone, an open answer can be spoken", async ({ open }) => {
    const { page, submit, v } = await card(open, heavier, {
      phone: true,
      width,
    });
    await v.mic.tap();
    await listening(page);
    await say(page, maybe("because the heavier one also needs more force to get going"));
    await expect(submit, "words still being recognised already count as an answer").not.toHaveAttribute("aria-disabled");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await tidyRow(v.row);
    await v.done.tap();
    await expect(v.box).toHaveValue(/to get going$/);
    await expect(v.box, "no keyboard jumps up").not.toBeFocused();
  });
