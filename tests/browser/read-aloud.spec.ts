// "Read aloud" under a reply: any of them, by the voice that reads in a
// conversation. The order of the sentences, and how little is sent ahead to the
// voice, are tested without a browser in lib/voice/reading.test.ts.
import type { Page } from "@playwright/test";
import { seed, silent } from "../support/account";
import { at, expect, go, noOverflow, type Opened, type OpenOptions, stream, test } from "../support/app";
import { reading, voice } from "../support/controls";
import { learner, teach } from "../support/ear";
import { elevenService } from "../support/elevenlabs";
import { ask, pendulum } from "../support/questions";
import { sketched, withSketches } from "../support/sketch";
import { iPhone, listenIn, played, readAloud, running, say, sessions, talk, tracks, whoReads } from "../support/speech";

test.skip(process.env.TEST_APP === "old", "Reading any reply aloud is the Next app's.");
const primes = { at: "/c/c_PrimeSeed001" };
const FIRST = "A prime has exactly two divisors: one and itself.";
/** Slows the reading down, so there is time to do something else. */
const slowly = (page: Page, pace = 60_000) => page.evaluate((pace) => void (window.__speech.pace = pace), pace);
const finished = (page: Page): Promise<string[]> => page.evaluate(() => window.__speech.finished);
const isRead = (page: Page, read: boolean, why?: string) => expect.poll(() => page.evaluate(() => window.__speech.speaking()), why).toBe(read);

/** A chat with an old reply that is being read, for as long as it takes. */
async function whileRead(open: (o?: OpenOptions) => Promise<Opened>, options?: OpenOptions) {
  const opened = await open({ ...primes, speech: "ok", ...options });
  const { page, ui } = opened;
  await slowly(page);
  const reply = ui.replies.first();
  const read = () => reading(page).read(reply).click();
  await read();
  await reading(page).stop(reply).waitFor();
  await isRead(page, true);
  return { ...opened, reply, read };
}

test("the button under a reply reads all of it, and is itself again at the end", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "ok" });
  const { read, stop, sounds } = reading(page);
  const reply = ui.replies.last();
  await slowly(page, 700);
  await read(reply).click();
  await sounds.waitFor();
  await expect(stop(reply), "the same button keeps the focus").toBeFocused();
  await expect(read(reply)).toHaveCount(0);
  expect(await page.evaluate(() => window.__speech.unlocked), "sound is unlocked in the click").toBe(true);
  await expect(read(reply)).toBeFocused();
  const all = await readAloud(page);
  expect(all[0]).toBe(FIRST);
  expect(all.at(-1)).toMatch(/^and there is no largest prime/);
  expect(await finished(page), "to the end").toEqual(all);
  expect(db.turns, "nothing is sent").toEqual([]);
});

test("pressed again it stops at once, and another reply's button takes over", async ({ open }) => {
  const { page, ui } = await ask(open, pendulum, { speech: "ok", answer: { choice: 1, confidence: 70 } });
  const { read, stop } = reading(page);
  const [earlier, later] = [ui.replies.first(), ui.replies.last()];
  await slowly(page);
  await read(later).click();
  await stop(later).click();
  await isRead(page, false);
  await expect(read(later)).toBeVisible();
  await read(earlier).click();
  await stop(earlier).waitFor();
  await read(later).click();
  await stop(later).waitFor();
  await expect(read(earlier)).toHaveCount(1);
  await isRead(page, true);
  expect(await readAloud(page), "each from its start").toEqual(["Let’s take that further.", "Before I show you the formula, let’s check your intuition.", "Let’s take that further."]);
  expect(await finished(page)).toEqual([]);
});

test("a reply that ends with a question reads it with its options", async ({ open }) => {
  const { page, ui } = await ask(open, pendulum, { speech: "ok" });
  const { read } = reading(page);
  await read(ui.replies.last()).click();
  await expect.poll(() => finished(page)).toHaveLength(7);
  expect(await finished(page)).toEqual([
    "Before I show you the formula, let’s check your intuition.",
    "A pendulum swings with period T.",
    "If you make its string four times as long, what happens to the period?",
    "A: It stays the same.",
    "B: It doubles.",
    "C: It becomes four times as long.",
    "Or D: It halves.",
  ]);
  await expect(read(ui.replies.last())).toBeVisible();
});

test("while someone dictates nothing is read, and the other way round", async ({ open }) => {
  const { page, ui } = await open({ ...primes, speech: "ok" });
  const { read, stop } = reading(page);
  const reply = ui.replies.last();
  const v = voice(page);
  await slowly(page);
  await v.mic.click();
  await expect.poll(() => running(page)).toBe(1);
  await say(page, "what about two");
  await read(reply).click();
  await expect(ui.message, "what was said is written down").toHaveValue(/what about two/i);
  await stop(reply).waitFor();
  await isRead(page, true);
  await expect.poll(() => running(page)).toBe(0);
  await v.mic.click();
  await read(reply).waitFor();
  await isRead(page, false);
  await expect.poll(() => running(page)).toBe(1);
  await v.cancel.click();
  await expect.poll(async () => (await tracks(page)).every((t: string) => t === "ended")).toBe(true);
});

test("a conversation waits with its microphone closed, and then listens again", async ({ open }) => {
  const { page, ui, db } = await open({ ...primes, speech: "ok" });
  const { read, stop } = reading(page);
  const reply = ui.replies.last();
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await slowly(page);
  await read(reply).click();
  await v.says("Waiting while a reply is read…").waitFor();
  await expect(v.stop.locator(v.dots)).toHaveAttribute("data-state", "off");
  await expect.poll(() => running(page)).toBe(0);
  await expect.poll(async () => (await tracks(page)).every((t: string) => t === "ended"), "it can't hear the voice").toBe(true);
  await stop(reply).click();
  await v.says("Listening…").waitFor();
  await expect.poll(() => running(page)).toBe(1);
  expect(db.turns).toEqual([]);
  await slowly(page, 50);
  await say(page, "and is two a prime");
  await expect.poll(() => db.turns.length, { timeout: 10_000 }).toBe(1);
  expect(db.turns[0]).toMatchObject({ text: "and is two a prime", aloud: "spoken" });
  // Hung up while it waits: the reply is no longer read either.
  await v.says("Listening…").waitFor();
  await slowly(page);
  await read(ui.replies.first()).click();
  await v.says("Waiting while a reply is read…").waitFor();
  await v.stop.click();
  await isRead(page, false);
  await read(ui.replies.first()).click();
  await isRead(page, true);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await isRead(page, false, "a conversation that begins has the word");
});

test("on an iPhone with its ringer off it is heard too, and the conversation can listen again", async ({ open }) => {
  const { page, ui } = await open({ ...primes, speech: "ok", init: iPhone });
  const reply = ui.replies.last();
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  expect(await sessions(page), "a conversation is a call").toEqual(["auto"]);
  await slowly(page);
  await reading(page).read(reply).click();
  await isRead(page, true);
  expect(await sessions(page)).toEqual(["auto", "playback"]);
  await reading(page).stop(reply).click();
  await v.says("Listening…").waitFor();
  await expect.poll(() => running(page)).toBe(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await sessions(page)).toEqual(["auto", "playback", "auto"]);
});

test("while the conversation reads: another reply comes in between, its own is read from the start", async ({ open }) => {
  const { page, ui } = await open({ ...primes, speech: "ok" });
  const { read, stop } = reading(page);
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await slowly(page);
  await say(page, "why are there infinitely many");
  await v.says(/^Speaking…/).waitFor();
  const [NEW] = await readAloud(page);
  await read(ui.replies.first()).click();
  await v.says("Waiting while a reply is read…").waitFor();
  await isRead(page, true);
  await stop(ui.replies.first()).click();
  await v.says(/^Speaking…/).waitFor();
  expect(await readAloud(page), "it goes on where it was").toEqual([NEW, FIRST, NEW]);
  await expect(ui.stop, "the reply is all there").toHaveCount(0);
  await slowly(page, 60);
  await read(ui.replies.last()).click();
  await v.says("Listening…").waitFor();
  const all = (await readAloud(page)).slice(3);
  expect(all[0]).toBe(NEW);
  expect(all.length).toBeGreaterThan(2);
  expect(new Set(all).size, "nothing of it twice").toBe(all.length);
});

test("leaving the chat, deleting it and writing in it stop the reading", async ({ open }) => {
  const { page, ui, reply, read } = await whileRead(open);
  await ui.nav.getByRole("link", { name: /^Graph \d/ }).click();
  await ui.graph.waitFor();
  await isRead(page, false);
  await page.goBack();
  await reading(page).read(reply).waitFor();
  await read();
  await isRead(page, true);
  await ui.section("Chats").getByRole("link", { name: "Graph theory basics" }).click();
  await ui.replies.getByText("A set of vertices").waitFor();
  await isRead(page, false);
  await reading(page).read(ui.replies.last()).click();
  await isRead(page, true);
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await isRead(page, false);
  await ui.section("Chats").getByRole("link", { name: "Prime numbers" }).click();
  await read();
  await isRead(page, true);
  await ui.message.fill("Thanks");
  await isRead(page, true);
  await ui.message.press("Enter");
  await isRead(page, false);
  await expect(reading(page).pill).toHaveCount(0);
});

test("another tab and signing out stop it", async ({ open }) => {
  const { page } = await whileRead(open);
  const other = await page.context().newPage();
  await other.goto(page.url());
  await slowly(other);
  await reading(other).read(other.getByRole("article", { name: "Reply" })).click();
  await isRead(other, true);
  await isRead(page, false, "one voice at a time");
  await other.evaluate(() => window.dispatchEvent(new Event("learnbetter:signed-out")));
  await isRead(other, false);
});

test("Escape stops the reading first, unless something else needs the key", async ({ open }) => {
  const { page, ui, read } = await whileRead(open, { live: true });
  await page.keyboard.press("Escape");
  await isRead(page, false, "with the focus on the button");
  await ui.message.fill("Tell me more");
  await ui.message.press("Enter");
  await stream(page, { type: "text", text: "Two is the only" });
  await expect(ui.replies).toHaveCount(2);
  await expect(reading(page).read(ui.replies.last()), "not under a reply that is still being written").toHaveCount(0);
  await read();
  await isRead(page, true);
  await ui.message.fill("@Twin");
  await page.getByRole("listbox").getByText("Twin primes").first().waitFor();
  await ui.message.press("Escape");
  await expect(page.getByRole("listbox")).toHaveCount(0);
  await isRead(page, true, "that closed the list");
  await page.getByRole("button", { name: "Chat options" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await isRead(page, true, "and that a menu");
  await ui.message.focus();
  await page.keyboard.press("Escape");
  await isRead(page, false);
  await expect(ui.stop, "the reply under way goes on").toBeVisible();
  await page.keyboard.press("Escape");
  await expect(ui.stop).toHaveCount(0);
  await expect(reading(page).read(ui.replies.last()), "what there is of it can be read").toBeVisible();
});

test("there is no button where there is nothing to read, or nothing to read it with", async ({ open }) => {
  const sketch = withSketches(await sketched("incline"));
  const { messages } = sketch.db.chats.find((c: any) => sketch.at.endsWith(c.id));
  messages.at(-1).text = messages.at(-1).text.match(/\[\[s_\w+\]\]/)[0];
  const { page, ui } = await open({ ...sketch, speech: "ok" });
  await expect(ui.replies.last().getByRole("button", { name: "Copy reply" })).toBeVisible();
  await expect(reading(page).read(page.locator("body")), "only a picture").toHaveCount(0);
  const mute = await open({ ...primes, speech: "none" });
  await expect(mute.ui.replies.last().getByRole("button", { name: "Copy reply" })).toBeVisible();
  await expect(reading(mute.page).read(mute.page.locator("body")), "no voice").toHaveCount(0);
});

test("a voice that can't read says so", async ({ open }) => {
  const { page, ui } = await open({ ...primes, speech: "ok" });
  await page.evaluate(() => void (speechSynthesis.speak = (u) => void (u.volume && setTimeout(() => u.onerror?.({ error: "synthesis-failed" } as any)))));
  await reading(page).read(ui.replies.last()).click();
  await page.getByRole("status").filter({ hasText: "Your browser can’t read aloud, so replies are only shown." }).waitFor();
  await expect(reading(page).read(ui.replies.last())).toBeVisible();
});

test("on a desktop the button of an old reply comes on hover, and stays while it is read", async ({ open }) => {
  const { page, ui } = await ask(open, pendulum, { speech: "ok", answer: { choice: 1, confidence: 70 } });
  const { read, stop } = reading(page);
  const old = ui.replies.first();
  const row = old.locator("div").filter({ has: page.getByRole("button", { name: "Copy reply" }) }).last();
  await ui.message.hover();
  await expect(row).toHaveCSS("opacity", "0");
  await old.hover();
  await expect(row).toHaveCSS("opacity", "1");
  await slowly(page);
  await read(old).click();
  await ui.message.hover();
  await ui.message.focus();
  await stop(old).waitFor();
  await page.waitForTimeout(300);
  await expect(row).toHaveCSS("opacity", "1");
});

/** This month's budget is used up, so that the browser's voice reads. */
const spent = (asked = () => {}) => ({
  service: elevenService(),
  allowErrors: [/429/],
  routes: { "/v2/voice": () => (asked(), [429, { error: "The monthly AI budget is used up.", limit: "budget" }]) },
});
/** Longer than any window here. */
const long = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} says something about primes, and it takes a line or two of the window to say it.`).join("\n\n");
const longChat = () => {
  const db = seed();
  db.chats[0].messages[1].text = long;
  return { ...primes, db };
};

for (const [name, size] of [["phone", { phone: true }], ["desktop", { width: 1366, height: 640 }]] as const)
  test("the second Stop never lies over what one presses on the card that is read: " + name, async ({ open }) => {
    const { page, ui, submit, form } = await ask(open, pendulum, { speech: "ok", ...size });
    await slowly(page);
    await reading(page).read(ui.replies.last()).click();
    await reading(page).stop(ui.replies.last()).waitFor();
    await page.getByRole("radio").nth(1).check({ force: true });
    const { pill } = reading(page);
    const max = await ui.scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
    let seen = 0;
    for (let up = 0; up <= Math.min(max, 400); up += 20) {
      await ui.scroller.evaluate((el, top) => (el.scrollTop = top), max - up);
      await page.waitForTimeout(80);
      const stop = (await pill.count()) ? await pill.boundingBox() : null;
      if (!stop) continue;
      seen++;
      for (const control of [submit, form.getByRole("button", { name: "Dictate" })]) {
        const box = (await control.boundingBox())!;
        const apart = stop.x >= box.x + box.width || box.x >= stop.x + stop.width || stop.y >= box.y + box.height || box.y >= stop.y + stop.height;
        expect(apart, `${up} px above the end`).toBe(true);
      }
    }
    expect(seen, "it is there further up").toBeGreaterThan(0);
  });

test("while its button is out of sight, a long reply can be stopped above the message box", async ({ open }) => {
  const { page, ui, reply } = await whileRead(open, longChat());
  const { pill, stop, read } = reading(page);
  await expect(pill).toHaveCount(0);
  await ui.scroller.evaluate((el) => (el.scrollTop = 0));
  await expect(pill).toBeVisible();
  const down = (await page.getByRole("button", { name: "Scroll to latest message" }).boundingBox())!;
  const tall = () => ui.scroller.evaluate((el) => el.scrollHeight);
  const withThem = await tall();
  await page.addStyleTag({ content: ".hide-them [data-scroller] > :last-child { display: none }" });
  await page.evaluate(() => document.body.classList.add("hide-them"));
  expect(withThem, "the buttons over the messages make no room for themselves").toBe(await tall());
  await page.evaluate(() => document.body.classList.remove("hide-them"));
  const box = (await pill.boundingBox())!;
  expect(box.y + box.height / 2, "in line with the other button there").toBeCloseTo(down.y + down.height / 2, 0);
  for (const short of [120, 0]) {
    await ui.scroller.evaluate((el, short) => (el.scrollTop = el.scrollHeight - el.clientHeight - short), short);
    await expect(pill, "not beside it, nor so near to it that it would lie over a card's controls").toHaveCount(0);
  }
  await expect(stop(reply)).toBeInViewport();
  await ui.scroller.evaluate((el) => (el.scrollTop = 0));
  await pill.click();
  await isRead(page, false);
  await expect(pill).toHaveCount(0);
  await expect(read(reply)).toHaveCount(1);
});

for (const width of [320, 390])
  test("reading on a phone " + width + " px wide", async ({ open }) => {
    const { page, ui, reply, read } = await whileRead(open, { ...longChat(), ...spent(), phone: true, width });
    const { pill, stop } = reading(page);
    await expect(ui.message, "no keyboard").not.toBeFocused();
    await expect(stop(reply)).toBeInViewport();
    await noOverflow(page);
    await ui.scroller.evaluate((el) => (el.scrollTop = 0));
    await expect(pill).toBeVisible();
    const box = (await pill.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    const note = (await page.getByRole("status").filter({ hasText: "budget" }).boundingBox())!;
    const down = (await page.getByRole("button", { name: "Scroll to latest message" }).boundingBox())!;
    expect(Math.max(box.y + box.height, down.y + down.height), "nothing lies over the note").toBeLessThanOrEqual(note.y);
    const toEnd = (short: number) => ui.scroller.evaluate((el, short) => (el.scrollTop = el.scrollHeight - el.clientHeight - short), short);
    await toEnd(0);
    await expect(pill).toHaveCount(0);
    await toEnd(note.height + 200);
    await expect(pill).toBeVisible();
    // The pad lies over the chat.
    await page.getByRole("button", { name: "Draw", exact: true }).tap();
    const over = page.getByRole("region", { name: "Drawing" });
    await over.getByRole("button", { name: "Stop reading" }).tap();
    await isRead(page, false);
    await expect(over.getByRole("button", { name: "Stop reading" })).toHaveCount(0);
    await over.getByRole("button", { name: "Done" }).tap();
    await ui.scroller.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await read();
    await isRead(page, true);
    // Phones suspend a page that is out of sight.
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await isRead(page, false);
  });

// With ElevenLabs, a scripted one; its protocol is tested in lib/voice/elevenlabs-voice.test.ts.
const four = () => {
  const db = seed();
  db.chats[0].messages[1].text = "The first sentence. The second one. The third one. The fourth one.";
  return { ...primes, db, speech: "ok" };
};
test("in a conversation, the two pills say what each stops", async ({ open }) => {
  const { page, ui } = await open({ ...longChat(), speech: "ok", phone: true });
  const v = voice(page);
  await v.talk.tap();
  await v.says("Listening…").waitFor();
  await slowly(page);
  await reading(page).read(ui.replies.last()).tap();
  await v.says("Waiting while a reply is read…").waitFor();
  await ui.scroller.evaluate((el) => (el.scrollTop = 0));
  const { pill } = reading(page);
  await pill.waitFor();
  const shown = () => pill.evaluate((el) => el.innerText.trim());
  expect(await shown()).toBe("Stop reading");
  await expect(v.stop).toHaveText("Stop");
  const down = (await page.getByRole("button", { name: "Scroll to latest message" }).boundingBox())!;
  expect((await pill.boundingBox())!.x, "beside the arrow").toBeGreaterThan(down.x + down.width);
  await page.setViewportSize({ width: 340, height: 700 });
  expect(await shown(), "there is no room for it").toBe("Stop");
  await pill.tap();
  await v.says("Listening…").waitFor();
});

test("the voice chosen in Settings reads, and is sent one sentence ahead", async ({ open }) => {
  const service = elevenService({ pace: 40 });
  const { page, ui, db } = await open({ ...four(), service });
  const { read, stop, sounds } = reading(page);
  const reply = ui.replies.last();
  expect(service.state.passes, "nothing is asked for before somebody presses").toBe(0);
  await read(reply).click();
  await stop(reply).waitFor();
  await sounds.waitFor();
  expect(service.state.read).toEqual([["The first sentence.", "The second one."]]);
  await stop(reply).click();
  await expect.poll(() => service.state.open).toBe(0);
  await page.waitForTimeout(400);
  expect(service.state.read, "the rest isn't paid for").toEqual([["The first sentence.", "The second one."]]);
  await go(page, "/settings/voice");
  await page.getByRole("button", { name: "Use Mark", exact: true }).click();
  await expect(page.getByRole("region", { name: "Your voice" })).toContainText("Mark");
  await page.goBack();
  await read(reply).click();
  await sounds.waitFor();
  await read(reply).waitFor({ timeout: 10_000 });
  expect(service.state.read[1]).toEqual(["The first sentence.", "The second one.", "The third one.", "The fourth one."]);
  expect(service.state.voices, "what was made in the voice before isn't heard again").toEqual(["v_adam", "v_library1"]);
  expect(db.voiceUsed, "what was sent is counted").toEqual({ "id-1": service.state.amounts["id-1"] });
  expect(service.state).toMatchObject({ passes: 2, open: 0, broken: [] });
  expect(await readAloud(page), "the browser's voice stays silent").toEqual([]);
});

test("with a limit used up the browser's voice reads, a note says why, and it isn't asked again", async ({ open }) => {
  let asked = 0;
  const { page, ui } = await open({ ...four(), ...spent(() => asked++) });
  const { read } = reading(page);
  const reply = ui.replies.last();
  const why = page.getByRole("status").filter({ hasText: "This month’s AI budget is used up, so your browser listens and reads aloud until it resets." });
  await read(reply).click();
  await why.waitFor();
  await expect.poll(() => finished(page)).toEqual(["The first sentence.", "The second one.", "The third one.", "The fourth one."]);
  await expect(why, "it stays to be read").toBeVisible();
  const before = asked;
  await read(reply).click();
  await expect.poll(() => finished(page)).toHaveLength(8);
  await expect(why, "said once").toHaveCount(0);
  expect(asked).toBe(before);
});

test("without a connection the browser's voice reads", async ({ open }) => {
  const { page, ui } = await open({ ...four(), service: elevenService(), allowErrors: [/ERR_INTERNET_DISCONNECTED/] });
  await page.route("**/v2/voice", (route) => route.abort("internetdisconnected"));
  await reading(page).read(ui.replies.last()).click();
  await page.getByRole("status").filter({ hasText: "The usual voice isn’t available, so your browser reads aloud for now." }).waitFor();
  await expect.poll(() => finished(page)).toHaveLength(4);
});

test("heard again, a reply begins at once and isn't paid for twice", async ({ open }) => {
  const service = elevenService({ pace: 20 });
  const { page, ui } = await open({ ...four(), service, init: listenIn });
  const { read, sounds } = reading(page);
  const all = async () => {
    await read(ui.replies.last()).click();
    await sounds.waitFor();
    await read(ui.replies.last()).waitFor({ timeout: 10_000 });
    return (await played(page)).reduce((seconds, sound) => seconds + sound.length, 0);
  };
  const once = await all();
  expect(await all(), "the same sound").toBeCloseTo(2 * once, 3);
  expect(service.state).toMatchObject({ passes: 1, open: 0, read: [["The first sentence.", "The second one.", "The third one.", "The fourth one."]] });
});

test("a connection that breaks off is replaced, and all of the reply is read", async ({ open }) => {
  const service = elevenService({ pace: 20 });
  const { page, ui } = await open({ ...four(), service });
  const { read, sounds } = reading(page);
  const reply = ui.replies.last();
  await read(reply).click();
  await sounds.waitFor();
  await expect.poll(() => service.state.read[0]).toContain("The third one.");
  service.state.cut();
  await read(reply).waitFor({ timeout: 10_000 });
  expect(service.state.read[1]?.at(-1)).toBe("The fourth one.");
  expect(service.state).toMatchObject({ passes: 2, open: 0, broken: [] });
  expect(await readAloud(page), "the browser's voice wasn't needed").toEqual([]);
  await expect(page.getByRole("note")).toHaveCount(0);
});

// A conversation and Read aloud take turns with one connection -----------------------
/** A conversation with the service that has just heard something. */
async function heard(open: (o?: OpenOptions) => Promise<Opened>, options: OpenOptions = {}) {
  const service = elevenService({ sentences: ["tell me more"], pace: 60 });
  const opened = await open({ ...four(), service, live: true, ...options });
  const v = voice(opened.page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await opened.page.waitForTimeout(500);
  await talk(opened.page, true);
  await opened.page.waitForTimeout(700);
  await talk(opened.page, false);
  await v.says("Thinking…").waitFor({ timeout: 10_000 });
  return { ...opened, v, service };
}
test("read while the teacher thinks: its reply waits, is then read, and the microphone opens", async ({ open }) => {
  const { page, ui, v, service } = await heard(open);
  await reading(page).read(ui.replies.first()).click();
  await reading(page).sounds.waitFor();
  await stream(page, { type: "text", text: "New one. New two." }, { type: "done" }, null);
  await expect(ui.replies.last()).toContainText("New two.");
  await v.says("Waiting while a reply is read…").waitFor();
  await reading(page).read(ui.replies.first()).waitFor({ timeout: 10_000 });
  await v.says(/^Speaking…/).waitFor();
  await v.says("Listening…").waitFor();
  expect(service.state.read.flat()).toEqual(["The first sentence.", "The second one.", "The third one.", "The fourth one.", "New one.", "New two."]);
  await v.stop.click();
  await expect.poll(() => service.state.open).toBe(0);
  expect(service.state.broken).toEqual([]);
});

test("read while the teacher speaks: another reply, then its own, then all is hung up", async ({ open }) => {
  const { page, ui, v, service } = await heard(open);
  await stream(page, { type: "text", text: "New one is a sentence. New two is another one. New three is the last." }, { type: "done" }, null);
  await v.says(/^Speaking…/).waitFor();
  await expect.poll(() => service.state.read.flat()).toContain("New one is a sentence.");
  await reading(page).read(ui.replies.first()).click();
  await reading(page).sounds.waitFor();
  await reading(page).stop(ui.replies.first()).click();
  await v.says(/^Speaking…/).waitFor();
  await reading(page).read(ui.replies.last()).click();
  await reading(page).sounds.waitFor();
  expect(service.state.open, "one connection reads, and none hears").toBeLessThanOrEqual(1);
  await v.stop.click();
  await expect(v.talk).toBeVisible();
  await expect(page.locator("[data-reading]")).toHaveCount(0);
  await expect.poll(() => service.state.open).toBe(0);
  expect(service.state.broken).toEqual([]);
});

test("hung up before the reading could begin, nothing is read", async ({ open }) => {
  const o = four();
  o.db.chats[0].messages[1].text = "So $x^2 = 4$ and $y^2 = 9$. Then more of it.";
  const late = async () => (await new Promise((later) => setTimeout(later, 1_200)), [200, { said: "So x squared is four, and y squared is nine." }]);
  const service = elevenService();
  const { page, ui } = await open({ ...o, service, routes: { "/v2/voice/maths": late } });
  const v = voice(page);
  await v.talk.click();
  await v.says("Listening…").waitFor();
  await reading(page).read(ui.replies.last()).click();
  await v.says("Waiting while a reply is read…").waitFor();
  await v.stop.click();
  await expect(page.locator("[data-reading]")).toHaveCount(0);
  await page.waitForTimeout(1_800);
  expect(service.state.read.flat()).toEqual([]);
  expect(service.state).toMatchObject({ open: 0, broken: [] });
});

test("two replies in turn, quickly: one voice, and no connection stays", async ({ open }) => {
  const service = elevenService({ pace: 60 });
  const o = four();
  const { at } = o.db.chats[0].messages[0];
  o.db.chats[0].messages.push({ id: "m_x1", role: "user", text: "More", at }, { id: "m_x2", role: "assistant", text: "Second reply one. Second reply two. Second reply three.", at });
  const { page, ui } = await open({ ...o, service });
  for (const [i, wait] of [150, 150, 500, 900, 150, 900].entries()) {
    const under = i % 2 ? ui.replies.last() : ui.replies.first();
    await under.hover();
    await reading(page).read(under).click();
    await page.waitForTimeout(wait);
    await expect(page.locator("[data-reading]")).toHaveCount(1);
    expect(service.state.open).toBeLessThanOrEqual(1);
  }
  await reading(page).stop(ui.replies.last()).click();
  await expect.poll(() => service.state.open).toBe(0);
  expect(service.state.broken).toEqual([]);
  expect(await readAloud(page), "the browser's voice stays silent").toEqual([]);
});

// In two languages. When each piece is heard, and how little silence there is
// between them, is tested without a browser in lib/voice/phrases.test.ts.
const two = 'The word [xin chào](say:vi "hello") means hello. And [tạm biệt](say:vi "goodbye") is goodbye.';
test("a phrase of the language they learn is said by its own voice, in its place", async ({ open }) => {
  const service = elevenService({ pace: 40 });
  const { page, ui, db, phrase, about } = await teach(open, { text: two, service, db: learner(), init: listenIn });
  const { read, sounds } = reading(page);
  const reply = ui.replies.last();
  await read(reply).click();
  await sounds.waitFor();
  await read(reply).waitFor({ timeout: 10_000 });
  expect(await whoReads(page)).toEqual(["usual", "phrase", "usual", "phrase", "usual"]);
  const all = await played(page);
  for (const [i, { at }] of all.entries()) if (i) expect(at, "one after the other").toBeGreaterThan(all[i - 1].at + all[i - 1].length - 0.001);
  expect(service.state).toMatchObject({ read: [["The word", "means hello.", "And", "is goodbye."]], passes: 1, open: 0, broken: [] });
  expect(db.said).toEqual(["vi: xin chào", "vi: tạm biệt"]);
  expect(await readAloud(page), "the browser's voice stays silent").toEqual([]);
  // It is the sound that a press on it plays, so there is nothing more to pay for.
  await phrase("xin chào").click();
  await about.waitFor();
  await expect.poll(() => played(page).then((now) => now.length)).toBe(all.length + 1);
  expect(db.said).toHaveLength(2);
});

test("phrases that the teacher forgot to mark are said by that voice too: just those that are underlined", async ({ open }) => {
  const text = [
    'To a woman you say [xin chào chị](say:vi "hello"). The word **sữa** means “milk”: “Cô uống sữa.” is about *her*, not about her **son**.',
    "| Word | Meaning |\n| --- | --- |\n| **uống** | **to drink** |",
    "This stays as it is: `“sữa”`, [**sữa**](https://example.com/milk) and **sữa = milk**.",
  ].join("\n\n");
  const service = elevenService({ pace: 20 });
  const db = learner();
  db.words.vi = Object.entries({ sữa: "milk", cô: "you (a woman)", uống: "to drink", son: "lipstick" }).map(([word, meaning]) => ({ word, meaning, status: "learning" }));
  const { page, ui } = await teach(open, { text, service, db, init: listenIn });
  const reply = ui.replies.last();
  await expect(reply.locator("[data-say]")).toHaveText(["xin chào chị", "sữa", "Cô uống sữa.", "uống"]);
  await reading(page).read(reply).click();
  await reading(page).sounds.waitFor();
  await reading(page).read(reply).waitFor({ timeout: 15_000 });
  expect(db.said).toEqual(["vi: xin chào chị", "vi: sữa", "vi: Cô uống sữa.", "vi: uống"]);
  expect(await whoReads(page)).toEqual(["usual", "phrase", "usual", "phrase", "usual", "phrase", "usual", "phrase", "usual"]);
  expect(service.state.read.flat().join(" "), "the rest is the usual voice's").toMatch(/^To a woman you say The word means “milk”:? is about her, not about her son\. .*sữa equals milk\.$/);
});

test("stopped in the middle of a phrase it is quiet, and nothing more is asked for", async ({ open }) => {
  const service = elevenService({ pace: 40 });
  const { page, ui, db } = await teach(open, { text: two, service, db: learner(), init: listenIn, routes: { "/v2/voice/say": () => [200, silent(20)] } });
  const reply = ui.replies.last();
  await reading(page).read(reply).click();
  await expect.poll(() => whoReads(page), "what follows it is ready").toEqual(["usual", "phrase", "usual"]);
  await reading(page).stop(reply).click();
  const { length } = await played(page);
  expect((await played(page)).slice(-2).map((sound) => sound.stopped)).toEqual([true, true]);
  await expect.poll(() => service.state.open).toBe(0);
  await page.waitForTimeout(400);
  expect(await played(page)).toHaveLength(length);
  expect(service.state).toMatchObject({ read: [["The word", "means hello."]], broken: [] });
  expect(db.turns).toEqual([]);
});

test("a phrase that can't be made is read by the usual voice, and the reading goes on", async ({ open }) => {
  const service = elevenService({ pace: 20 });
  const refuse = (_: unknown, { text }: { text: string }) => (text === "xin chào" ? [429, { error: "The monthly AI budget is used up.", limit: "budget" }] : [200, silent(0.25)]);
  const { page, ui } = await teach(open, { text: two, service, db: learner(), init: listenIn, routes: { "/v2/voice/say": refuse }, allowErrors: [/429/] });
  const reply = ui.replies.last();
  await reading(page).read(reply).click();
  await reading(page).sounds.waitFor();
  await reading(page).read(reply).waitFor({ timeout: 10_000 });
  expect(service.state.read).toEqual([["The word", "xin chào", "means hello.", "And", "is goodbye."]]);
  expect(await whoReads(page)).toEqual(["usual", "phrase", "usual"]);
});

test("without the service, the browser says a phrase with a voice of its language", async ({ open }) => {
  const voices = [{ name: "Karen", lang: "en-AU", localService: true, default: true }, { name: "Linh", lang: "vi-VN", localService: true, default: false }];
  const { page, ui } = await teach(open, { text: two + ' In French, [salut](say:fr "hi").', service: undefined, db: learner(), init: `window.__speech.voices = ${JSON.stringify(voices)};` });
  await reading(page).read(ui.replies.last()).click();
  await expect.poll(() => finished(page)).toEqual(["The word", "xin chào", "means hello.", "And", "tạm biệt", "is goodbye.", "In French, salut."]);
  expect(await page.evaluate(() => window.__speech.by), "none here speaks French").toEqual(["Karen", "Linh", "Karen", "Karen", "Linh", "Karen", "Karen"]);
});

test("a small table is read row by row", async ({ open }) => {
  const text = 'Three greetings:\n\n| Vietnamese | Said | When |\n|---|---|---|\n| [xin chào](say:vi "hello") | /sin˧ tɕaːw˨˩/ | to anyone |\n| [chào](say:vi "hi") | /tɕaːw˨˩/ | among friends |\n\nSay each one twice.';
  const service = elevenService({ pace: 20 });
  const { page, ui, db } = await teach(open, { text, service, db: learner(), init: listenIn });
  const reply = ui.replies.last();
  await reading(page).read(reply).click();
  await reading(page).sounds.waitFor();
  await reading(page).read(reply).waitFor({ timeout: 10_000 });
  expect(service.state.read).toEqual([["Three greetings:", "Vietnamese, When.", "to anyone.", "among friends.", "Say each one twice."]]);
  expect(db.said).toEqual(["vi: xin chào", "vi: chào"]);
  expect(await whoReads(page)).toEqual(["usual", "phrase", "usual", "phrase", "usual"]);
});
