// The question card on its own terms: choosing, being sure, thinking, and how
// an answered or skipped question reads. What the chat does around it is in
// questions-in-chat.spec.ts; thinking aloud is in voice.spec.ts.
import { expect, stream, test } from "../support/app";
import { ask, heavier, hostile, limit, pendulum, ramblingAnswer, seen } from "../support/questions";

test("a choice question has labelled options, I don't know, a slider and thinking", async ({ open }) => {
  const { page, form, radio, slider, thinking } = await ask(open, pendulum, {
    speech: "ok",
    // A card at its full width.
    pad: "closed",
  });
  await expect(page.getByRole("radiogroup")).toHaveCount(1);
  for (const name of [
    "A: It stays the same",
    "B: It doubles",
    "C: It becomes four times as long",
    "D: It halves",
    "I don't know",
  ])
    await expect(radio(name)).toHaveCount(1);
  await expect(slider).toHaveAttribute("aria-valuetext", "Not set");
  await expect(form.locator("output")).toHaveText("Not set");
  const mic = form.getByRole("button", { name: "Think aloud" });
  await expect(mic, "a labelled button").toHaveText("Think aloud");
  await expect(form.getByText("or type. Half-formed thoughts are fine.")).toBeVisible();
  await expect(thinking).toHaveAttribute("placeholder", "How did you get there?");
  await expect(form.locator(".katex").first(), "maths in the question").toBeVisible();
  await expect(page.getByText("Enter to submit")).toBeVisible();
});

test("submitting before choosing nudges instead of sending", async ({ open }) => {
  const { page, form, submit, thinking, answers, ui } = await ask(open, pendulum);
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await thinking.click();
  await page.keyboard.press("Enter");
  const nudge = page.getByRole("status").filter({ hasText: "Choose an answer first." });
  await nudge.waitFor();
  await expect(form.getByRole("radio").first(), "focus moves to the options").toBeFocused();
  await submit.click({ force: true }); // aria-disabled: still clickable, still explains
  expect(answers()).toEqual([]);
  await ui.option("It doubles").click();
  await expect(nudge, "nudge cleared").toHaveCount(0);
});

test("an answer waits for how sure you are, and the middle can be chosen", async ({ open }) => {
  const { page, form, slider, submit, thinking, summary, answers, ui } = await ask(open, pendulum);
  await ui.option("It doubles").click();
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await thinking.click();
  await page.keyboard.press("Enter");
  await page.getByRole("status").filter({ hasText: "Set how sure you are first." }).waitFor();
  await expect(slider).toBeFocused();
  await form.getByText("How sure are you?").click();
  await submit.click({ force: true });
  expect(answers()).toEqual([]);
  // Where the thumb already is, by mouse and by keyboard.
  await slider.click();
  await expect(form.locator("output")).toHaveText("50 %");
  await expect(submit).not.toHaveAttribute("aria-disabled");
  await page.reload();
  await ui.option("It doubles").click();
  await expect(form.locator("output")).toHaveText("Not set");
  await slider.focus();
  await page.keyboard.press("Space");
  await expect(form.locator("output")).toHaveText("50 %");
  await page.keyboard.press("Enter");
  await summary.getByText("50 % sure").waitFor();
  await expect.poll(answers).toEqual([{ questionId: pendulum.id, choice: 1, confidence: 50 }]);
});

test("options and slider work from the keyboard and the mouse", async ({ open }) => {
  const { page, form, radio, slider, thinking, ui } = await ask(open, pendulum);
  await ui.option("It doubles").click();
  await expect(radio("B: It doubles")).toBeChecked();
  await radio("B: It doubles").focus();
  await page.keyboard.press("ArrowDown");
  await expect(radio("C: It becomes four times as long")).toBeChecked();
  const ring = await ui
    .option("It becomes four times as long")
    .evaluate((el) => getComputedStyle(el).outlineStyle + " " + getComputedStyle(el).outlineWidth);
  expect(ring, "a visible focus ring").toBe("solid 2px");
  await page.keyboard.press("ArrowUp");
  await expect(radio("B: It doubles")).toBeChecked();
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
  await expect(radio("I don't know")).toBeChecked();
  await expect(slider, "nothing to be sure about").toHaveCount(0);
  await expect(thinking).toHaveAttribute("placeholder", /^What do you know so far\?/);
  await page.keyboard.press("ArrowDown");
  await expect(radio("A: It stays the same"), "arrows wrap to the first option").toBeChecked();
  await page.keyboard.press("ArrowDown");
  await expect(radio("B: It doubles")).toBeChecked();
  await expect(slider).toHaveValue("50");
  await page.keyboard.press("Tab");
  await expect(slider).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveValue("55");
  await expect(form.locator("output")).toHaveText("55 %");
  await expect(slider).toHaveAttribute("aria-valuetext", "55 %");
  const box = await slider.boundingBox();
  await page.mouse.click(box.x + 10 + (box.width - 20) * 0.9, box.y + box.height / 2);
  await expect(slider).toHaveValue("90");
  await page.keyboard.press("Home");
  await expect(slider).toHaveValue("0");
  for (let i = 0; i < 14; i++) await page.keyboard.press("ArrowRight");
  await expect(form.locator("output")).toHaveText("70 %");
});

test("Enter submits the exact answer, which reads back as a summary; a refused one reopens as it was", async ({ open }) => {
  const { page, db, form, summary, radio, slider, thinking, submit, answers, ui } = await ask(open, pendulum, { clock: "flow" });
  await ui.option("It doubles").click();
  await slider.fill("70");
  await thinking.click();
  await page.keyboard.type("Because L");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("is under the root");
  await expect(thinking).toHaveValue("Because L\nis under the root");
  db.answerMode = "limit";
  await page.keyboard.press("Enter");
  await page.getByText("The monthly AI budget is used up.").waitFor();
  const sent = {
    questionId: pendulum.id,
    choice: 1,
    confidence: 70,
    thinking: "Because L\nis under the root",
  };
  expect(answers()).toEqual([sent]);
  await expect(radio("B: It doubles")).toBeChecked();
  await expect(slider).toHaveValue("70");
  await expect(thinking).toHaveValue("Because L\nis under the root");
  await page.clock.runFor(1100);
  await submit.click();
  await summary.waitFor();
  expect(answers()).toEqual([sent, sent]);
  await expect(form).toHaveCount(0);
  await expect(summary.getByRole("radio")).toHaveCount(0);
  expect(await seen(summary)).toMatch(
    /Answered[\s\S]*B\s*It doubles\s*70 % sure[\s\S]*Your thinking\s*Because L\nis under the root/,
  );
  await expect(summary).toContainText("Your answer: B: It doubles");
  await expect(summary, "focus stays on the card").toBeFocused();
});

test("I don't know submits without a confidence", async ({ open }) => {
  const { summary, thinking, submit, answers, ui } = await ask(open, pendulum);
  await ui.option("I don't know").click();
  await thinking.fill("no idea");
  await submit.click();
  await summary.getByText("I don't know").waitFor();
  expect(answers()).toEqual([{ questionId: pendulum.id, choice: "unknown", thinking: "no idea" }]);
  await expect(summary.getByText(/% sure/)).toHaveCount(0);
});

test("an open question takes text and confidence", async ({ open }) => {
  const { page, summary, submit, slider, answers } = await ask(open, heavier);
  const answer = page.getByRole("textbox", { name: "Your answer" });
  await expect(answer).toHaveAttribute("aria-required", "true");
  await expect(answer).toHaveAttribute("placeholder", "Your prediction, in your own words");
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await answer.fill("Gravity and inertia cancel");
  await expect(submit).toHaveAttribute("aria-disabled", "true");
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(submit).not.toHaveAttribute("aria-disabled");
  await page.keyboard.press("ArrowLeft");
  await answer.focus();
  await page.keyboard.press("Enter");
  await summary.getByText("40 % sure").waitFor();
  await expect.poll(answers).toEqual([
    {
      questionId: heavier.id,
      text: "Gravity and inertia cancel",
      confidence: 40,
    },
  ]);
});

test("until the reply is over, its question can't be used", async ({ open }) => {
  const { page, ui } = await open({ speech: "ok", live: true });
  await ui.message.fill("Teach me about pendulums");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Pendulums" }, { type: "text", text: "First, " });
  await ui.replies.getByText("First,").waitFor();
  await stream(page, { type: "text", text: "a question." }, { type: "question", question: pendulum });
  await ui.replies.getByText("First, a question.").waitFor();
  const form = page.getByRole("form", { name: "Question" });
  const controls = [
    ...(await form.getByRole("radio").all()),
    form.getByRole("textbox", { name: "Your thinking" }),
    form.getByRole("slider"),
    form.getByRole("button", { name: "Think aloud" }),
  ];
  for (const c of [...controls, ui.submit]) await expect(c).toBeDisabled();
  await stream(page, { type: "done", messageId: "m_live1", usd: 0.01 }, null);
  for (const c of controls) await expect(c).toBeEnabled();
  await ui.option("It doubles").click();
  await form.getByRole("slider").fill("70");
  await expect(ui.submit).toBeEnabled();
});

test("an answered question shows long thinking on request, and all the options", async ({ open }) => {
  const { summary } = await ask(open, pendulum, { answer: ramblingAnswer });
  await expect(summary.getByText("Dictated")).toBeVisible();
  const thinking = summary.getByText(/^um so the period/);
  const clipped = () => thinking.evaluate((el) => el.scrollHeight > el.clientHeight + 1);
  const more = summary.getByRole("button", { name: "Show more" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  expect(await clipped(), "long thinking starts clamped").toBe(true);
  await more.click();
  await expect(summary.getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  expect(await clipped()).toBe(false);
  await summary.getByText("All options").click();
  await expect(summary.getByRole("listitem")).toHaveCount(4);
  await expect(summary.getByRole("listitem").nth(1)).toHaveText(/It doubles \(your answer\)$/);
});

test("a question replied to in the chat has no form", async ({ open }) => {
  const { page, form, summary } = await ask(open, pendulum, {
    typed: "Just show me",
  });
  await expect(summary.getByText("Replied in chat", { exact: true })).toBeVisible();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("radio")).toHaveCount(0);
});

test("model-written HTML stays text, and only http(s) links survive", async ({ open }) => {
  const { page, form, ui } = await ask(open, hostile);
  await expect(form.locator("img, script, b")).toHaveCount(0);
  await expect(form.getByText('<img src=x onerror="window.__xss=1">')).toBeVisible();
  await expect(form.getByRole("link"), "the javascript: link is plain text").toHaveCount(1);
  await expect(form.getByText(/ click /)).toBeVisible();
  const docs = form.getByRole("link", { name: "docs" });
  await expect(docs).toHaveAttribute("target", "_blank");
  await expect(docs).toHaveAttribute("rel", "noopener noreferrer");
  await ui.option("bold?").click();
  expect(await page.evaluate(() => (window as any).__xss)).toBe(undefined);
});

for (const [name, question, answer] of [
  ["choice", pendulum, undefined],
  ["open", heavier, undefined],
  ["answered", pendulum, ramblingAnswer],
  ["long maths", limit, undefined],
] as const)
  test("on a phone the card fits: " + name, async ({ open }) => {
    const { page, form, summary } = await ask(open, question, {
      answer,
      phone: true,
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const box = await (answer ? summary : form).boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  });

test("on a phone targets are big and Return adds a line", async ({ open }) => {
  const { page, form, submit, thinking, summary, answers, ui, radio, slider } = await ask(open, pendulum, { phone: true, speech: "ok" });
  for (const target of [
    ...(await form.getByRole("radiogroup").locator("label").all()),
    submit,
    form.getByRole("button", { name: "Think aloud" }),
  ])
    expect((await target.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await expect(page.getByText("Enter to submit")).not.toBeVisible();
  await ui.option("It doubles").tap();
  await expect(radio("B: It doubles")).toBeChecked();
  await thinking.tap();
  await page.keyboard.type("first");
  await page.keyboard.press("Enter");
  await page.keyboard.type("second");
  await expect(thinking).toHaveValue("first\nsecond");
  await expect.poll(answers).toEqual([]);
  await slider.tap();
  await submit.tap();
  await summary.waitFor();
  expect(answers()).toEqual([
    {
      questionId: pendulum.id,
      choice: 1,
      confidence: 50,
      thinking: "first\nsecond",
    },
  ]);
});
