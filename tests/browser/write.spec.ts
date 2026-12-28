// Something to write in a language being learnt: the card of each task, and what
// the app makes of the answer before the teacher has read it.
import { expect, go, noOverflow, stream, test } from "../support/app";
import { drawing } from "../support/draw";
import { learner, sayHello, speaking } from "../support/ear";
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
  await expect(summary.getByRole("status")).toHaveText("Right letters, look at the marks");
  // The right form stands above each wrong one, and both are told to a screen reader.
  expect((await seen(summary)).split("\n").filter(Boolean)).toEqual(["Write this in Vietnamese", "I drink coffee with milk.", "Right letters, look at the marks", "Tôi", "uống", "uông", "cà", "phê", "sữa", "sửa", "Tôi uống cà phê sữa."]);
  await expect(summary).toContainText("You wrote “uông”, it is “uống”. You wrote “sửa”, it is “sữa”.");
  await expect(page.getByRole("log").getByText("Look at the tone")).toHaveCount(0);
  await stream(page, { type: "text", text: "Look at the tone of the verb." }, { type: "done", messageId: "m_reply0001", usd: 0.01 }, null);
  await page.getByText("Look at the tone of the verb.").waitFor();
  await expect(summary.getByRole("status")).toHaveText("Right letters, look at the marks");
});

test("a sentence to understand can be heard, and is answered in one's own language", async ({ open }) => {
  const { page, db, field, check, listen, summary, answers } = await askToWrite(open, "understand");
  // There the browser helps as it does everywhere: it puts in the apostrophes on a phone.
  for (const name of ["lang", "autocorrect", "autocapitalize", "spellcheck"]) await expect(field).not.toHaveAttribute(name);
  await listen.click();
  await expect.poll(() => db.said).toEqual(["vi: Tôi không uống nước."]);
  await field.fill("I don't drink water");
  await check.click();
  await expect(summary.getByRole("status")).toHaveText("Right");
  await expect(summary).toContainText("I don’t drink water.");
  expect(answers()).toEqual([{ questionId: "q_Understand01", text: "I don't drink water" }]);
  await page.getByText("Right, and your reason holds").waitFor();
  // The sentence is a phrase like any other now.
  await summary.getByRole("button", { name: "Tôi không uống nước." }).click();
  const about = page.getByRole("dialog");
  await expect(about).toContainText("I don’t drink water.");
  await about.getByRole("button", { name: "Practise" }).click();
  await page.getByRole("region", { name: "Practise “Tôi không uống nước.”" }).waitFor();
});

test("a gap is filled inside its sentence, and the whole sentence is sent", async ({ open }) => {
  const { page, form, gap, summary, answers } = await askToWrite(open, "gap");
  await expect(gap()).toBeFocused();
  await expect(gap()).toHaveAttribute("lang", "vi");
  await expect(gap(), "it is known what is around it").toHaveAccessibleDescription(/^Tôi .*cà phê\. I like coffee\.$/);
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
  // Safari says that the composition is over before it sends the key that ended it.
  await field.dispatchEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true });
  expect(answers()).toEqual([]);
  await show.click();
  await expect(summary.getByRole("status")).toHaveText("Here it is");
  await expect(summary).toContainText("Tôi uống cà phê sữa.");
  expect(answers()).toEqual([{ questionId: "q_Translate001", pass: "show" }]);
  await expect(summary).toBeFocused();
});

/** All that is on the page: its text, what assistive technology is told, and what is in its fields. */
const everything = (page: any) => page.evaluate(() => document.documentElement.outerHTML + [...document.querySelectorAll("input, textarea")].map((field: any) => field.value).join(" "));

test("what is only to be heard is nowhere on the page before the answer", async ({ open }) => {
  // Nobody has touched the page yet, so the browser wouldn't let it speak by itself.
  const untouched = ";Object.defineProperty(navigator, 'userActivation', { value: { hasBeenActive: false } })";
  const { page, db, field, listen, summary } = await askToWrite(open, "dictation", { init: speaking().init + untouched });
  await expect(field).toBeFocused();
  await page.waitForTimeout(300);
  expect(db.said).toEqual([]);
  await listen.click();
  await expect.poll(() => db.said).toEqual(["question: q_Dictation001"]);
  expect(await everything(page)).not.toMatch(/Hôm nay|lovely/);
  await listen.click();
  await field.fill("Hôm nay trơi đẹp");
  await page.keyboard.press("Enter");
  await expect(summary.getByRole("status")).toHaveText("Right letters, look at the marks");
  await expect(summary).toContainText("Hôm nay trời đẹp.");
  await expect(summary).toContainText("The weather is lovely today.");
  // Heard again it comes from this page.
  expect(db.said).toEqual(["question: q_Dictation001"]);
});

test("a card to listen to says it by itself, once, and Enter says it again", async ({ open }) => {
  const { page, ui, db, form, field, question } = await askToWrite(open, "understand", { live: true });
  await page.keyboard.type("I don't drink water");
  await page.keyboard.press("Enter");
  await ui.stop.waitFor();
  await stream(page, checkedEvent(question, { text: "I don't drink water" }), { type: "question", question: writes.listen });
  await form.getByText("Listen. What does it mean?").waitFor();
  // Not before the teacher has finished.
  expect(db.said).toEqual([]);
  await stream(page, { type: "done", messageId: "m_listen00001", usd: 0.01 }, null);
  await expect.poll(() => db.said).toEqual(["question: q_Listening001"]);
  await expect(field).toBeFocused();
  await expect(field).not.toHaveAttribute("lang");
  const stop = form.locator("button[title=Stop]");
  await expect(stop).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(stop).toBeVisible();
  await expect(stop).toHaveCount(0);
  await go(page, "/c/c_PrimeSeed001");
  await go(page, "/c/c_Pendulum0001");
  await expect(field).toBeFocused();
  await page.waitForTimeout(300);
  await expect(stop).toHaveCount(0);
  expect(db.said).toEqual(["question: q_Listening001"]);
});

test("somebody who can’t listen now says so, and the next card stays quiet", async ({ open }) => {
  const { page, ui, db, form, later, summary } = await askToWrite(open, "listen", { live: true });
  await later.click();
  await summary.getByText("Not now").waitFor();
  await ui.stop.waitFor();
  const before = [...db.said];
  await stream(page, { type: "text", text: "Then we write." }, { type: "question", question: writes.dictation }, { type: "done", messageId: "m_quiet000001", usd: 0.01 }, null);
  await form.getByText("Write what you hear").waitFor();
  await page.waitForTimeout(400);
  expect(db.said).toEqual(before);
});

test("whoever listens after all has the next cards say themselves again", async ({ open }) => {
  const { page, ui, db, form, listen, later } = await askToWrite(open, "listen", { live: true });
  await later.click();
  await ui.stop.waitFor();
  const reply = (id: string, question: object) => stream(page, { type: "text", text: "On we go." }, { type: "question", question }, { type: "done", messageId: "m_" + id, usd: 0.01 }, null);
  await reply("hush00000001", { ...writes.translate, id: "q_Hushed000001" });
  await form.getByText("I drink coffee with milk.").waitFor();
  await page.waitForTimeout(300);
  expect(db.said).toEqual(["question: q_Listening001"]);
  await form.getByRole("button", { name: "Hear sữa" }).click();
  await expect.poll(() => db.said).toEqual(["question: q_Listening001", "vi: sữa"]);
  await form.getByRole("button", { name: "Show answer" }).click();
  await ui.stop.waitFor();
  await reply("hush00000002", writes.dictation);
  await expect.poll(() => db.said).toContain("question: q_Dictation001");
  await expect(listen).toBeVisible();
});

test("where nothing can speak the language, the card says so and lets them go on", async ({ open }) => {
  const { page, form, field, later, listen, answers } = await askToWrite(open, "dictation", { service: undefined, more: { say: "Hôm nay trời đẹp." } });
  await form.getByText("This browser has no voice for Vietnamese").waitFor();
  await expect(field.or(listen)).toHaveCount(0);
  expect(await everything(page)).not.toContain("Hôm nay");
  await later.click();
  await expect.poll(answers).toEqual([{ questionId: "q_Dictation001", pass: "later" }]);
});

test("a word is copied by hand, and the drawing alone is the answer", async ({ open }) => {
  const { page, db, form, field, check, summary } = await askToWrite(open, "copy");
  const pad = drawing(page);
  await expect(field).toHaveCount(0);
  await expect(form.getByRole("button", { name: "Open the whiteboard" })).toBeFocused();
  await expect(check).toHaveAttribute("aria-disabled", "true");
  await check.click({ force: true });
  await form.getByText("Write it on the whiteboard first.").waitFor();
  await page.keyboard.press("Shift+Tab");
  await form.getByRole("button", { name: "Open the whiteboard" }).click();
  await pad.ready();
  await pad.block();
  await form.getByRole("img", { name: "What you wrote by hand" }).waitFor();
  await check.click();
  await expect(summary.getByRole("status")).toHaveText("Compare");
  await expect(summary.getByRole("button", { name: /^Open your drawing/ })).toBeVisible();
  await expect(summary).toContainText("đường");
  const { answer, drawing: sent } = db.turns.at(-1);
  expect(answer).toEqual({ questionId: "q_CopyThis0001" });
  expect(sent.images).toHaveLength(1);
});

test("the next answer by hand begins on a clean sheet", async ({ open }) => {
  const { page, ui, form, check, question } = await askToWrite(open, "copy", { live: true });
  const pad = drawing(page);
  await form.getByRole("button", { name: "Open the whiteboard" }).click();
  await pad.ready();
  await pad.block();
  await check.click();
  await ui.stop.waitFor();
  await stream(page, checkedEvent(question, {}), { type: "question", question: { ...question, id: "q_CopyNext0001", shown: "sữa" } }, { type: "done", messageId: "m_copy0000001", usd: 0.01 }, null);
  await expect(form.getByText("sữa")).toBeVisible();
  await expect(pad.surface.getByText("Sent. Undo brings it back.")).toBeVisible();
  await expect(check).toHaveAttribute("aria-disabled", "true");
});

test("writing by hand and back: each way sends only its own", async ({ open }) => {
  const { page, db, form, field, check, answers } = await askToWrite(open, "translate");
  const pad = drawing(page);
  const [byHand, typing] = ["Write by hand", "Type instead"].map((name) => form.getByRole("button", { name }));
  await field.fill("Tôi uống");
  await byHand.click();
  await pad.ready();
  await expect(field).toHaveCount(0);
  await pad.block();
  await form.getByRole("img", { name: "What you wrote by hand" }).waitFor();
  await typing.click();
  await expect(field).toBeFocused();
  await expect(field).toHaveValue("Tôi uống");
  await check.click();
  await expect.poll(answers).toEqual([{ questionId: "q_Translate001", text: "Tôi uống" }]);
  expect(db.turns.at(-1).drawing).toBeUndefined();
});

test("who begins to draw answers by hand, unless the card is for typing", async ({ open }) => {
  const { form, field, page } = await askToWrite(open, "dictation", { pad: undefined });
  const pad = drawing(page);
  await pad.ready();
  await expect(field).toBeVisible();
  await pad.block();
  await expect(form.getByRole("button", { name: "Type instead" })).toBeVisible();
  await expect(field).toHaveCount(0);
});

test("sentences of one’s own have several lines, and the teacher judges them", async ({ open }) => {
  const { page, field, summary, answers } = await askToWrite(open, "own");
  await expect(field).toBeFocused();
  await page.keyboard.type("Buổi sáng tôi uống cà phê.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Tôi không uống sữa.");
  expect(answers()).toEqual([]);
  await page.keyboard.press("ControlOrMeta+Enter");
  await summary.getByText("Answered").waitFor();
  await expect(summary.getByRole("status")).toHaveCount(0);
  await expect.poll(answers).toEqual([{ questionId: "q_OwnWords0001", text: "Buổi sáng tôi uống cà phê.\nTôi không uống sữa." }]);
});

test("a new word stands above the task and says itself once", async ({ open }) => {
  const { page, db, form, field, summary, check } = await askToWrite(open, "translate", { fresh: true });
  const news = form.getByRole("region", { name: "New words" });
  await expect(news.getByRole("listitem")).toHaveCount(1);
  await expect(news).toContainText("milk");
  await expect.poll(() => db.said).toEqual(["vi: sữa"]);
  // It is an introduction: the task still has the focus.
  await expect(field).toBeFocused();
  await news.getByRole("button", { name: "Hear sữa" }).click();
  await expect(field).toBeFocused();
  await page.reload();
  await expect(field).toBeFocused();
  await page.waitForTimeout(400);
  // Here again it would have been asked for anew.
  expect(db.said).toEqual(["vi: sữa"]);
  await field.fill("Tôi uống cà phê sữa");
  await check.click();
  // It can be looked up later.
  await expect(summary.getByRole("button", { name: "sữa", exact: true })).toBeVisible();
  await expect(summary).toContainText("New");
});

test("the new words of something to hear are said with it, and a pattern has nothing to say", async ({ open }) => {
  const fresh = [{ word: "năm (year)", meaning: "year" }, { word: "là + noun", meaning: "is", kind: "grammar" }, { word: "Anna", meaning: "a name", kind: "name" }];
  const { db, form } = await askToWrite(open, "listen", { more: { fresh } });
  // They are fetched together and played one after the other.
  await expect.poll(() => [...db.said].sort()).toEqual(["question: q_Listening001", "vi: Anna", "vi: năm"]);
  const rows = form.getByRole("region", { name: "New words" }).getByRole("listitem");
  await expect(rows.nth(1).getByRole("button")).toHaveCount(1);
  // Nobody has to learn a name.
  await expect(rows.nth(2).getByRole("button", { name: "I know this" })).toHaveCount(0);
});

test("somebody who knows a new word says so, and can take it back", async ({ open }) => {
  const { page, db, form, field } = await askToWrite(open, "translate", { fresh: true });
  const news = form.getByRole("region", { name: "New words" });
  const of = (word: string) => db.words.vi.find((w: any) => w.word === word).status;
  await field.press("Shift+Tab");
  await expect(news.getByRole("button", { name: "I know this" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(news).toContainText("You know this");
  expect(of("sữa")).toBe("known");
  await news.getByRole("button", { name: "Undo" }).click();
  await expect(news.getByRole("button", { name: "I know this" })).toBeVisible();
  expect(of("sữa")).toBe("new");
  await expect(news).not.toContainText("You know this");
});

test("a word of a language that they don’t learn is on no list", async ({ open }) => {
  const { form } = await askToWrite(open, "copy", { more: { lang: "fr", shown: "merci", fresh: [{ word: "merci", meaning: "thank you" }] } });
  const news = form.getByRole("region", { name: "New words" });
  await expect(news.getByRole("button", { name: "Hear merci" })).toBeVisible();
  await expect(news.getByRole("button")).toHaveCount(1);
});

test("new words that can’t be heard begin where their heading does", async ({ open }) => {
  const { form } = await askToWrite(open, "translate", { fresh: true, service: undefined, phone: true });
  const news = form.getByRole("region", { name: "New words" });
  const x = async (text: string) => (await news.getByText(text, { exact: true }).boundingBox())!.x;
  expect(await x("sữa")).toBe(await x("New"));
});

test("new words stay quiet for somebody who turned that off", async ({ open }) => {
  const db = learner();
  db.learning[0].quiet = true;
  const { page, form } = await askToWrite(open, "translate", { fresh: true, db });
  await form.getByRole("button", { name: "Hear sữa" }).waitFor();
  await page.waitForTimeout(400);
  expect(db.said).toEqual([]);
});

test("a phrase to say brings in its new words the same way", async ({ open }) => {
  const question = { ...sayHello, fresh: [{ word: "chào", meaning: "to greet; hello" }] };
  const { db, form, summary } = await ask(open, question, speaking());
  await expect(form.getByRole("region", { name: "New words" })).toContainText("to greet; hello");
  await expect.poll(() => db.said).toEqual(["vi: chào"]);
  await form.getByRole("button", { name: "Not now" }).click();
  await expect(summary).toContainText("Not now");
  await expect(summary.getByRole("button", { name: "chào", exact: true })).toBeVisible();
});

test("letters and tones go in with the mouse, where they belong, and typing goes on", async ({ open }) => {
  const { page, form, field, check, answers } = await askToWrite(open, "translate");
  const keys = form.getByRole("toolbar", { name: "Letters" });
  const key = (name: string) => keys.getByRole("button", { name, exact: true });
  await page.keyboard.type("T");
  await key("ô").click();
  await page.keyboard.type("i u");
  await key("ô").click();
  await page.keyboard.type("ng");
  await key("Tone: ngã, broken, rising").click();
  await expect(field).toHaveValue("Tôi uỗng");
  // Another tone takes its place, also after the space.
  await page.keyboard.type(" ");
  await key("Tone: sắc, rising").click();
  await page.keyboard.type("cà phê ");
  await key("đ").click({ modifiers: ["Shift"] });
  await expect(field).toHaveValue("Tôi uống cà phê Đ");
  await expect(field).toBeFocused();
  // As if it had been typed: Undo takes it back.
  await page.keyboard.press("ControlOrMeta+z");
  await expect(field).toHaveValue("Tôi uống cà phê ");
  await check.click();
  await expect.poll(() => answers()[0]?.text).toBe("Tôi uống cà phê");
});

test("without a mouse: numbers after the letters, or the keys one after the other", async ({ open }) => {
  const { page, form, field, answers, summary } = await askToWrite(open, "translate");
  const hint = form.getByText("Or type e6 for ê");
  await expect(hint).toBeVisible();
  await page.keyboard.type("Toi6 uong61 ca2 phe6 ");
  await expect(field).toHaveValue("Tôi uống cà phê ");
  await page.keyboard.type("s");
  await page.keyboard.press("Tab");
  const key = (name: string) => form.getByRole("button", { name, exact: true });
  await expect(key("ă")).toBeFocused();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowRight");
  await expect(key("ư")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(field).toBeFocused();
  await page.keyboard.type("a");
  // The row is one stop, and remembers where it was.
  await page.keyboard.press("Tab");
  await expect(key("ư")).toBeFocused();
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("Tôi uống cà phê sữa");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(field).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(summary.getByRole("status")).toHaveText("Right");
  expect(answers()[0].text).toBe("Tôi uống cà phê sữa");
  // Whoever has used the numbers a few times needs no word about them.
  await page.reload();
  await expect.poll(() => page.evaluate(() => Object.entries(localStorage).find(([key]) => key.endsWith("letters:numbers"))?.[1])).toBe("5");
});

test("the keys write in the gap that was written in last", async ({ open }) => {
  const { page, form, gap } = await askToWrite(open, "gap", { more: { question: "Fill the gaps", shown: "Tôi ＿ cà phê ＿." } });
  await gap(2).click();
  await page.keyboard.type("sua");
  await form.getByRole("button", { name: "Tone: ngã, broken, rising" }).click();
  await expect(gap(2)).toHaveValue("sũa");
  await page.keyboard.type("7");
  await expect(gap(2)).toHaveValue("sữa");
  await expect(gap(1)).toHaveValue("");
  // The tone goes where it belongs as the word grows.
  await gap(1).click();
  await page.keyboard.type("to1a");
  await expect(gap(1)).toHaveValue("tóa");
  await page.keyboard.type("n ");
  await expect(gap(1)).toHaveValue("toán ");
});

test("another script needs its own keyboard, which the card says until there is one", async ({ open }) => {
  const { page, form, field } = await askToWrite(open, "translate", { more: { lang: "ja", question: "Write this in Japanese" } });
  const hint = form.getByText("To type Japanese, add its keyboard in your device’s settings. Or write it by hand.");
  await hint.waitFor();
  await expect(form.getByRole("toolbar", { name: "Letters" })).toHaveCount(0);
  await field.fill("コ");
  await expect(hint).toHaveCount(0);
  await field.fill("");
  await page.reload();
  await field.waitFor();
  await expect(hint).toHaveCount(0);
});

test("on a narrow card the hint about the numbers stands below the keys", async ({ open }) => {
  const { page, form } = await askToWrite(open, "translate");
  await page.setViewportSize({ width: 440, height: 760 });
  const [keys, hint] = [form.getByRole("toolbar", { name: "Letters" }), form.getByText("Or type")];
  await expect(hint).toBeVisible();
  const [above, below] = [(await keys.boundingBox())!, (await hint.boundingBox())!];
  expect(below.y).toBeGreaterThanOrEqual(above.y + above.height - 1);
  await noOverflow(page);
});

test("on a phone the letters are one row that scrolls, and each is large enough", async ({ open }) => {
  const { page, form, field } = await askToWrite(open, "translate", { phone: true });
  const keys = form.getByRole("toolbar", { name: "Letters" });
  await field.tap();
  await page.keyboard.type("sua");
  const last = keys.getByRole("button").last();
  await last.scrollIntoViewIfNeeded();
  for (const at of [keys.getByRole("button").first(), last]) {
    const { width, height } = (await at.boundingBox())!;
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(38);
  }
  await last.tap();
  await expect(field).toHaveValue("sụa");
  await expect(field).toBeFocused();
  await noOverflow(page);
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

test("what they had written is still there when they ask something in the chat first", async ({ open }) => {
  const { page, ui, field, summary } = await askToWrite(open, "own");
  await field.fill("Mẹ tôi uống cà phê.\nBố tôi");
  await ui.message.fill("How do I say tea?");
  // Only the end of what an input method was composing, here too.
  await ui.message.dispatchEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true });
  await expect(ui.message).toHaveValue("How do I say tea?");
  await ui.message.press("Enter");
  await summary.getByText("Replied in chat").waitFor();
  await expect(summary).toContainText("Mẹ tôi uống cà phê.\nBố tôi");
  await expect(ui.replies).toHaveCount(2);
  await expect(ui.stop).toHaveCount(0);
  await page.reload();
  await expect(summary).toContainText("Not sent");
  await ui.message.fill("Like this?");
  await summary.getByRole("button", { name: "Move to the message box" }).click();
  await expect(ui.message).toHaveValue("Like this?\nMẹ tôi uống cà phê.\nBố tôi");
  await expect(ui.message).toBeFocused();
  await expect(summary).not.toContainText("Not sent");
});

test("so is a sentence with only some of its gaps filled", async ({ open }) => {
  const { page, ui, gap, summary } = await askToWrite(open, "gap", { live: true, more: { question: "Fill the gaps", shown: "Tôi ＿ cà phê ＿." } });
  await gap(1).fill("uống");
  await ui.message.fill("What is milk?");
  await ui.send.click();
  await expect(summary).toContainText("Tôi uống cà phê ….");
  await page.getByRole("button", { name: "Move to the message box" }).click();
  await expect(ui.message).toHaveValue("Tôi uống cà phê ….");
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
  await expect(summary.getByRole("status")).toHaveText("Right letters, look at the marks");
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
