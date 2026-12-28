// The sounds of a word: tiles that play one by itself and open a card about it,
// and its tone with one's own voice over it. The microphone is one steady note
// and the ear is scripted (tests/support/ear.ts); recordings and hums are real.
import type { Page } from "@playwright/test";
import { expect, noOverflow, test } from "../support/app";
import { arabic, arabicSaid, askToSay, bonjour, bonjourSaid, card, greeted, japanese, japaneseSaid, learner, oneWord, oneWordSaid, speak, speaking, teach } from "../support/ear";
import { listenIn, played } from "../support/speech";
import inventory from "../../lib/speech/sounds/inventory.json" with { type: "json" };
import { aboutSound, aboutTones } from "../../lib/speech/sounds";
import { tone } from "../../lib/speech/tones";

const listening = (script: Parameters<typeof speaking>[0] = { readings: [greeted] }) => {
  const options = speaking(script);
  return { ...options, init: options.init + ";" + listenIn };
};
/** Says the phrase, and gives the tiles of its weakest word. */
async function said(open: any, options: Parameters<typeof askToSay>[1] = listening()) {
  const asked = await askToSay(open, options);
  await asked.card.record.click();
  await speak(asked.page);
  await asked.card.send.waitFor();
  return { ...asked, ...sounds(asked.card.root) };
}
const sounds = (root: any) => ({
  tile: (name: string | RegExp) => root.getByRole("list", { name: /^Sounds in/ }).getByRole("button", { name }),
  about: (name: string) => root.getByRole("group", { name: "About " + name }),
});
const count = (page: Page) => played(page).then((p) => p.length);
const running = (page: Page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && Number(a.effect?.getComputedTiming().duration) > 1).length);

test("a tile plays its sound alone, and says how it's made", async ({ open }) => {
  const { page, card: c, tile, about, db } = await said(open);
  const spoken = db.said.length;
  await tile("light ch, 38 %, not clear yet").click();
  const ch = about("light ch");
  await expect(ch).toContainText("written ch, tr");
  await expect(ch).toContainText("near the ch of “cheap”");
  await expect(ch.getByRole("link", { name: "Halibutt" }), "who made the recording").toHaveAttribute("href", /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
  await expect(ch.getByRole("link", { name: "CC BY-SA 3.0" })).toBeVisible();
  await expect.poll(() => count(page)).toBe(1);
  const [first] = await played(page);
  expect(first.length, "a recording of one sound").toBeLessThan(1.5);
  expect(db.said.length, "not the voice").toBe(spoken);
  // Again, and what it isn't.
  await ch.getByRole("button", { name: "Hear it alone" }).click();
  await expect.poll(() => count(page)).toBe(2);
  await ch.getByRole("button", { name: "Hear tʃ" }).click();
  await expect.poll(() => count(page)).toBe(3);
  expect((await played(page))[2].seconds).not.toBe(first.seconds);

  // The long a and the short one are the same recording: one is cut off.
  await tile(/^long a/).click();
  await expect(ch, "one card at a time").toHaveCount(0);
  await expect(tile(/^long a/)).toHaveAttribute("aria-expanded", "true");
  await about("long a").getByRole("button", { name: "Hear a", exact: true }).click();
  await expect.poll(() => count(page)).toBe(5);
  const [long, short] = (await played(page)).slice(-2);
  expect(short.seconds).toBe(long.seconds);
  expect(short.length).toBeLessThan(long.length / 2);
  // Its example is said by the voice.
  await about("long a").getByRole("button", { name: "Hear the example ba" }).click();
  await expect.poll(() => db.said.slice(spoken)).toEqual(["vi: ba"]);
  // Another word has other sounds.
  await c.word("anh").check({ force: true });
  await expect(c.root.getByRole("group", { name: /^About/ })).toHaveCount(0);
});

test("by keyboard: open, close, and go on", async ({ open }) => {
  const { page, tile, about, card: c } = await said(open);
  await tile(/^light ch/).focus();
  await page.keyboard.press("Enter");
  await about("light ch").waitFor();
  await expect(tile(/^light ch/), "one can go on to the next").toBeFocused();
  await page.keyboard.press("Tab");
  await expect(tile(/^long a/)).toBeFocused();
  await page.keyboard.press("Space");
  await about("long a").waitFor();
  await page.keyboard.press("Escape");
  await expect(about("long a")).toHaveCount(0);
  await expect(tile(/^long a/)).toBeFocused();
  await page.keyboard.press("Enter");
  await about("long a").getByRole("button", { name: "Hide this sound" }).click();
  await expect(about("long a")).toHaveCount(0);
  await expect(tile(/^long a/)).toBeFocused();
  await expect(c.send, "the result is still there").toBeVisible();
});

test("in a reply, Escape closes the sound first and then the practice", async ({ open }) => {
  const { page } = await teach(open, speaking({ readings: [greeted] }));
  await page.getByRole("button", { name: "Xin chào anh" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Practise" }).click();
  const region = page.getByRole("region", { name: "Practise “Xin chào anh”" });
  const practice = card(region);
  await practice.record.click();
  await speak(page);
  await practice.again.waitFor();
  await sounds(region).tile(/^light ch/).click();
  await sounds(region).about("light ch").waitFor();
  await page.keyboard.press("Escape");
  await expect(region.getByRole("group", { name: /^About/ })).toHaveCount(0);
  await expect(region).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(region).toHaveCount(0);
});

test("the tone is drawn and hummed, with one's own voice over it", async ({ open }) => {
  const { page, tile, about } = await said(open);
  await tile("huyền tone, sinking, not judged").click();
  const tone = about("the tone huyền");
  await expect(tone).toContainText("It isn’t a voice.");
  await expect(tone.locator("[data-own]").first(), "their own line").toBeAttached();
  await expect(tone).toContainText("the thin line");
  await expect.poll(() => count(page)).toBe(1);
  expect((await played(page))[0].seconds).toBeCloseTo(0.6, 1);
  // The note they sang is steady, so the line is level: it isn't the curve.
  const line = await tone.locator("[data-own]").first().getAttribute("d");
  const heights = [...line!.matchAll(/ ([\d.]+)/g)].map(([, y]) => Number(y));
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(4);
  const dot = tone.locator("[data-dot]");
  await tone.getByRole("button", { name: "Hear yourself say chào" }).click();
  const from = await expect.poll(() => dot.evaluate((el: any) => (el.style.opacity === "1" ? Number(el.getAttribute("cx")) : 0)), "a dot goes along it").toBeGreaterThan(40).then(() => 40);
  await expect.poll(() => dot.evaluate((el: any) => Number(el.getAttribute("cx")))).toBeGreaterThan(from + 40);
  await expect.poll(() => dot.evaluate((el: any) => el.style.opacity), "and is gone afterwards").toBe("0");
});

test("where no pitch is found, none is drawn", async ({ open }) => {
  // The ear says that the word was before anybody spoke.
  const [xin, chào, anh] = greeted.words;
  const early = { ...greeted, words: [xin, { ...chào, start: 0, end: 0.12 }, anh] };
  const { tile, about } = await said(open, speaking({ readings: [early] }));
  await tile(/^huyền tone/).click();
  await expect(about("the tone huyền")).toContainText("Couldn’t find the pitch in this one");
  await expect(about("the tone huyền").locator("[data-own]")).toHaveCount(0);
  await expect(about("the tone huyền").getByRole("button", { name: /yourself/ })).toHaveCount(0);
});

test("a single word says that only the shape can be compared", async ({ open }) => {
  const { tile, about } = await said(open, { ...speaking({ readings: [oneWordSaid] }), phrase: oneWord });
  await tile(/^ngang tone/).click();
  await expect(about("the tone ngang")).toContainText("only the shape of your line can be compared");
});

test("the accent decides what a letter sounds like, and how a tone runs", async ({ open }) => {
  const db = learner();
  db.learning[0].accent = "Saigon";
  const south = await said(open, { ...speaking({ readings: [greeted] }), db });
  await south.tile("huyền tone, falling, not judged").waitFor();
  await south.tile(/^light ch/).click();
  await expect(south.about("light ch")).toContainText(/written ch(?!, tr)/);
  await south.page.close();
  const other = learner();
  other.learning[0].accent = "Huế";
  const hue = await said(open, { ...listening(), db: other });
  await hue.tile("huyền tone, written à, not judged").click();
  const tone = hue.about("the tone huyền");
  await expect(tone).toContainText("Huế says its tones in its own way");
  await expect(tone.locator("svg[viewBox]").filter({ has: hue.page.locator("[data-dot]") }), "nobody has checked a curve").toHaveCount(0);
  await expect(tone.getByRole("button", { name: "Hear it hummed" })).toHaveCount(0);
  await expect.poll(() => count(hue.page), "the word is heard instead").toBe(1);
});

test("an answered question has no recording, but its sounds open", async ({ open }) => {
  const { page, summary, db } = await askToSay(open, { ...listening(), answer: { reading: greeted, tries: 1 } });
  await card(summary).word("chào").check({ force: true });
  const { tile, about } = sounds(summary);
  await tile(/^light ch/).click();
  await about("light ch").waitFor();
  await expect.poll(() => count(page)).toBe(1);
  await tile(/^huyền tone/).click();
  await expect(about("the tone huyền").locator("[data-own]")).toHaveCount(0);
  await expect(about("the tone huyền"), "nothing was missed").not.toContainText("Couldn’t find");
  expect(db.said).toEqual([]);
});

test("a language without a voice: what has a recording plays, the rest is told", async ({ open }) => {
  const { page, tile, about } = await said(open, { speech: "ok", init: speaking({ readings: [arabicSaid] }).init + ";" + listenIn, phrase: arabic });
  await tile(/^k that hisses/).click();
  await expect.poll(() => count(page)).toBe(1);
  await about("k that hisses").getByRole("button", { name: "Hear it alone" }).waitFor();
  await page.close();
  const ja = await said(open, { speech: "ok", init: speaking({ readings: [bonjourSaid] }).init, phrase: bonjour });
  await ja.tile(/^nasal aw/).click();
  await expect(ja.about("nasal aw"), "the plain aw would be the wrong sound").not.toContainText("Listen");
  await expect(ja.about("nasal aw").getByRole("button", { name: "Hear ɔ" })).toBeVisible();
});

test("a recording that can't be had says so, and can be tried again", async ({ open }) => {
  const options = listening();
  const asked = await askToSay(open, { ...options, allowErrors: [/404/] });
  let missing = true;
  await asked.page.route("**/sounds/**", (route) => (missing ? route.fulfill({ status: 404, body: "" }) : route.continue()));
  await asked.card.record.click();
  await speak(asked.page);
  await asked.card.send.waitFor();
  const { tile, about } = sounds(asked.card.root);
  await tile(/^light ch/).click();
  await expect(about("light ch").getByRole("alert")).toContainText("Couldn’t play that.");
  missing = false;
  await about("light ch").getByRole("button", { name: "Hear it alone" }).click();
  await expect.poll(() => count(asked.page)).toBe(1);
  await expect(about("light ch").getByRole("alert")).toHaveCount(0);
});

for (const width of [320, 1280])
  test("every name fits its tile at " + width + " px, in any script", async ({ open }) => {
    test.setTimeout(90_000);
    const names = new Set<string>();
    for (const [key, units] of Object.entries(inventory)) {
      const [lang, accent] = key.split(" ");
      for (const unit of Object.keys(units)) for (const end of [false, true]) names.add(aboutSound(unit, { lang, accent, end }).name);
    }
    for (const accent of ["Hanoi", "Saigon", "Huế"]) for (const key of ["ngang", "huyền", "sắc", "hỏi", "ngã", "nặng"]) for (const stopped of [false, true]) names.add(aboutTones([tone(key, "vi", { accent, stopped })!], { lang: "vi", accent }).name);
    for (const [phrase, reading] of [[bonjour, bonjourSaid], [arabic, arabicSaid], [japanese, japaneseSaid], [oneWord, oneWordSaid]] as const) {
      const { page, card: c, tile } = await said(open, { ...speaking({ readings: [reading] }), ...(width < 700 && { phone: true }), width, height: 700, phrase });
      const tiles = c.root.getByRole("list", { name: /^Sounds in/ }).getByRole("button");
      await tiles.first().waitFor();
      for (const at of await tiles.all()) {
        await at.click();
        await c.root.getByRole("group", { name: /^About/ }).waitFor();
        await noOverflow(page);
      }
      // On a phone the card opens in sight, down to its end.
      await expect.poll(() => c.root.getByRole("group", { name: /^About/ }).evaluate((el: Element) => Math.round(el.getBoundingClientRect().bottom - el.closest("[data-scroller]")!.getBoundingClientRect().bottom))).toBeLessThanOrEqual(0);
      if (phrase === oneWord) {
        const cut = await tile(/^ng,/).first().evaluate((el: HTMLElement, names: string[]) => {
          const at = el.lastElementChild as HTMLElement;
          return names.filter((name) => ((at.textContent = name), at.scrollWidth > at.clientWidth));
        }, [...names]);
        expect(cut, "names that are cut off").toEqual([]);
      }
      await page.close();
    }
  });

test("reduced motion: the card is just there, and the dot stands at the end", async ({ open }) => {
  const { page, tile, about } = await said(open, { ...listening(), reducedMotion: "reduce" });
  await tile(/^huyền tone/).click();
  const dot = about("the tone huyền").locator("[data-dot]");
  await expect.poll(() => dot.evaluate((el: any) => (el.style.opacity === "1" ? Number(el.getAttribute("cx")) : 0))).toBeGreaterThan(180);
  expect(await running(page)).toBe(0);
});
