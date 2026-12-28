// Speaking practice: the card that records and judges a phrase, as a question
// from the teacher and inside a reply. The microphone is made up and the ear is
// scripted (tests/support/ear.ts).
import type { Page } from "@playwright/test";
import { expect, noOverflow, stream, test } from "../support/app";
import { voice } from "../support/controls";
import {
  arabic, arabicSaid, askToSay, bonjour, bonjourSaid, card, ear, greeted, greetedWell, greeting, japanese, japaneseSaid, learner, mismatched,
  longPhrase, longSaid, oneWord, oneWordSaid, sayHello, speak, speaking, taught, teach,
} from "../support/ear";
import { addPage, pageRoutes } from "../support/interactive";
import { page as make } from "../support/interactive-pages";
import { question, sources } from "../support/lookups";
import { ask, seen } from "../support/questions";
import { running, say, talk, tracks } from "../support/speech";

const released = (page: Page) => expect.poll(async () => (await tracks(page)).every((t: string) => t === "ended"), "the microphone is released").toBe(true);
/** Every sound the page starts, by its length and where in it it starts. */
const listenIn = `(() => {
  const { start } = AudioBufferSourceNode.prototype;
  window.__played = [];
  AudioBufferSourceNode.prototype.start = function (when = 0, from = 0, length = undefined) {
    if (this.context instanceof AudioContext && this.buffer?.length > 1) window.__played.push({ seconds: this.buffer.duration, from, length: length ?? this.buffer.duration - from });
    return length === undefined ? start.call(this, when, from) : start.call(this, when, from, length);
  };
})();`;
const played = (page: Page) => page.evaluate(() => (window as any).__played as { seconds: number; from: number; length: number }[]);

test("a phrase is said, judged, and sent with its reading", async ({ open }) => {
  const sent: string[] = [];
  const { page, card: c, summary, answers, db } = await askToSay(open, speaking({ readings: [greeted, greetedWell] }));
  page.on("request", (r) => void (/\/(chat|v2)/.test(r.url()) && sent.push(r.postData() ?? "")));
  await expect(c.root).toContainText("Xin chào anh");
  await expect(c.root).toContainText("Hello, to a man a little older than you");
  await expect(c.send, "there is nothing to send").toHaveCount(0);
  await expect(c.again).toHaveCount(0);
  await c.record.click();
  await c.stop.waitFor();
  await expect(c.listen, "the voice would be recorded too").toBeDisabled();
  await speak(page);
  // Nobody presses stop.
  await c.send.waitFor();
  await released(page);
  await expect(c.word("chào"), "the weakest word is chosen").toBeChecked();
  expect(await seen(c.root)).toMatch(/84 %[\s\S]*41 %[\s\S]*77 %[\s\S]*“chào” isn’t clear yet\.[\s\S]*Phrase\s*62 %/);
  const sounds = c.root.getByRole("list", { name: "Sounds in chào" }).getByRole("listitem");
  await expect(sounds).toHaveCount(3);
  await expect(sounds.first()).toHaveText(/\/tɕ\/38 %\d\.\d\d–\d\.\d\d s/);
  await expect(c.root).toContainText("The tone isn’t judged.");
  await expect(c.later, "it can be sent now").toHaveCount(0);

  await c.again.click();
  await c.stop.waitFor();
  await expect(c.word("Xin")).toBeVisible();
  await expect(c.root.locator("[inert]"), "the old result is only a reminder").toContainText("“chào” isn’t clear yet.");
  await speak(page);
  await expect(c.root).toContainText("“chào” is clear now");
  await c.send.click();
  await summary.waitFor();
  // How long a word lasts is found in the recording.
  const lasts = <T extends object>(part: T) => ({ ...part, end: expect.any(Number) });
  const words = greetedWell.words.map((w) => lasts({ ...w, sounds: w.sounds.map(lasts) }));
  // The card shows the answer before it has reached the server.
  await expect.poll(answers).toEqual([{ questionId: sayHello.id, reading: { ...greetedWell, seconds: expect.any(Number), words }, tries: 2 }]);
  expect(db.turns[0].text, "no message beside it").toBe(undefined);
  expect(Math.max(...sent.map((s) => s.length)), "the recording isn't sent").toBeLessThan(5_000);
  expect(await seen(summary)).toMatch(/Greet him\.[\s\S]*Xin\s*88 %[\s\S]*chào\s*72 %[\s\S]*2 tries/);
  await expect(summary, "focus stays on the card").toBeFocused();
});

test("an answered card shows the sounds of a word, and what the numbers mean", async ({ open }) => {
  const { summary } = await askToSay(open, { ...speaking(), answer: { reading: greeted, tries: 1 } });
  const c = card(summary);
  await expect(summary).toContainText("Said");
  await expect(summary).toContainText("“chào” isn’t clear yet.");
  await expect(c.word("chào"), "nothing is asked of anyone any more").not.toBeChecked();
  await c.word("chào").check({ force: true });
  await expect(summary.getByRole("listitem")).toHaveCount(3);
  await c.details.click();
  await expect(summary).toContainText("Tones aren’t judged");
  await expect(summary.getByRole("link", { name: "Pronunciada 1.6.0" })).toHaveAttribute("href", "https://pronunciada.dev");
  await expect(summary).toContainText("CC BY 4.0");
});

test("not now is an answer, and the phrase can still be practised", async ({ open }) => {
  const { page, card: c, summary, answers } = await askToSay(open, speaking({ readings: [greeted] }));
  // Also when somebody just came in.
  await c.record.click();
  await c.stop.waitFor();
  await c.later.click();
  await summary.waitFor();
  await released(page);
  await expect.poll(answers).toEqual([{ questionId: sayHello.id }]);
  await expect(summary).toContainText("Not now");
  await summary.getByRole("button", { name: "Xin chào anh" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Practise" }).click();
  const practice = card(page.getByRole("region", { name: "Practise “Xin chào anh”" }));
  await practice.record.click();
  await speak(page);
  await practice.again.waitFor();
  await expect(practice.send).toHaveCount(0);
});

test("a refused answer opens the card again as it was", async ({ open }) => {
  const { page, card: c, db } = await askToSay(open, speaking({ readings: [greeted] }));
  await c.record.click();
  await speak(page);
  await c.send.waitFor();
  db.answerMode = "limit";
  await c.send.click();
  await page.getByText("The monthly AI budget is used up.").waitFor();
  await expect(c.word("chào")).toBeChecked();
  await expect(c.play, "with its recording").toBeVisible();
  await expect(c.send).toBeEnabled();
});

test("by keyboard: record, cancel, stop, and go through the words", async ({ open }) => {
  const { page, card: c } = await askToSay(open, speaking({ readings: [greeted] }));
  await c.record.focus();
  await page.keyboard.press("Enter");
  await expect(c.stop, "the same button").toBeFocused();
  await page.keyboard.press("Escape");
  await expect(c.record).toBeFocused();
  await released(page);
  await page.keyboard.press("Enter");
  await page.waitForTimeout(250);
  await talk(page, true);
  await page.waitForTimeout(700);
  await page.keyboard.press("Enter");
  await expect(c.play).toBeFocused();
  await c.send.waitFor();
  await page.keyboard.press("Shift+Tab");
  await expect(c.listen).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(c.word("chào")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(c.word("anh")).toBeChecked();
  await expect(c.root.getByRole("list", { name: "Sounds in anh" })).toBeVisible();
});

test("the picture of the recording shows the chosen word, and choosing works in it", async ({ open }) => {
  const { page, card: c } = await askToSay(open, speaking({ readings: [greeted] }));
  await c.record.click();
  await speak(page);
  await c.send.waitFor();
  const marked = c.picture.locator("[data-chosen]");
  const middle = async () => marked.evaluate((el: SVGPathElement) => el.getBBox().x + el.getBBox().width / 2);
  const chao = await middle();
  await c.word("Xin").check({ force: true });
  expect(await middle(), "earlier in the recording").toBeLessThan(chao);
  const { x, y, height } = (await c.picture.boundingBox())!;
  await page.mouse.click(x + chao, y + height / 2);
  await expect(c.word("chào")).toBeChecked();
});

test("the voice says the phrase and the word, and the own word follows it", async ({ open }) => {
  const script = speaking({ readings: [greeted, greetedWell] });
  const { page, card: c, db } = await askToSay(open, { ...script, init: script.init + ";" + listenIn });
  await c.listen.click();
  await expect.poll(() => played(page).then((p) => p.length)).toBe(1);
  expect(db.said).toEqual(["vi: " + greeting.text]);
  await c.record.click();
  await speak(page);
  await c.send.waitFor();
  await c.play.click();
  await expect.poll(() => played(page).then((p) => p.length)).toBe(2);
  await c.root.getByRole("button", { name: "Stop playing" }).click();
  await c.play.waitFor();
  await c.playWord.click();
  await c.yours.click();
  await expect.poll(() => played(page).then((p) => p.length), "one after the other").toBe(4);
  const [, , word, own] = await played(page);
  expect(word.from, "cut out of the phrase").toBeGreaterThan(0.2);
  expect(own.length).toBeLessThan(0.7);
  expect(own.from).toBeGreaterThan(0.2);
  expect(db.said, "a phrase is fetched once").toHaveLength(1);
});

test.describe("trouble has a way out", () => {
  for (const [mode, says] of [
    ["denied", "Your browser is blocking the microphone."],
    ["no-device", "No microphone found."],
  ])
    test("microphone: " + mode, async ({ open }) => {
      const { card: c } = await askToSay(open, { ...speaking(), speech: mode });
      await c.record.click();
      await expect(c.root.getByRole("alert")).toContainText(says);
      await expect(c.record).toBeEnabled();
      await expect(c.later).toBeEnabled();
    });
  test("nothing heard", async ({ open }) => {
    const { page, card: c } = await askToSay(open, speaking());
    await c.record.click();
    await page.waitForTimeout(500);
    await c.stop.click();
    await expect(c.root).toContainText("Nothing was heard.");
    await expect(c.record).toBeEnabled();
    await released(page);
  });
  test("offline: the recording is kept, and judged later", async ({ open }) => {
    const { page, card: c } = await askToSay(open, speaking({ state: { at: "failed", why: "offline" }, readings: [greeted] }));
    await c.record.click();
    await speak(page);
    await expect(c.root.getByRole("alert")).toContainText("Your recording is kept.");
    await expect(c.play).toBeEnabled();
    await expect(c.later).toBeVisible();
    await page.evaluate(ear({ readings: [greeted] }));
    await c.root.getByRole("button", { name: "Judge again" }).click();
    await c.send.waitFor();
    await expect(c.root.getByRole("alert")).toHaveCount(0);
  });
  test("a recording that couldn’t be matched has no score, and is no mistake", async ({ open }) => {
    const { page, card: c, summary, answers } = await askToSay(open, speaking({ readings: [mismatched, mismatched, greeted] }));
    await c.record.click();
    await speak(page);
    const told = "Couldn’t match this to the phrase, so there’s no score. That can be the program’s mistake.";
    await expect(c.root).toContainText(told);
    expect(await seen(c.root)).not.toMatch(/\d %|wrong|clear/);
    await expect(c.root.getByRole("alert")).toHaveCount(0);
    await expect(c.play, "it can still be compared by ear").toBeEnabled();
    await expect(c.listen).toBeEnabled();
    await expect(c.send, "and there is a way to go on").toBeEnabled();
    const again = c.root.getByRole("button", { name: "Say it again" });
    await again.click();
    await c.cancel.click();
    await expect(c.root, "a recording that was cancelled changes nothing").toContainText(told);
    await again.click();
    await speak(page);
    await expect(c.root).toContainText("Couldn’t match this one either. It may well be the program, so compare the two by ear and go on.");
    await again.click();
    await speak(page);
    await c.word("chào").waitFor();
    await expect(c.root).not.toContainText("Couldn’t match");
    const other = await askToSay(open, speaking({ readings: [mismatched] }));
    await other.card.record.click();
    await speak(other.page);
    await other.card.send.click();
    await other.summary.waitFor();
    await expect.poll(() => other.answers()[0]?.reading.warnings).toEqual(mismatched.warnings);
    expect(await seen(other.summary)).toMatch(/Said[\s\S]*Xin chào anh[\s\S]*It couldn’t be matched to the phrase/);
    expect(await seen(other.summary)).not.toContain("%");
    expect(answers()).toEqual([]);
    await expect(summary).toHaveCount(0);
  });
  test("a text that can’t be judged says why", async ({ open }) => {
    const { page, card: c } = await askToSay(open, { ...speaking(), routes: { "/v2/speech/sounds": () => [503, { error: "Judging how something is said isn’t set up here yet." }] }, allowErrors: [/503/] });
    await c.record.click();
    await speak(page);
    await expect(c.root.getByRole("alert")).toContainText("Judging how something is said isn’t set up here yet.");
    await expect(c.play).toBeEnabled();
    await expect(c.later).toBeEnabled();
  });
  test("a browser that can’t judge still records and plays", async ({ open }) => {
    const { page, card: c } = await askToSay(open, speaking({ state: { at: "failed", why: "browser" } }));
    await c.record.click();
    await speak(page);
    await expect(c.root).toContainText("This browser can’t judge speech.");
    await expect(c.play).toBeEnabled();
    await expect(c.root.getByRole("button", { name: "Say it again" })).toBeEnabled();
    await expect(c.later).toBeEnabled();
  });
  test("a voice that doesn’t answer: the browser’s own says it", async ({ open }) => {
    const script = speaking();
    const { page, card: c } = await askToSay(open, { ...script, routes: { "/v2/voice/say": () => [503, { error: "No voice now." }] }, allowErrors: [/503/] });
    await c.listen.click();
    await expect(c.root.getByRole("alert"), "it has none either").toContainText("No voice now.");
    await page.evaluate(() => void (speechSynthesis.getVoices = () => [{ lang: "vi-VN", name: "Lan", localService: true, default: false, voiceURI: "lan" }]));
    await c.listen.click();
    await expect.poll(() => page.evaluate(() => (window as any).__speech.said)).toContain(greeting.text);
    await expect(c.root.getByRole("alert")).toHaveCount(0);
  });
});

test("a language without a voice can still be practised", async ({ open }) => {
  const { page, card: c } = await askToSay(open, { ...speaking({ readings: [greeted] }), service: undefined });
  await expect(c.root).toContainText("This browser has no voice for Vietnamese");
  await expect(c.listen).toHaveCount(0);
  await c.record.click();
  await speak(page);
  await c.send.waitFor();
  await expect(c.playWord).toHaveCount(0);
  await expect(c.yours).toBeVisible();
});

test("while the replies’ voice says the phrases, a native one can be chosen", async ({ open }) => {
  const { page, card: c } = await askToSay(open, { ...speaking({ readings: [greeted] }), db: learner("") });
  const choose = c.root.getByRole("link", { name: "Choose a voice for Vietnamese" });
  await choose.waitFor();
  await c.record.click();
  await expect(choose, "it isn't in the way").toHaveCount(0);
  await c.cancel.click();
  await choose.click();
  await page.getByRole("heading", { level: 2, name: "Languages" }).waitFor();
  const chosen = await askToSay(open, speaking());
  await chosen.card.listen.waitFor();
  await chosen.page.waitForTimeout(200);
  await expect(chosen.card.root.getByRole("link")).toHaveCount(0);
});

test("the first practice waits for the ear, and says how far it is", async ({ open }) => {
  const { page, card: c } = await askToSay(open, speaking({ state: { at: "loading", share: 1 / 3, bytes: 70e6 }, readings: [greeted] }));
  await expect(c.root.getByRole("progressbar"), "nothing is fetched before it is used").toHaveCount(0);
  await c.record.click();
  await speak(page);
  await expect(c.root).toContainText("Getting ready, just this once: 23 of 70 MB");
  await expect(c.root.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "33");
  await page.evaluate(ear({ readings: [greeted] }));
  await c.send.waitFor();
  await expect(c.root.getByRole("progressbar")).toHaveCount(0);
});

for (const width of [320, 1280])
  test("one word or seventeen, in any script, fit " + width + " px", async ({ open }) => {
    test.setTimeout(90_000);
    for (const [phrase, reading] of [[oneWord, oneWordSaid], [longPhrase, longSaid], [bonjour, bonjourSaid], [arabic, arabicSaid], [japanese, japaneseSaid]] as const) {
      const { page, card: c } = await askToSay(open, { ...speaking({ readings: [reading] }), ...(width < 700 && { phone: true }), width, height: 700, phrase });
      await noOverflow(page);
      await c.record.click();
      await speak(page, 500);
      await c.send.waitFor();
      await noOverflow(page);
      await expect(c.root.getByRole("radio")).toHaveCount(reading.words.length);
      const words = await c.root.getByRole("radiogroup", { name: "Words" }).boundingBox();
      expect(words!.y, "the result starts in sight, at its words").toBeGreaterThan(40);
      await expect(c.root.getByText("tone isn’t judged")).toHaveCount(phrase.lang === "vi" ? 1 : 0);
      await page.close();
    }
  });

test("a phrase in a reply says itself, shows its meaning, and is practised in place", async ({ open }) => {
  const { page, phrase, about, practice: c, db } = await teach(open, speaking({ readings: [greeted] }));
  const chi = phrase("xin chào chị");
  const paragraph = page.getByText("In Hanoi you greet people");
  await expect(paragraph).toHaveText(/you say xin chào anh, and to a woman xin chào chị\.$/);
  await phrase("xin chào anh").click();
  await expect(about).toContainText("Hello, to a man a little older than you");
  await expect.poll(() => db.said).toEqual(["vi: xin chào anh"]);
  const before = await paragraph.boundingBox();
  await about.getByRole("button", { name: "Practise" }).click();
  await expect(c.record).toBeFocused();
  await expect(about).toHaveCount(0);
  expect(await paragraph.boundingBox(), "the reader stays where they are").toEqual(before);
  const box = await c.root.boundingBox();
  expect(box!.y).toBeGreaterThan(before!.y + before!.height - 1);
  expect(box!.y, "right under the paragraph").toBeLessThan(before!.y + before!.height + 24);
  await page.keyboard.press("Enter");
  await speak(page);
  await c.again.waitFor();
  await expect(c.word("chào")).toBeChecked();
  await expect(c.root).toBeInViewport({ ratio: 0.95 });
  // Another one takes its place.
  await chi.click();
  await about.getByRole("button", { name: "Practise" }).click();
  await expect(page.getByRole("region", { name: /^Practise/ })).toHaveCount(1);
  await expect(c.root).toContainText("a woman a little older");
  await page.keyboard.press("Escape");
  await expect(c.root).toHaveCount(0);
  await expect(chi).toBeFocused();
});

test("phrases by keyboard, and without a selection being lost", async ({ open }) => {
  const { page, phrase, about } = await teach(open);
  await phrase("chào").focus();
  await page.keyboard.press("Enter");
  await expect(about).toContainText("hi");
  await page.keyboard.press("Escape");
  await expect(about).toHaveCount(0);
  await expect(phrase("chào")).toBeFocused();
  // Its words can be selected like any others.
  await phrase("xin chào anh").dblclick({ trial: true });
  await page.evaluate(() => getSelection()!.selectAllChildren(document.querySelector("[data-say]")!));
  await phrase("xin chào anh").dispatchEvent("click");
  await page.waitForTimeout(150);
  await expect(about).toHaveCount(0);
});

test("a reply that is still coming never shows a mark, and leaves what is there alone", async ({ open }) => {
  const { page, ui } = await open({ ...speaking({ readings: [greeted] }), live: true });
  await ui.message.fill("How do I greet people?");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Greetings" });
  const text = taught + "\n\nIn code it stays: `[a](say:vi)`. A [link](https://example.com) too.";
  const [half] = [text.indexOf("Among")];
  await page.evaluate(() => {
    (window as any).__seen = [];
    new MutationObserver(() => {
      const reply = document.querySelector(".fa-md[data-streaming]") as HTMLElement | null;
      if (reply) (window as any).__seen.push(reply.textContent);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  const send = async (part: string) => {
    for (const piece of part.match(/[\s\S]{1,3}/g)!) {
      await stream(page, { type: "text", text: piece });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(r)));
    }
  };
  await send(text.slice(0, half));
  const phrase = page.getByRole("button", { name: "xin chào anh", exact: true });
  await phrase.evaluate((el) => void ((el as any).mine = true));
  await phrase.click();
  await page.getByRole("dialog").getByRole("button", { name: "Practise" }).click();
  const c = card(page.getByRole("region", { name: /^Practise/ }));
  await c.record.waitFor();
  await c.root.evaluate((el: any) => void (el.mine = true));
  await send(text.slice(half));
  await stream(page, { type: "done", messageId: "m_live1", usd: 0.01 }, null);
  await expect(ui.replies.getByRole("link", { name: "link" })).toBeVisible();
  const shown: string[] = await page.evaluate(() => (window as any).__seen);
  expect(shown.length).toBeGreaterThan(50);
  expect(shown.filter((s) => /\]\(?(?!say:vi\)`)|\[(?!a)|say:(?!vi)/.test(s.replace(/In code.*/s, ""))), "no half a mark").toEqual([]);
  expect(await phrase.evaluate((el) => (el as any).mine), "the same element").toBe(true);
  expect(await c.root.evaluate((el: any) => el.mine), "practice goes on").toBe(true);
  await expect(page.locator(".fa-md code")).toHaveText("[a](say:vi)");
});

test("copying a reply gives its words", async ({ open }) => {
  const { page } = await teach(open);
  await page.evaluate(() => void (navigator.clipboard.writeText = async (t) => void ((window as any).__copied = t)));
  await page.getByRole("button", { name: /^Copy/ }).last().click();
  await expect.poll(() => page.evaluate(() => (window as any).__copied)).toContain("you say xin chào anh, and to a woman xin chào chị.");
});

test("phrases, sources on the web, propositions and an interactive page go together in one reply", async ({ open }) => {
  const id = "i_000000000001";
  const options = speaking({ readings: [greeted] });
  addPage(options.db, id, 1, make("1"), "Six tones");
  const { page, ui } = await open({ ...options, live: true, routes: pageRoutes });
  await ui.message.fill("How do I greet people?");
  await ui.send.click();
  await stream(page, { type: "chat", id: "c_Live00000001", title: "Greetings" }, { type: "lookup", question, sources }, { type: "interactive", id, title: "Six tones", state: "ready", version: 1 });
  const text = `Say [xin chào](say:vi "hello") [[w_Source000001]], or [chào](say:vi "hi")[[w_Source000002]] as in [[n_InfPrimes001]].\n\n[[${id}]]\n\nThen [tạm biệt](say:vi "goodbye") [[w_Source000001]].`;
  const words = ui.replies.last().locator(".fa-md");
  for (let i = 0; i < text.length; i += 3) {
    await stream(page, { type: "text", text: text.slice(i, i + 3) });
    expect((await words.allTextContents()).join(" "), "no half a mark").not.toMatch(/\[|\]|\(|say:|w_|i_|n_/);
  }
  await stream(page, { type: "done", messageId: "m_new1", usd: 0.03 }, null);
  await expect(words).toHaveText(["Say xin chào1, or chào2 as in Infinitely many primes.", "Then tạm biệt1."]);
  await expect(page.getByRole("figure")).toHaveCount(1);
  const reply = page.getByRole("log");
  await reply.getByRole("button", { name: "tạm biệt", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("goodbye");
  await page.keyboard.press("Escape");
  await expect(reply.getByRole("link", { name: "Source: " + sources[1].title })).toHaveAttribute("href", sources[1].url);
  await ui.replies.last().getByRole("button", { name: "Copy reply" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    `Say xin chào [1], or chào [2] as in Infinitely many primes.\n\n(Interactive page: Six tones)\n\nThen tạm biệt [1].\n\nSources\n1. ${sources[0].title}, ${sources[0].url}\n2. ${sources[1].title}, ${sources[1].url}`,
  );
});

test("a conversation lets go of the microphone while the card records, and takes it back", async ({ open }) => {
  const { page, card: c, db } = await askToSay(open, { ...speaking({ readings: [greeted] }), service: undefined });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await c.record.click();
  await v.says("Waiting while you practise…").waitFor();
  await expect.poll(() => running(page), "nobody else listens").toBe(0);
  await speak(page);
  await c.send.waitFor();
  expect(db.turns, "what was practised is no message").toEqual([]);
  await v.says("Listening…").waitFor();
  await say(page, "was that right");
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(1);
  await v.stop.click();
  await released(page);
});

test("reduced motion: nothing slides or spins", async ({ open }) => {
  const { page, card: c } = await askToSay(open, { ...speaking({ readings: [greeted] }), reducedMotion: "reduce" });
  await c.record.click();
  await speak(page);
  await c.send.waitFor();
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && Number(a.effect?.getComputedTiming().duration) > 1).length)).toBe(0);
});
