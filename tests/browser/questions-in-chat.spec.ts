import { expect, go, noOverflow, quiz, test } from "../support/app";

test("the teacher asks a question, and the answer goes back with confidence and thinking", async ({ open }) => {
  const { page, ui, db, submit } = await quiz(open, { clock: "flow" });
  await page.getByPlaceholder("Answer above or here").waitFor();
  await ui.option("its prime factors are new").click();
  await page.getByRole("slider").fill("80");
  await page.getByRole("textbox", { name: "Your thinking" }).fill("30031 is 59 times 509");
  // Refused before it was stored: the card reopens as it was.
  db.answerMode = "limit";
  await submit.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  await submit.waitFor();
  await expect(page.getByRole("textbox", { name: "Your thinking" })).toHaveValue("30031 is 59 times 509");
  // A second send right after the first is ignored.
  await page.clock.runFor(1100);
  await submit.click();
  await page.getByText("Right, and your reason holds").waitFor();
  const { questionId, ...answer } = db.turns.at(-1).answer;
  expect(questionId).toMatch(/^q_/);
  expect(answer).toEqual({
    choice: 1,
    confidence: 80,
    thinking: "30031 is 59 times 509",
  });
  expect(db.turns.at(-1).text).toBe(undefined);
  await expect(submit, "the card collapsed").toHaveCount(0);
  await expect(ui.sent, "the answer has no bubble of its own").toHaveCount(1);
  // Once the answer is assessed the page asks after the job that reads it.
  await expect.poll(() => db.jobCalls).toBe(1);
  db.still = true;
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.getByRole("menuitem", { name: "Update graph from my answers" }).click();
  await page.getByText("Checking your answers for what you understand and what’s still to learn. Follow along in Library.").waitFor();
  const nav = ui.nav;
  await nav.getByRole("link", { name: /^Library/ }).click();
  await page.getByText(/(Checking|Waiting to check) your answers in/).waitFor();
  // A proposition links to the question card, which is found and highlighted.
  const card = db.chats.find((c) => c.messages.some((m) => m.answer)).messages.find((m) => m.question);
  await go(page, "/c/" + db.turns.at(-1).chatId + "/" + card.id);
  await ui.stored(card.id, true).waitFor();
  await page.reload();
  await page.getByText("Right, and your reason holds").waitFor();
  await expect(submit).toHaveCount(0);
  await expect(page.getByText("B · 80 % confident")).toHaveCount(0);
});

test("a question can be replied to in the chat, and a failed reply keeps the answer", async ({ open }) => {
  const { page, ui, db, submit } = await quiz(open);
  await ui.message.fill("Just tell me about Euclid");
  await ui.message.press("Enter");
  await page.getByText("Replied in chat").first().waitFor();
  await expect(page.getByText("Skipped")).toHaveCount(0);
  await page
    .getByText(/^Not directly|Euclid proved/)
    .first()
    .waitFor();
  await ui.message.fill("Another quiz please");
  await ui.message.press("Enter");
  await ui.option("its prime factors are new").click();
  await page.getByRole("slider").fill("70");
  db.answerMode = "fail";
  await submit.click();
  await page.getByText("Replies are busy right now").waitFor();
  await expect(submit, "the stored answer stays").toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit message" })).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => db.turns.at(-1).text).toBe("Please continue.");
  await page
    .getByText(/^Not directly/)
    .last()
    .waitFor();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
});

test("a question card fits a phone", async ({ open }) => {
  const { page, ui } = await quiz(open, { phone: true });
  await noOverflow(page);
  const [card, view] = [await page.getByRole("form", { name: "Question" }).boundingBox(), await ui.scroller.boundingBox()];
  expect(card.y, "the question starts in view").toBeGreaterThanOrEqual(view.y);
});

test("the answer can be typed when the reply ends right after its question", async ({ open }) => {
  const question = { id: "q_TypeRightAway", kind: "open", question: "What does it leave?", confidence: false };
  const { page, ui } = await open({ pad: "closed", reply: () => [{ type: "text", text: "So." }, { type: "question", question }, { type: "done", messageId: "m_TypeRightAw1", usd: 0 }] });
  await ui.message.fill("hello");
  await ui.send.click();
  const answer = page.getByRole("form", { name: "Question" }).getByRole("textbox");
  await answer.click();
  await page.keyboard.type("It leaves one.");
  await expect(answer).toHaveValue("It leaves one.");
});
