// Something to write in a language being learnt: the card of each task, and what
// the app makes of the answer before the teacher has read it.
import { expect, go, noOverflow, stream, test } from "../support/app";
import { askToWrite } from "../support/lesson";
import { ask, seen } from "../support/questions";
import { checkedEvent, writes } from "../support/writing";

test("a sentence to translate: the field has the focus, Enter checks it, and the result is there before the reply", async ({ open }) => {
  const { page, form, field, summary, question } = await askToWrite(open, "translate", { live: true });
  await form.getByText("Write this in Vietnamese").waitFor();
  await form.getByText("I drink coffee with milk.").waitFor();
  await expect(field).toBeFocused();
  // Nothing puts marks in, or ruins the words.
  for (const [name, value] of Object.entries({ lang: "vi", dir: "auto", autocorrect: "off", autocapitalize: "off", autocomplete: "off", spellcheck: "false" })) await expect(field).toHaveAttribute(name, value);
  await page.keyboard.type("Tôi uông cà phê sửa");
  await page.keyboard.press("Enter");
  await expect(summary.getByRole("status")).toHaveText("Checking");
  await expect(summary).toBeFocused();
  await stream(page, checkedEvent(question, { text: "Tôi uông cà phê sửa" }));
  await expect(summary.getByRole("status")).toHaveText("Right words, look at the marks");
  // The right form stands above each wrong one, and both are told to a screen reader.
  expect((await seen(summary)).split("\n").filter(Boolean)).toEqual(["Write this in Vietnamese", "I drink coffee with milk.", "Right words, look at the marks", "Tôi", "uống", "uông", "cà", "phê", "sữa", "sửa", "Tôi uống cà phê sữa."]);
  await expect(summary).toContainText("You wrote “uông”, it is “uống”. You wrote “sửa”, it is “sữa”.");
  await expect(page.getByRole("log").getByText("Look at the tone")).toHaveCount(0);
  await stream(page, { type: "text", text: "Look at the tone of the verb." }, { type: "done", messageId: "m_reply0001", usd: 0.01 }, null);
  await page.getByText("Look at the tone of the verb.").waitFor();
  await expect(summary.getByRole("status")).toHaveText("Right words, look at the marks");
});

test("a sentence to understand can be heard, and is answered in one's own language", async ({ open }) => {
  const { page, db, field, check, listen, summary, answers } = await askToWrite(open, "understand");
  await expect(field).not.toHaveAttribute("lang");
  await listen.click();
  await expect.poll(() => db.said).toEqual(["vi: Tôi không uống nước."]);
  await field.fill("I don't drink water");
  await check.click();
  await expect(summary.getByRole("status")).toHaveText("Right");
  await expect(summary).toContainText("I don’t drink water.");
  expect(answers()).toEqual([{ questionId: "q_Understand01", text: "I don't drink water" }]);
  await page.getByText("Right, and your reason holds").waitFor();
});

test("a gap is filled inside its sentence, and the whole sentence is sent", async ({ open }) => {
  const { page, form, gap, summary, answers } = await askToWrite(open, "gap");
  await expect(gap()).toBeFocused();
  await expect(gap()).toHaveAttribute("lang", "vi");
  await form.getByText("I like coffee.").waitFor();
  await page.keyboard.type(" thích ");
  await page.keyboard.press("Enter");
  await expect(summary.getByRole("status")).toHaveText("Right");
  await expect(summary).toContainText("Tôi thích cà phê.");
  expect(answers()[0].text).toBe("Tôi thích cà phê.");
});

test("with several gaps, Enter goes to the next one that is empty", async ({ open }) => {
  const { page, gap, answers } = await askToWrite(open, "gap", { more: { question: "Fill the gaps", shown: "Tôi ＿ cà phê ＿." } });
  await expect(gap(1)).toBeFocused();
  await page.keyboard.type("uống");
  await page.keyboard.press("Enter");
  await expect(gap(2)).toBeFocused();
  expect(answers()).toEqual([]);
  await page.keyboard.type("sữa");
  await page.keyboard.press("Enter");
  await expect.poll(() => answers()[0]?.text).toBe("Tôi uống cà phê sữa.");
});

test("an empty answer isn’t sent, and somebody who is stuck can see it", async ({ open }) => {
  const { page, form, field, check, show, summary, answers } = await askToWrite(open, "translate");
  await expect(check).toHaveAttribute("aria-disabled", "true");
  await page.keyboard.press("Enter");
  await form.getByText("Write something first.").waitFor();
  await field.fill("Tôi");
  await expect(form.getByText("Write something first.")).toHaveCount(0);
  // Not while an input method is still putting a letter together.
  await field.dispatchEvent("keydown", { key: "Enter", isComposing: true, bubbles: true });
  expect(answers()).toEqual([]);
  await show.click();
  await expect(summary.getByRole("status")).toHaveText("Here it is");
  await expect(summary).toContainText("Tôi uống cà phê sữa.");
  expect(answers()).toEqual([{ questionId: "q_Translate001", pass: "show" }]);
  await expect(summary).toBeFocused();
});

test("what isn’t clearly right or wrong is shown beside a right answer, without a verdict", async ({ open }) => {
  const { field, check, summary } = await askToWrite(open, "translate");
  await field.fill("Tôi muốn sữa và cà phê");
  await check.click();
  await expect(summary.getByRole("status")).toHaveText("Compare");
  for (const words of ["You wrote", "Tôi muốn sữa và cà phê", "One right answer", "Tôi uống cà phê sữa."]) await summary.getByText(words, { exact: true }).waitFor();
});

test("what was typed is kept: when it isn’t taken, in another chat, and after a reload", async ({ open }) => {
  const { page, db, field, check, summary } = await askToWrite(open, "translate");
  db.answerMode = "limit";
  await field.fill("Tôi uống cà phê sữa");
  await check.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  await expect(field).toHaveValue("Tôi uống cà phê sữa");
  await expect(field).toBeFocused();
  await go(page, "/c/c_PrimeSeed001");
  await expect(field).toHaveCount(0);
  await go(page, "/c/c_Pendulum0001");
  await expect(field).toHaveValue("Tôi uống cà phê sữa");
  await page.reload();
  await expect(field).toHaveValue("Tôi uống cà phê sữa");
  await check.click();
  await expect(summary.getByRole("status")).toHaveText("Right");
  // Once it is sent, nothing of it stays behind.
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes("write:")))).toEqual([]);
});

test("the next card takes the focus, unless somebody is writing something else", async ({ open }) => {
  const { page, ui, form, field, question } = await askToWrite(open, "understand", { live: true });
  await expect(field).toBeFocused();
  await page.keyboard.type("I don't drink water");
  await page.keyboard.press("Enter");
  await ui.stop.waitFor();
  const next = async (id: string) => {
    const { fresh, ...card } = writes.translate;
    await stream(page, { type: "text", text: "Good." }, { type: "question", question: { ...card, id } });
    await form.getByText("Write this in Vietnamese").waitFor();
    // Not before it takes an answer.
    await expect(field).toBeDisabled();
    await stream(page, { type: "done", messageId: "m_" + id, usd: 0.01 }, null);
    await expect(field).toBeEnabled();
  };
  await stream(page, checkedEvent(question, { text: "I don't drink water" }));
  await next("q_NextCard0001");
  await expect(field).toBeFocused();
  await page.keyboard.type("Tôi uống cà phê sữa");
  await page.keyboard.press("Enter");
  await ui.stop.waitFor();
  await ui.message.fill("Wait, what does");
  await next("q_NextCard0002");
  await expect(ui.message).toBeFocused();
  await expect(ui.message).toHaveValue("Wait, what does");
});

test("a reply in the chat closes the card, and so does the teacher going on", async ({ open }) => {
  const { summary } = await askToWrite(open, "translate", { typed: "Can we do something else?" });
  await summary.getByText("Replied in chat").waitFor();
  await expect(summary).toContainText("I drink coffee with milk.");
});

test("on a phone the card fits, and leaves the keyboard closed until it is touched", async ({ open }) => {
  const { page, field, check, summary } = await askToWrite(open, "translate", { phone: true, answer: undefined });
  await expect(check).toBeVisible();
  await page.waitForTimeout(200);
  await expect(field).not.toBeFocused();
  await noOverflow(page);
  await field.tap();
  await page.keyboard.type("Tôi uông cà phê sửa");
  // There a sentence is one line too, so its key is the button.
  await page.keyboard.press("Enter");
  await expect(summary.getByRole("status")).toHaveText("Right words, look at the marks");
  await noOverflow(page);
});

test("a long sentence wraps in the card and in its result", async ({ open }) => {
  const long = "Hôm nay trời đẹp quá nên chúng mình đi uống cà phê ở gần Hồ Gươm nhé";
  const phrase = { lang: "vi", text: long, meaning: "The weather is so lovely today, let’s go for a coffee near Hoàn Kiếm Lake" };
  const question = { ...writes.translate, fresh: undefined, shown: phrase.meaning };
  const parts = long.split(" ").map((word, i) => (i % 5 === 2 ? { text: "troi", for: word, why: "mark" as const } : { text: word }));
  const { page, summary } = await ask(open, question, { phone: true, answer: { text: long, check: { how: "marks", right: long, parts, phrase } } });
  await summary.waitFor();
  await noOverflow(page);
});
