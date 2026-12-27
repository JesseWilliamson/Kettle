import { expect, line, test, tooWide, turn, word } from "./app";

test("a first day: start, meet a word, know it, write it", async ({ page, start }) => {
  await start();
  await page.getByRole("button", { name: "Start Vietnamese" }).click();
  await page.getByRole("link", { name: /cards/i }).first().click();
  await expect(page.getByText("8 left")).toBeVisible();
  // Every word is shown first, then asked for its meaning, then in writing.
  const asked: string[] = [];
  const meanings = new Map<string, string>();
  for (let i = 0; i < 60 && !(await page.getByRole("heading", { name: "8 words, each ended right" }).isVisible()); i++) {
    const card = (await page.locator("p.label", { hasText: /new word|mean|write/ }).elementHandle())!;
    const kind = (await card.innerText()).toLowerCase();
    if (kind.includes("a new word")) {
      const [text, meaning] = await page.locator("p.label + p, p.label + p + p").allInnerTexts();
      meanings.set(meaning, text);
      asked.push("meet " + text);
      await page.getByRole("button", { name: "Next" }).dblclick({ noWaitAfter: true });
    } else if (kind.includes("mean")) {
      asked.push("mean " + (await page.locator("p.label + p").innerText()));
      await page.getByRole("button", { name: "Show the meaning" }).click();
      await page.getByRole("button", { name: "Knew it" }).click();
    } else {
      const text = meanings.get(await page.locator("p.label + p").innerText())!;
      asked.push("write " + text);
      await page.getByLabel("The word").fill(text);
      await page.getByRole("button", { name: "Check" }).click();
      await expect(page.getByText("Right", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Next" }).click();
    }
    await card.waitForElementState("hidden");
  }
  await expect(page.getByRole("heading", { name: "8 words, each ended right" })).toBeVisible();
  for (const text of meanings.values()) expect(asked.filter((a) => a.endsWith(" " + text)).map((a) => a.split(" ")[0])).toEqual(["meet", "mean", "write"]);
  await page.reload();
  await expect(page.getByRole("heading", { name: "No cards right now" })).toBeVisible();
});

test("a slip in the marks gets a hint before the answer", async ({ page, start }) => {
  await start(90);
  await page.goto("/cards");
  await expect(page.getByText("How do you write it?")).toBeVisible();
  await expect(page.getByText("one", { exact: true })).toBeVisible();
  const field = page.getByLabel("The word");
  await field.fill("mot");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Every letter is right. Look at the marks.")).toBeVisible();
  await expect(page.getByText("một", { exact: true })).toHaveCount(0);
  // The keys under the field write what a keyboard hasn't got.
  await field.fill("m");
  await page.getByRole("button", { name: "ô", exact: true }).click();
  await page.getByRole("button", { name: "Tone as in ạ" }).click();
  await field.press("t");
  await expect(field).toHaveValue("một");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Right", { exact: true })).toBeVisible();
});

test("a conversation sends what is known, teaches one word, and hints at a slip", async ({ page, claude, start }) => {
  await start(90);
  claude.answers.talk = [
    turn([line("Chào anh/you", "Hello.")], { goal: "Say hello." }),
    turn([line("Anh/you thích/like đậu_phụ/tofu không?/(question)", "Do you like tofu?")], { slip: { said: "tôi khoe", hint: "Look at the mark on the second word.", better: "Tôi khỏe." }, added: [word("đậu phụ", "tofu", "groceries")], coverage: { words: 4, met: 3, unmet: ["đậu phụ"] } }),
  ];
  await page.goto("/talk");
  await page.getByRole("button", { name: "Begin" }).click();
  await page.getByLabel("Your answer").fill("tôi khoe");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Look at the mark on the second word.")).toBeVisible();
  await expect(page.getByText("Tôi khỏe.")).toHaveCount(0);
  await page.getByRole("button", { name: "Show it put right" }).click();
  await expect(page.getByText("Tôi khỏe.")).toBeVisible();
  await expect(page.getByText("4 words, 75 % met before")).toBeVisible();
  const { body } = claude.asked[1];
  expect(body.met.length).toBeGreaterThanOrEqual(90);
  expect(body.met).toContain("tôi");
  // It is there after a reload, and its new word is among the learner's words.
  await page.reload();
  await expect(page.getByText("tôi khoe", { exact: true })).toBeVisible();
  await page.goto("/words");
  await expect(page.getByRole("button", { name: "đậu phụ", exact: true })).toBeVisible();
});

test("an answer that fails is asked for again, and the message is kept", async ({ page, claude, start }) => {
  await start(90);
  claude.answers.talk = [turn([line("Chào anh/you", "Hello.")])];
  await page.goto("/talk");
  await page.getByRole("button", { name: "Begin" }).click();
  await page.getByLabel("Your answer").fill("tôi đi chợ");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Claude couldn’t answer just now. Try again.")).toBeVisible();
  await expect(page.getByText("tôi đi chợ")).toBeVisible();
  claude.answers.talk = [turn([line("Tốt/good", "Good.")])];
  await page.getByRole("button", { name: /again/i }).click();
  await expect(page.getByRole("button", { name: /^Tốt/ })).toBeVisible();
});

test("the fluency round waits for 30 known words", async ({ page, start }) => {
  await start(12);
  await page.goto("/talk");
  await expect(page.getByRole("radio", { name: /Fluency round/ })).toBeDisabled();
  await expect(page.getByText(/Opens at 30 known words/)).toBeVisible();
  await page.goto("/read");
  await expect(page.getByText("Stories begin at 20 words. You’ve met 12.")).toBeVisible();
});

test("a story is told from known words and stays", async ({ page, claude, start }) => {
  await start(90);
  claude.answers.story = [{ title: "Con mèo", lines: [line("Con/animal mèo/cat ngủ/sleep", "The cat sleeps.")], added: [], coverage: { words: 3, met: 2, unmet: ["ngủ"] } }];
  await page.goto("/read");
  await page.getByRole("button", { name: "Write a story" }).click();
  await expect(page.getByRole("heading", { name: "Con mèo" })).toBeVisible();
  expect(claude.asked[0].body.fresh.length).toBeLessThanOrEqual(2);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Con mèo" })).toBeVisible();
});

test("without Claude the cards still work and the rest says why", async ({ page, claude, start }) => {
  claude.ready = "signed-out";
  await start(90);
  await page.goto("/talk");
  await expect(page.getByRole("button", { name: "Begin" })).toBeDisabled();
  await page.goto("/cards");
  await expect(page.getByLabel("The word")).toBeVisible();
});

test("on a phone nothing is wider than the page", async ({ page, start }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await start(90);
  for (const at of ["/", "/cards", "/talk", "/read", "/words", "/method", "/settings"]) {
    await page.goto(at);
    await page.locator("main h1, main form").first().waitFor();
    expect(await tooWide(page), at).toBeLessThanOrEqual(0);
  }
});
