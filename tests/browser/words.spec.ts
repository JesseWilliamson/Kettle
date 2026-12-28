// What the lessons in a language go by, and the words somebody has met of it, in
// Settings → Languages. In the chat, the line that leads there, and the phrases
// that are known by those words.
import { expect, noOverflow, type Opened, type OpenOptions, stream, test } from "../support/app";
import { iso } from "../support/account";
import { learner, speaking, teach } from "../support/ear";
import { learningEvent, writes } from "../support/writing";

type Open = (options?: OpenOptions) => Promise<Opened>;
const change = "/v2/voice/learning";
/** The card of Vietnamese. `words` opens the list of those that were met. */
async function vietnamese(open: Open, { words = true, ...options }: OpenOptions & { words?: boolean } = {}) {
  const opened = await open({ at: "/settings/languages", ...speaking(), ...options });
  const card = opened.page.getByRole("region", { name: "Vietnamese", exact: true });
  const show = card.getByRole("button", { name: "Show your Vietnamese words" });
  await expect(show).toBeEnabled();
  if (words) await show.click();
  const list = card.getByRole("list", { name: "Your Vietnamese words" });
  return {
    ...opened,
    card,
    list,
    rows: list.getByRole("listitem"),
    row: (word: string) => list.getByRole("listitem").filter({ has: opened.page.getByText(word, { exact: true }) }),
    find: card.getByRole("searchbox", { name: "Find a word" }),
    said: opened.page.getByRole("status"),
    /** From the menu of a word. */
    pick: async (word: string, what: string) => {
      await list.getByRole("button", { name: "Options for " + word, exact: true }).click();
      await opened.page.getByRole("menuitem", { name: what, exact: true }).click();
    },
  };
}
const learning = (db: any) => db.learning.find((l: any) => l.lang === "vi");

test("what the lessons go by is saved as it is chosen", async ({ open }) => {
  const { page, db, card } = await vietnamese(open, { words: false, allowErrors: [/500/] });
  const pace = card.getByRole("radiogroup", { name: "New Vietnamese words a day" });
  await expect(pace.getByRole("radio", { name: "8", exact: true }), "until they choose").toBeChecked();
  await pace.getByRole("radio", { name: "12" }).click();
  await expect.poll(() => learning(db).pace).toBe(12);
  await card.getByRole("radio", { name: "Knew some" }).click();
  await expect.poll(() => learning(db).level).toBe("some");
  await card.getByRole("switch", { name: "Say new words when they appear" }).click();
  await expect.poll(() => learning(db).quiet).toBe(true);

  const goal = card.getByRole("textbox", { name: "What it’s for" });
  await goal.fill("Talking with my partner’s parents ");
  await goal.press("Enter");
  await expect.poll(() => learning(db).goal).toBe("Talking with my partner’s parents");
  await goal.fill("Travel");
  // This only ends what an input method was composing.
  await goal.dispatchEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true });
  await page.waitForTimeout(150);
  expect(learning(db).goal).toBe("Talking with my partner’s parents");
  await goal.blur();
  await expect.poll(() => learning(db).goal).toBe("Travel");
  expect(learning(db), "the rest stays").toMatchObject({ accent: "Hanoi", voice: "v_hien", pace: 12, level: "some", quiet: true });

  // What couldn't be saved goes back to what is.
  db.fail[change] = { status: 500, error: "The server is busy." };
  await pace.getByRole("radio", { name: "20" }).click();
  await page.getByRole("alert").getByText("Couldn’t save that. The server is busy.").waitFor();
  await expect(pace.getByRole("radio", { name: "12" })).toBeChecked();
  delete db.fail[change];
  await page.reload();
  await expect(pace.getByRole("radio", { name: "12" })).toBeChecked();
  await expect(goal).toHaveValue("Travel");
});

test("the words somebody has met are found, heard and put right", async ({ open }) => {
  const { page, db, card, rows, row, find, pick } = await vietnamese(open);
  await card.getByText("11 words: 4 known, 5 learning, 2 new").waitFor();
  await expect(rows).toHaveCount(11);
  await expect(row("sữa")).toContainText("milk");
  await expect(row("sữa")).toContainText("Last slip: wrote sửa");
  await row("nước").getByRole("button", { name: "Hear nước" }).click();
  await expect.poll(() => db.said).toEqual(["vi: nước"]);
  await expect(row("không + verb").getByRole("button", { name: /^Hear/ }), "a pattern has no sound").toHaveCount(0);

  // Without its marks it is found with any, and with them only so.
  await find.fill("uo");
  await expect(rows).toHaveCount(4);
  await find.fill("nuoc");
  await expect(rows).toHaveText([/^nước/]);
  await find.fill("COFF");
  await expect(rows).toHaveText([/^cà phê/]);
  await find.fill("nưóc");
  await card.getByText("None of your words has “nưóc” in it.").waitFor();
  await card.getByRole("button", { name: "Clear the search" }).click();
  await expect(find).toBeFocused();
  await expect(rows).toHaveCount(11);

  await pick("sữa", "I know this");
  await expect(row("sữa")).toContainText("Known");
  await card.getByText("11 words: 5 known, 5 learning, 1 new").waitFor();
  await pick("tôi", "I don’t know this yet");
  await expect(row("tôi")).toContainText("New");
  await pick("đường", "Delete");
  await page.getByRole("status").getByText("“đường” deleted. It counts as new when it comes up again.").waitFor();
  await expect(rows).toHaveCount(10);
  await expect(card.getByRole("button", { name: "Options for không + verb" }), "the one in its place").toBeFocused();
  expect(db.words.vi.map((w: any) => w.word)).not.toContain("đường");
});

test("the list of words with the keyboard", async ({ open }) => {
  const { page, card, find, row } = await vietnamese(open);
  await find.click();
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Add words you know" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Hear sữa" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card.getByRole("button", { name: "Hear đường" })).toBeFocused();
  await page.keyboard.press("Tab");
  const options = card.getByRole("button", { name: "Options for đường" });
  await expect(options).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(card.getByRole("button", { name: "Options for không + verb" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "I know this" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row("đường")).toContainText("Known");
  await expect(options, "one goes on from there").toBeFocused();
  await page.keyboard.press("End");
  await expect(card.getByRole("button", { name: "Options for phở" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(card.getByRole("button", { name: "Delete all words" }), "the list is one stop").toBeFocused();
});

test("all words are deleted only after a yes", async ({ open }) => {
  const { page, db, card, list } = await vietnamese(open);
  await card.getByRole("button", { name: "Delete all words" }).click();
  const asking = page.getByRole("alertdialog", { name: "Delete all your Vietnamese words?" });
  await asking.getByText("The 11 words you’ve met are forgotten").waitFor();
  await asking.getByRole("button", { name: "Cancel" }).click();
  await expect(asking).toHaveCount(0);
  expect(db.words.vi).toHaveLength(11);
  await card.getByRole("button", { name: "Delete all words" }).click();
  await asking.getByRole("button", { name: "Delete all" }).click();
  await card.getByText("None yet. The words of your lessons are kept here.").waitFor();
  await expect(list).toHaveCount(0);
  expect(db.words.vi).toEqual([]);
});

test("words they know are added, a hundred at once, and what can’t be read stays", async ({ open }) => {
  const { page, db, card, rows, row } = await vietnamese(open, { allowErrors: [/500/] });
  await card.getByRole("button", { name: "Add words you know" }).click();
  const box = card.getByRole("textbox", { name: "Add words you know" });
  await expect(box).toBeFocused();
  await box.fill(["trà = tea", "sữa = milk", "= rice", "bánh mì"].join("\n"));
  await card.getByRole("button", { name: "Add 3 words" }).click();
  await card.getByRole("status").getByText("2 words added. 1 word was on your list, and counts as known now. One line couldn’t be read. It’s still here.").waitFor();
  await expect(box).toHaveValue("= rice");
  await expect(row("trà")).toContainText("tea");
  await expect(row("trà")).toContainText("Known");
  expect(db.words.vi.find((w: any) => w.word === "bánh mì").meaning).toBeUndefined();

  // Nothing typed is lost when it can't be saved.
  const hundred = Array.from({ length: 100 }, (_, i) => `từ ${i + 1} = word ${i + 1}`).join("\n");
  await box.fill(hundred);
  db.fail["/v2/words"] = { status: 500, error: "The server is busy." };
  await page.keyboard.press("ControlOrMeta+Enter");
  await card.getByRole("alert").getByText("The server is busy.").waitFor();
  await expect(box).toHaveValue(hundred);
  delete db.fail["/v2/words"];
  await page.keyboard.press("ControlOrMeta+Enter");
  await card.getByRole("status").getByText("100 words added.").waitFor();
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
  expect(db.words.vi).toHaveLength(113);

  // Of many, a part is shown at a time.
  await expect(rows).toHaveCount(100);
  await card.getByRole("button", { name: "Show 13 more" }).click();
  await expect(rows).toHaveCount(113);
  await card.getByRole("button", { name: "Done" }).click();
  await expect(card.getByRole("button", { name: "Add words you know" })).toBeFocused();
});

test("without any words there is only a box for some", async ({ open }) => {
  const db = learner();
  db.words.vi = [];
  const { card, rows, find } = await vietnamese(open, { db });
  await expect(find).toHaveCount(0);
  await card.getByRole("textbox", { name: "Add words you know" }).fill("phở");
  await card.getByRole("button", { name: "Add 1 word" }).click();
  await card.getByRole("status").getByText("1 word added.").waitFor();
  await expect(rows).toHaveText([/^phở/]);
  await card.getByText("1 word: 1 known", { exact: true }).waitFor();
});

test("the words of a language that is removed are kept", async ({ open }) => {
  const { page, db, card } = await vietnamese(open, { words: false });
  await card.getByRole("button", { name: "Remove Vietnamese" }).click();
  await page.getByRole("status").getByText("Vietnamese removed. Your words are kept if you come back.").waitFor();
  expect(db.words.vi).toHaveLength(11);
  await page.getByRole("button", { name: "Undo" }).click();
  await card.getByText("11 words: 4 known, 5 learning, 2 new").waitFor();
});

test("the settings of a lesson fit on a phone", async ({ open }) => {
  const { page, card, list, pick } = await vietnamese(open, { phone: true });
  await noOverflow(page);
  for (const button of [card.getByRole("radio", { name: "Got by" }), list.getByRole("button", { name: "Options for sữa" })]) {
    const { width, height } = (await button.boundingBox())!;
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(36);
  }
  await pick("sữa", "I know this");
  await expect(list.getByRole("listitem").first()).toContainText("Known");
  await page.setViewportSize({ width: 320, height: 640 });
  await noOverflow(page);
});

test("a reply says that a language was saved, and leads to its settings", async ({ open }) => {
  const { page, ui, db } = await open({ live: true, at: "/c/c_PrimeSeed001", ...speaking() });
  db.learning = [];
  await ui.message.fill("I want to learn Vietnamese");
  await ui.send.click();
  db.learning = [{ lang: "vi", accent: "Hanoi" }];
  const news = page.getByRole("list", { name: "Your languages" });
  await stream(page, { type: "chat", id: "c_PrimeSeed001", title: "Vietnamese" }, learningEvent("saved"), { type: "text", text: "Good. What do you want it for?" });
  await expect(news, "nothing moves while the reply arrives").toHaveCount(0);
  await stream(page, { type: "done", messageId: "m_new1", usd: 0.01 }, null);
  await expect(news.getByRole("listitem")).toHaveText(["Vietnamese (Hanoi) is in your languages now.Choose a voice"]);
  await news.getByRole("link", { name: "Choose a voice" }).click();
  await page.getByRole("region", { name: "Vietnamese", exact: true }).waitFor();
  await page.goBack();
  await expect(news).toHaveCount(1);
});

test("what an old reply says about a language is only there while it is true", async ({ open }) => {
  const db = learner();
  const said = (id: string, learning: object[]) => ({ id, role: "assistant", at: iso(), text: "Fine.", learning });
  db.chats[0].messages.push(...([said("m_n1", [{ lang: "vi", did: "changed", accent: "Hanoi" }, { lang: "es", did: "saved" }]), said("m_n2", [{ lang: "fr", did: "declined" }, { lang: "vi", did: "stopped" }]), said("m_n3", [{ lang: "de", did: "stopped" }])] as any[]));
  const { page } = await open({ at: "/c/c_PrimeSeed001", ...speaking(), db });
  // They learn Vietnamese, and nothing else.
  await expect(page.getByRole("list", { name: "Your languages" }).getByRole("listitem")).toHaveText([
    "Your Vietnamese settings were changed.See them",
    "You won’t be offered French lessons again.Your languages",
    "German isn’t in your languages any more. Your words are kept.Your languages",
  ]);
});

/** Somebody with these words, who learns no other language. */
const knows = (...words: object[]) => {
  const db = learner();
  db.words.vi = words.map((word) => ({ status: "learning", ...word }));
  return db;
};
const milk = [{ word: "sữa", meaning: "milk" }, { word: "cô", meaning: "you (a woman)" }, { word: "uống", meaning: "to drink" }, { word: "son", meaning: "lipstick" }];
/** Everything in the reply that can be pressed as a phrase. */
const phrases = (page: any) => page.locator(".fa-md [data-say]");

test("a phrase that the teacher forgot to mark does what a marked one does", async ({ open }) => {
  const text = [
    'To a woman you say [xin chào chị](say:vi "hello"). The word **sữa** means “milk”: “Cô uống sữa.” is about *her*, not about her **son**.',
    "| Word | Meaning |\n| --- | --- |\n| **uống** | **to drink** |",
    "These stay as they are: `“sữa”`, [**sữa**](https://example.com/milk), $\\text{sữa}$ and **sữa = milk**.\n\n```\n“sữa”\n```",
  ].join("\n\n");
  const { page, about, db, practice } = await teach(open, { text, db: knows(...milk) });
  await expect(phrases(page)).toHaveText(["xin chào chị", "sữa", "Cô uống sữa.", "uống"]);
  await expect(page.getByRole("link", { name: "sữa" })).toBeVisible();
  const word = page.getByRole("button", { name: "sữa", exact: true });
  expect(await word.evaluate((el) => [el.lang, getComputedStyle(el).textDecorationStyle, getComputedStyle(el).fontWeight])).toEqual(["vi", "dotted", expect.stringMatching(/^[67]/)]);
  await word.click();
  await expect(about).toContainText("milk");
  await expect.poll(() => db.said).toEqual(["vi: sữa"]);
  await about.getByRole("button", { name: "Practise" }).click();
  await practice.record.waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Cô uống sữa.", exact: true }).press("Enter");
  await expect(about, "nobody has said what the sentence means").toContainText("Vietnamese");
});

test("a new word has a solid line, and its popover says how well it is known", async ({ open }) => {
  const db = knows(milk[0], { ...milk[2], status: "new" });
  const text = '[uống](say:vi "to drink"), [sữa](say:vi "milk"), [phở](say:vi "noodle soup") and [uống sữa](say:vi "to drink milk")';
  const { page, about } = await teach(open, { text, db });
  const word = (name: string) => page.getByRole("button", { name, exact: true });
  const line = (name: string) => word(name).evaluate((el) => getComputedStyle(el).textDecorationStyle);
  await expect.poll(() => line("uống")).toBe("solid");
  expect(await Promise.all(["sữa", "phở", "uống sữa"].map(line)), "one they learn, one they haven’t met, and a sentence of their words").toEqual(["dotted", "solid", "dotted"]);
  await word("uống").click();
  await expect(about.getByRole("status")).toHaveText("New word");
  await about.getByRole("button", { name: "I know this" }).click();
  await expect(about.getByRole("status")).toHaveText("You know this");
  expect(db.words.vi.find((w: any) => w.word === "uống").status).toBe("known");
  expect(await line("uống")).toBe("dotted");
  await about.getByRole("button", { name: "I don’t know this yet" }).click();
  await expect(about.getByRole("button", { name: "I know this" })).toBeVisible();
  await word("sữa").click();
  await expect(about.getByRole("status")).toHaveText("You’re learning this");
  await word("phở").click();
  await expect(about).toContainText("noodle soup");
  await expect(about.getByRole("status"), "it is no word of their list").toHaveCount(0);
});

test("stressed words are left alone where no language is taught, and in one they don’t learn", async ({ open }) => {
  const db = knows(...milk);
  const reply = (id: string, text: string) => ({ id, role: "assistant", at: iso(), text });
  db.chats[0].messages.push(reply("m_f1", "Milk is **sữa** in Vietnamese."), reply("m_f2", 'In French, [lait](say:fr "milk"), and **sữa**.'), reply("m_f3", '[Chào](say:vi "hi")! **Sữa**, “cô”.'));
  const { page } = await open({ at: "/c/c_PrimeSeed001", ...speaking(), db });
  await expect(phrases(page)).toHaveText(["lait", "Chào", "Sữa", "cô"]);
});

test("words that a new reply brings in become phrases when they are here, and the open one stays", async ({ open }) => {
  const { page, ui } = await open({ live: true, ...speaking(), db: knows(milk[1], milk[2]) });
  await ui.message.fill("How do I order milk?");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_Live00000002", title: "Milk" }, { type: "text", text: '**Sữa** and son: say [xin chào](say:vi "hello"), then “Cô uống sữa”. It’s **son**.' });
  await expect(phrases(page)).toHaveText(["xin chào"]);
  await page.getByRole("button", { name: "xin chào", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Practise" }).click();
  const practice = page.getByRole("region", { name: "Practise “xin chào”" });
  await practice.waitFor();
  const fresh = [{ word: "sữa", meaning: "milk" }, { word: "son", meaning: "lipstick" }];
  await stream(page, { type: "words", lang: "vi", words: fresh.map((w) => ({ ...w, status: "new" })) });
  await expect(phrases(page)).toHaveText(["Sữa", "xin chào", "Cô uống sữa"]);
  await stream(page, { type: "question", question: { ...writes.own, fresh } }, { type: "done", messageId: "m_new1", usd: 0.01 }, null);
  // Its own card says that "son" is Vietnamese here.
  await expect(phrases(page)).toHaveText(["Sữa", "xin chào", "Cô uống sữa", "son"]);
  await expect(practice).toBeVisible();
});
