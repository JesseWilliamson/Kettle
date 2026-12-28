// The whole program with an account, and without one. The site is a stand-in in
// a process of its own (tests/support/account-site.ts): its routes and stores
// are the real ones, and AWS, signing in and Claude are played. The test does
// the browser's part. SHOTS keeps pictures of what there is to see.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, test } from "node:test";
import { startSite } from "../../tests/support/account-site.mjs";
import { choose, close, connectAgent, end, everyFile, keychain, newChat, open, say, settings, trouble } from "./program.mjs";

let folder, app, page, site;
/** What the app opened in the system's browser. */
const opened = () => app.evaluate(() => globalThis.opened);
async function start() {
  ({ app, page } = await open(folder, { LEARNBETTER_SITE: site.site, LEARNBETTER_STORAGE: site.storage }));
  await app.evaluate(({ shell }) => {
    globalThis.opened = [];
    shell.openExternal = async (url) => void globalThis.opened.push(url);
  });
}
const shot = async (name, of = page) => {
  if (!process.env.SHOTS) return;
  mkdirSync(process.env.SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await of.screenshot({ path: join(process.env.SHOTS, name + ".png") });
};
const sidebar = () => page.getByRole("navigation").first();
/** A chat in the sidebar, which can have it in two lists. */
const listed = (title) => sidebar().getByText(title).first();
const text = (words) => page.getByText(words).first();
/** Nothing in sight is about an account. */
const noAccount = async () => {
  const seen = await page.locator("body").innerText();
  assert.doesNotMatch(seen, /sign(ed)? (in|out|up)|log ?(in|out)|account|dev@localhost/i);
  assert.equal(await page.getByRole("button", { name: /account/i }).count(), 0);
};
const until = async (seen) => {
  for (let i = 0; !(await seen()); i++) {
    assert.ok(i < 200, "It didn't happen: " + seen);
    await page.waitForTimeout(50);
  }
};
/** Clicks what begins it, up to where the browser is open. */
async function begin(button) {
  const before = (await opened()).length;
  await page.getByRole("button", { name: button, exact: true }).click();
  if (!keychain) {
    await text("This computer has no keychain that Learnbetter can use").waitFor();
    assert.equal((await opened()).length, before);
    if (button === "Sign in") await shot("signing-in-without-keychain");
    await page.getByRole("button", { name: "Store it all the same" }).click();
  }
  await text("Finish signing in in your browser.").waitFor();
  await until(async () => (await opened()).length > before);
}
/** What the person does in the browser. */
async function approve(who = "ada") {
  const answer = await fetch(await site.approve(who, (await opened()).at(-1)));
  assert.match(await answer.text(), /You can go back to Learnbetter/);
}
const chats = async (who = "ada") => (await site.browser(who, "/v2/chats")).json.chats.map((c) => c.title);

before(async () => {
  folder = mkdtempSync(join(tmpdir(), "learnbetter-account-"));
  site = await startSite();
  await site.say("ada", { text: "What are primes?", model: "claude-opus-5-6" });
  await site.forget();
  await start();
});
afterEach(async (t) => {
  if (!t.passed) await shot("failed: " + t.name.slice(0, 40)).catch(() => {});
});
after(async () => {
  await end(app);
  await site?.stop();
  rmSync(folder, { recursive: true, force: true });
});

test("is there to be used at once, without a word about an account outside its settings", async () => {
  await page.getByRole("heading", { name: "Choose who teaches you" }).waitFor();
  await noAccount();
  await shot("first-screen");
  // The bottom of the sidebar is the way to Settings, which opens on the models.
  const bottom = sidebar().getByRole("link", { name: "Settings", exact: true });
  await bottom.waitFor();
  assert.equal(await sidebar().getByRole("link", { name: /usage|budget/i }).count(), 0);
  await bottom.click();
  await page.getByRole("heading", { name: "Models", exact: true }).waitFor();
  await noAccountButItsSection();
  await connectAgent(page);
  await say(page, "LOOK here");
  await text(/Found: /).waitFor();
  await text("Small · included in your plan").waitFor();
  await noAccount();
  await shot("sidebar-without-account");
  assert.deepEqual(await opened(), []);
  assert.deepEqual(await site.log(), []);
  // The same gear stands in the header while the sidebar is hidden.
  await page.getByRole("button", { name: "Hide sidebar" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  await page.getByRole("heading", { name: "Models", exact: true }).waitFor();
  await page.getByRole("button", { name: "Show sidebar" }).click();
});
test("says in its settings what of speech comes with an account, and offers none of it", async () => {
  await settings(page, "Voice");
  await text("this computer’s own voice reads the reply, if it has one").waitFor();
  assert.equal(await page.getByRole("switch").count(), 0, "Nobody talks here, so there is nothing to read or to see meanwhile");
  await shot("voice-without-account");
  await settings(page, "Languages");
  await text("A native voice, and practising how you say them, come with a Learnbetter account").waitFor();
  await page.getByRole("button", { name: "Add a language" }).click();
  await page.getByRole("menuitem", { name: "Vietnamese" }).click();
  const card = page.getByLabel("Vietnamese", { exact: true });
  await card.getByText("Your teacher uses it.", { exact: true }).waitFor();
  assert.equal(await card.getByRole("button", { name: /voice/i }).count(), 0);
  await shot("languages-without-account");
  await listed("LOOK here").click();
  await text(/Found: /).waitFor();
  assert.equal(await page.getByRole("button", { name: /dictate|conversation/i }).count(), 0);
  // This one has no voice: Chromium has none of its own on Linux.
  await page.getByRole("button", { name: "Read aloud" }).last().click();
  await text("This computer has no voice to read aloud with. How to get one is in Settings, under Voice.").waitFor();
  await noAccount();
  assert.deepEqual(await site.log(), []);
});
async function noAccountButItsSection() {
  const names = await page.getByRole("navigation", { name: "Settings" }).getByRole("link").allInnerTexts();
  assert.deepEqual(names.slice(0, 3).map((n) => n.trim()), ["Models", "This computer", "Account"]);
}

test("signs in through the browser, in Settings, Account", async () => {
  await settings(page, "Account");
  await text("Learnbetter works without one.").waitFor();
  await shot("account-signed-out");
  await begin("Sign in");
  await shot("account-signing-in");
  const [address] = await opened();
  assert.equal(new URL(address).origin + new URL(address).pathname, site.site + "/auth/desktop");
  await page.getByRole("button", { name: "Open again" }).click();
  await until(async () => (await opened()).length === 2);
  assert.equal((await opened())[1], address);
  await page.getByRole("button", { name: "Cancel" }).click();
  await text("Finish signing in in your browser.").waitFor({ state: "hidden" });
  await assert.rejects(fetch(await site.approve("ada", address)), "Nobody listens any more");

  await begin("Sign in");
  await approve();
  await text("You are signed in as Ada (ada@example.com).").waitFor();
  await shot("account-signed-in");
  // The chats of the account, and not those of this computer.
  await listed("What are primes?").waitFor();
  assert.equal(await sidebar().getByText("LOOK here").count(), 0);
  await page.getByRole("button", { name: "Manage" }).click();
  await until(async () => (await opened()).at(-1) === site.site + "/settings/account");
  await newChat(page);
  await shot("sidebar-signed-in");
});

test("an agent of one's own answers in a chat of the account, which the browser has then", async () => {
  await page.getByRole("button", { name: /^Model:/ }).click();
  await page.getByRole("button", { name: /^Change model/ }).click();
  const models = page.getByRole("group", { name: "Select model" });
  await models.getByRole("button", { name: /^Opus 5\.6/ }).waitFor();
  await models.getByRole("button", { name: /^Small/ }).waitFor();
  await shot("model-menu");
  await page.keyboard.press("Escape");
  await choose(page, /^Small/);
  await say(page, "LOOK in my account");
  await text(/Found: /).waitFor();
  await text("Small · included in your plan").waitFor();
  await shot("agent-in-account");
  assert.ok((await chats()).includes("LOOK in my account"));
  const { id } = (await site.browser("ada", "/v2/chats")).json.chats.find((c) => c.title === "LOOK in my account");
  assert.match((await site.browser("ada", "/v2/chats/get", { id })).text, /Let me look\..*Found: /s);
  // The answer came from here: the site's own Claude wasn't asked.
  assert.equal((await site.log()).filter(({ path }) => path === "/chat").length, 0);

  await choose(page, /^Opus 5\.6/);
  await say(page, "And yours?");
  await text("Hello from the site.").waitFor();
  assert.equal((await site.log()).filter(({ path }) => path === "/chat").length, 1);
});

test("an agent of one's own can ask for something to be said, which the site knows the sounds of", async () => {
  await settings(page, "Languages");
  // Those of the account, not those of this computer.
  await text("A native voice with the accent you choose says them.").waitFor();
  assert.equal(await page.getByLabel("Vietnamese", { exact: true }).count(), 0);
  await newChat(page);
  await choose(page, /^Small/);
  await say(page, "PRONOUNCE");
  await text("Let your voice fall gently.").waitFor();
  await page.getByRole("button", { name: "Listen" }).waitFor();
  await page.getByRole("button", { name: /^(Record|Say it)/ }).waitFor();
  assert.ok((await site.log()).some(({ path, status }) => path === "/v2/speech/sounds" && status === 200));
  await shot("something-to-say");
  // The next ones go on with the site's.
  await choose(page, /^Opus 5\.6/);
});

test("nothing that opens the account is readable anywhere", async () => {
  const tokens = (await site.log()).flatMap(({ headers }) => headers["x-learnbetter-desktop"] ?? []);
  assert.ok(tokens.length);
  const stored = everyFile(folder) + (await page.content()) + (await page.evaluate(() => JSON.stringify([localStorage, sessionStorage])));
  for (const token of new Set(tokens)) assert.ok(!stored.includes(token));
  assert.equal(JSON.parse(readFileSync(join(folder, "keys.json"), "utf8")).weak, !keychain);
});

test("is signed in the next time, too, and says when the account is out of reach", async () => {
  await close(app);
  await start();
  await listed("LOOK in my account").waitFor();
  await site.away(true);
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await trouble(page).getByText("Couldn’t reach Learnbetter, where your account is.").waitFor();
  await shot("out-of-reach");
  await site.away(false);
  await page.getByRole("button", { name: "Try again" }).click();
  await trouble(page).waitFor({ state: "hidden" });
});

test("a sign-in that ended locks nothing, and what is being written stays", async () => {
  await newChat(page);
  const box = page.getByRole("textbox", { name: /message/i });
  await box.fill("Half a thou");
  const [computer] = (await site.browser("ada", "/v2/desktop-link", { action: "list" })).json.computers;
  await site.browser("ada", "/v2/desktop-link", { action: "remove", id: computer.id });
  await page.keyboard.type("ght");
  await page.keyboard.press("Enter");
  await trouble(page).getByText("This computer isn’t signed in to your account any more.").waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  await shot("sign-in-ended");
  await settings(page, "Account");
  await text("You were signed in as Ada (ada@example.com).").waitFor();
  await page.getByRole("button", { name: "Go on without the account" }).first().waitFor();
  await page.evaluate(() => history.go(-2));
  await text("Half a thought").waitFor();
  await begin("Sign in again");
  await approve();
  await trouble(page).waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "Retry" }).click();
  await text("Hello from the site.").waitFor();
  assert.ok((await chats()).includes("Half a thought"));
});

test("logs out in Settings, Account, and has what is on this computer again", async () => {
  await settings(page, "Account");
  await page.getByRole("button", { name: "Log out" }).click();
  await text("Learnbetter works without one.").waitFor();
  await listed("LOOK here").waitFor();
  assert.equal(await sidebar().getByText("What are primes?").count(), 0);
  assert.deepEqual((await site.browser("ada", "/v2/desktop-link", { action: "list" })).json.computers, []);
  assert.ok(!everyFile(folder).includes("ada@example.com"));
  await newChat(page);
  await page.getByRole("textbox", { name: /message/i }).waitFor();
  await noAccount();
  await listed("LOOK here").click();
  await text(/Found: /).waitFor();
  // The account has what it had.
  assert.ok((await chats()).includes("LOOK in my account"));
});

test("goes on without the account when that is out of reach", async () => {
  await settings(page, "Account");
  await begin("Sign in");
  await approve();
  await text("You are signed in as Ada (ada@example.com).").waitFor();
  await site.away(true);
  await close(app);
  await start();
  await trouble(page).getByText("Couldn’t reach Learnbetter, where your account is.").waitFor();
  await newChat(page);
  await page.getByRole("textbox", { name: /message/i }).fill("Not sent yet");
  await page.getByRole("button", { name: "Go on without the account" }).click();
  await listed("LOOK here").waitFor();
  await until(async () => (await page.getByRole("textbox", { name: /message/i }).inputValue()) === "Not sent yet");
  await settings(page, "Account");
  await text("Remove this computer at 127.0.0.1").waitFor();
  await shot("left-unsaid");
  await site.away(false);
});
