import type { Page } from "@playwright/test";
import { seed } from "../support/account";
import { expect, go, type Opened, type OpenOptions, test } from "../support/app";
import { elevenService } from "../support/elevenlabs";
import { iPhone, sessions } from "../support/speech";

const background = (page: Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test("settings show account, usage, agents and appearance", async ({ open }) => {
  const { page, ui } = await open({ at: "/settings" });
  const sections = page.getByRole("navigation", { name: "Settings sections" });
  await page.getByRole("heading", { level: 2, name: "Account" }).waitFor();
  await page.getByText("ada@example.com").waitFor();
  await page.getByRole("button", { name: "Sign out" }).waitFor();
  await sections.getByRole("link", { name: "Usage & limits" }).click();
  await page.getByRole("heading", { level: 2, name: "Usage & limits" }).waitFor();
  await page.locator("meter").first().waitFor();
  await page.getByText("It includes reading your files and answers for your graph.").waitFor();
  await page.getByText("Of this, voice: $0.18 · 9 minutes heard · 3,640 characters read aloud").waitFor();
  await sections.getByRole("link", { name: "Agent access" }).click();
  await page.getByText(/connect over MCP/).waitFor();
  await page.getByRole("button", { name: "Create token" }).waitFor();
  await sections.getByRole("link", { name: "Appearance" }).click();
  await page.getByRole("radio", { name: "Mint" }).check();
  const brand = page.getByRole("radio", { name: "Mint" });
  await expect(brand).toBeChecked();
  await page.getByRole("radio", { name: "Light" }).check();
  await expect.poll(() => background(page)).toBe("rgb(255, 255, 255)");
  await page.reload();
  await expect.poll(() => background(page), "the theme is remembered").toBe("rgb(255, 255, 255)");
  await go(page, "/");
  await go(page, "/graph");
  await ui.graph.waitFor();
  await go(page, "/settings/appearance");
  await page.getByRole("radio", { name: "Dark" }).check();
  await expect.poll(() => background(page)).not.toBe("rgb(255, 255, 255)");
});

test("an agent's token is shown once and can be revoked", async ({ open }) => {
  const asked: any[] = [];
  const { page } = await open({
    at: "/settings/agents",
    routes: {
      "/v2/agents": (_db: any, input: any) => {
        asked.push(input);
        if (input.action === "create")
          return [201, { agent: { id: "ag_1", name: input.name, scope: input.scope, created: "2026-12-26T00:00:00Z" }, token: "fa_secret" }];
        return [200, input.action === "revoke" ? { revoked: true } : { agents: [] }];
      },
    },
  });
  const create = page.getByRole("button", { name: "Create token" });
  await expect(create).toBeDisabled();
  await page.getByLabel("Agent name").fill("Codex");
  await page.getByLabel("Access").selectOption("write");
  await create.click();
  await page.getByText("Copy the token for Codex now. It is not shown again.").waitFor();
  await page.getByText(/claude mcp add --transport http learnbetter .*Bearer fa_secret/).waitFor();
  await page.getByRole("button", { name: "Copy Token" }).click();
  await expect(page.getByRole("button", { name: "Copy Token" })).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("fa_secret");
  await page.getByText(/^Read and write · added/).waitFor();
  await page.getByRole("button", { name: "Revoke Codex" }).click();
  const dialog = page.getByRole("alertdialog", { name: "Revoke Codex?" });
  await dialog.getByRole("button", { name: "Revoke" }).click();
  await expect(page.getByText("fa_secret")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Revoke Codex" })).toHaveCount(0);
  expect(asked.at(-1)).toEqual({ action: "revoke", id: "ag_1" });
});

test("the computers that the desktop app connected are listed, and can be removed", async ({ open }) => {
  const db = { ...seed(), computers: [{ id: "c1", name: "ada-laptop", created: "2026-12-26T00:00:00Z" }, { id: "c2", name: "<b>desk</b>", created: "2026-12-28T00:00:00Z", current: true }] };
  const { page } = await open({ at: "/settings/account", db });
  const list = page.getByRole("region", { name: "Connected computers" });
  await expect(list.getByRole("listitem")).toHaveText([/^ada-laptopconnected /, /^<b>desk<\/b>This computer · connected /]);
  await list.getByRole("button", { name: "Remove ada-laptop" }).click();
  await page.getByRole("alertdialog", { name: "Remove ada-laptop?" }).getByRole("button", { name: "Remove" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(1);
  expect(db.computers.map((c) => c.id)).toEqual(["c2"]);
  await list.getByRole("button", { name: "Remove <b>desk</b>" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  // Without any there is nothing to say about them.
  await expect(page.getByText("Connected computers")).toHaveCount(0);
});

test("signing out leaves for the sign-in page, and a failure is explained", async ({ open }) => {
  let down = true;
  const { page } = await open({ at: "/settings/account", allowErrors: [/503/] });
  await page.route("**/auth/logout", (route) =>
    down
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: { location: new URL(page.url()).origin + "/auth/login" } }),
  );
  await page.route("**/auth/login", (route) => route.fulfill({ contentType: "text/html", body: "The sign-in page" }));
  const signOut = page.getByRole("button", { name: "Sign out" });
  await signOut.click();
  await page.getByText("Could not sign out. Check your connection and reload.").waitFor();
  down = false;
  await signOut.click();
  await page.getByText("The sign-in page").waitFor();
});

test("lookups during chats are on until they are turned off, whatever is checked in notes", async ({ open }) => {
  const { page, db } = await open({ at: "/settings/notes" });
  const lookups = page.getByRole("switch", { name: "Look things up during chats" });
  await expect(lookups).toBeChecked();
  await expect(lookups).toHaveAccessibleDescription(/a question about the subject to a web search, never your name or your notes/);
  await page.getByRole("switch", { name: "Check facts in notes" }).click();
  await expect(page.getByRole("switch", { name: "Look claims up on the web" })).toBeDisabled();
  await expect(lookups).toBeChecked();
  await lookups.click();
  await expect.poll(() => db.checkSettings).toEqual({ facts: false, web: true, lookups: false });
  await page.reload();
  await expect(lookups).not.toBeChecked();
});

test("the arrow keys move between themes", async ({ open }) => {
  const { page } = await open({ at: "/settings/appearance" });
  await page.getByRole("radio", { name: "Dark" }).focus();
  await page.keyboard.down("ArrowRight");
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
  await page.keyboard.up("ArrowRight");
  await expect.poll(() => background(page)).toBe("rgb(255, 255, 255)");
});

/** Settings → Voice with the scripted service. */
async function voicePicker(open: (o?: OpenOptions) => Promise<Opened>, o: OpenOptions = {}) {
  const opened = await open({ at: "/settings/voice", service: elevenService(), ...o });
  const { page } = opened;
  const library = page.getByRole("list", { name: "Voices of the library" });
  await library.getByText("Allison", { exact: true }).waitFor();
  return {
    ...opened,
    library,
    yours: page.getByRole("list", { name: "Your voices" }),
    chosen: page.getByRole("region", { name: "Your voice" }),
    play: (name: string) => library.getByRole("button", { name: "Play a sample of " + name, exact: true }),
    stop: (name: string) => library.getByRole("button", { name: "Stop the sample of " + name, exact: true }),
    use: (name: string) => page.getByRole("button", { name: "Use " + name, exact: true }),
    count: (text: string) => page.getByRole("status").getByText(text, { exact: true }),
  };
}

test("a voice of the library is heard, chosen, and kept by the server", async ({ open }) => {
  const { page, db, chosen, library, play, stop, use } = await voicePicker(open, { init: iPhone });
  await expect(chosen).toContainText("Adam Tyler");
  await play("Mark").click();
  await stop("Mark").waitFor();
  await play("Hope").click();
  await stop("Hope").waitFor();
  await expect(stop("Mark"), "one at a time").toHaveCount(0);
  expect((await sessions(page)).at(-1), "with the ringer off too").toBe("playback");
  await play("Hope").waitFor();
  expect((await sessions(page)).at(-1)).toBe("auto");
  await expect(chosen, "listening chooses nothing").toContainText("Adam Tyler");
  await use("Hope").click();
  await expect(chosen).toContainText("Hope");
  await expect(use("Hope")).toHaveAttribute("aria-pressed", "true");
  expect(db.voices.voice).toBe("v_library2");
  await page.reload();
  await library.waitFor();
  await expect(chosen).toContainText("Hope");
});

test("the arrows move on in the voices, and the next is heard at once", async ({ open }) => {
  const { page, db, play, stop, use } = await voicePicker(open);
  await play("Allison").focus();
  await page.keyboard.press("ArrowDown");
  await expect(play("Mark"), "silent until one is played").toBeFocused();
  expect(db.voiceSamples).toEqual([]);
  await page.keyboard.press("Space");
  await expect(stop("Mark")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(stop("Hope")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(play("Hope")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(use("Hope")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(play("Allison")).toBeFocused();
});

test("voices are searched and filtered by the service, and more come while scrolling", async ({ open }) => {
  const { page, db, library, count } = await voicePicker(open);
  await count("100 voices").waitFor();
  await expect(library.getByRole("listitem")).toHaveCount(40);
  await library.getByRole("listitem").last().scrollIntoViewIfNeeded();
  await expect.poll(() => library.getByRole("listitem").count()).toBeGreaterThan(40);
  await page.getByLabel("Accent", { exact: true }).selectOption("British");
  await count("25 voices").waitFor();
  await page.getByLabel("Female, male or neutral", { exact: true }).selectOption("Male");
  await page.getByLabel("Age", { exact: true }).selectOption("Old");
  await page.getByLabel("Order", { exact: true }).selectOption("Newest");
  await page.getByRole("searchbox", { name: "Search voices" }).fill("calm");
  await expect.poll(() => db.voiceSearches.at(-1)).toEqual({ search: "calm", language: "en", accent: "british", gender: "male", age: "old", use: "", sort: "newest", page: 0 });
  await page.getByRole("searchbox", { name: "Search voices" }).fill("nobody at all");
  await page.getByText("No voices found").waitFor();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await count("100 voices").waitFor();
  await page.getByLabel("Accent", { exact: true }).selectOption("British");
  await page.getByLabel("Language", { exact: true }).selectOption("French");
  await count("4 voices").waitFor();
  await expect(page.getByLabel("Accent", { exact: true }), "another language has others").toHaveValue("");
});

test("a voice that can't be added says why, and one is removed to make room", async ({ open }) => {
  const { page, db, chosen, yours, use } = await voicePicker(open, { allowErrors: [/400/] });
  const full = "The plan at ElevenLabs has no room for another voice. Remove one under “Yours”, then choose this one again.";
  db.fail["/v2/voice/settings"] = { status: 400, error: full };
  await use("Mark").click();
  await page.getByRole("alert").getByText(full).waitFor();
  await expect(chosen).toContainText("Adam Tyler");
  delete db.fail["/v2/voice/settings"];
  await page.getByRole("tab", { name: "Yours" }).click();
  await expect(yours.getByRole("listitem")).toHaveCount(3);
  await expect(yours.getByRole("button", { name: /^Remove/ }), "not the chosen one, nor the one that stands in").toHaveCount(1);
  await yours.getByRole("button", { name: "Remove Alex Wright" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancel" }).click();
  expect(db.voices.voices).toHaveLength(3);
  await yours.getByRole("button", { name: "Remove Alex Wright" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(yours.getByRole("listitem")).toHaveCount(2);
  await page.getByRole("tab", { name: "All voices" }).click();
  await use("Mark").click();
  await expect(chosen).toContainText("Mark");
});

test("when the library can't be reached, the voice stays and one can try again", async ({ open }) => {
  const db = seed();
  db.fail["/v2/voice/library"] = { status: 503, error: "ElevenLabs can’t be reached right now. Try again in a moment." };
  const { page } = await open({ at: "/settings/voice", service: elevenService(), allowErrors: [/503/], db });
  await page.getByText("ElevenLabs can’t be reached right now").waitFor();
  await expect(page.getByRole("region", { name: "Your voice" })).toContainText("Adam Tyler");
  delete db.fail["/v2/voice/library"];
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByText("Allison", { exact: true }).waitFor();
});

test("settings say what the speech service gets", async ({ open }) => {
  const { page } = await open({ at: "/settings/voice", service: elevenService() });
  await page.getByText("and the technical terms of the chat, to hear them right").waitFor();
});

test("without the speech service, settings say whose voice reads", async ({ open }) => {
  const { page, db } = await open({ at: "/settings/voice" });
  await page.getByText("your browser’s own voice reads the replies").waitFor();
  await page.getByRole("main").getByRole("link", { name: "Languages" }).last().click();
  await page.getByText("Your browser’s own voice says them").waitFor();
  await add(page, "Vietnamese");
  await expect(language(page, "Vietnamese").getByRole("radio", { name: "Hanoi" })).toBeChecked();
  await expect(page.getByRole("button", { name: /voice for Vietnamese/ }), "there is none to choose").toHaveCount(0);
  await expect(page.getByText("ElevenLabs")).toHaveCount(0);
  expect(db.log).not.toContain("/v2/voice/settings");
  expect(db.log).not.toContain("/v2/voice/library");
});

// Settings → Languages.
const language = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
async function add(page: Page, name: string) {
  await page.getByRole("button", { name: "Add a language" }).click();
  await page.getByRole("menuitem", { name, exact: true }).click();
}
/** Somebody who learns Vietnamese with a voice for it. */
function learner() {
  const db = seed();
  db.learning = [{ lang: "vi", accent: "Hanoi", voice: "v_hien" }];
  db.voices.voices.push({ id: "v_hien", name: "Hien", about: "Warm and deep broadcaster", sample: true, removable: true });
  return db;
}

test("a language gets an accent and a native voice, which only a click adds", async ({ open }) => {
  const { page, db } = await open({ at: "/settings/languages", service: elevenService(), allowErrors: [/400/] });
  const vietnamese = language(page, "Vietnamese");
  const library = vietnamese.getByRole("list", { name: "Voices of the library" });
  await add(page, "Vietnamese");
  await expect(vietnamese, "one goes on there").toBeFocused();
  await expect(vietnamese.getByRole("radio", { name: "Hanoi" })).toBeChecked();
  await vietnamese.getByText("The voice of your replies says its phrases until you choose a native one.").waitFor();
  // The library opens at the language and its accent.
  await expect(library.getByRole("listitem")).toHaveText([/^Hien.*Northern accent/, /^Nhu.*Northern accent/]);
  await expect(vietnamese.getByLabel("Accent", { exact: true })).toHaveValue("northern");
  expect(db.voiceSearches).toMatchObject([{ language: "vi", accent: "northern", search: "" }]);
  await library.getByRole("button", { name: "Play a sample of Hien" }).click();
  await library.getByRole("button", { name: "Stop the sample of Hien" }).waitFor();
  await library.getByRole("button", { name: "Play a sample of Hien" }).waitFor();
  expect(db.learning, "listening chooses nothing").toEqual([{ lang: "vi", accent: "Hanoi" }]);
  expect(db.voices.voices).toHaveLength(3);

  const full = "The plan at ElevenLabs has no room for another voice. Remove one under “Yours”, then choose this one again.";
  db.fail["/v2/voice/learning"] = { status: 400, error: full };
  await library.getByRole("button", { name: "Use Hien" }).click();
  await library.getByRole("alert").getByText(full).waitFor();
  delete db.fail["/v2/voice/learning"];
  await vietnamese.getByRole("tab", { name: "Yours" }).click();
  await vietnamese.getByRole("button", { name: "Remove Alex Wright" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(vietnamese.getByRole("list", { name: "Your voices" }).getByRole("listitem")).toHaveText([/^Adam Tyler.*Reads your replies/, /^Talia/]);
  await vietnamese.getByRole("tab", { name: "All voices" }).click();
  await library.getByRole("button", { name: "Use Hien" }).click();
  await page.getByRole("status").getByText("Hien says your Vietnamese phrases now.").waitFor();
  const change = vietnamese.getByRole("button", { name: "Change the voice for Vietnamese" });
  await expect(change, "the list closes").toBeFocused();
  await expect(library).toHaveCount(0);
  expect(db.learning).toEqual([{ lang: "vi", accent: "Hanoi", voice: "v_hien" }]);
  expect(db.voices.voice, "the voice of the replies stays").toBe("v_adam");
  await page.reload();
  await vietnamese.getByRole("button", { name: "Play a sample of Hien" }).waitFor();

  // Everything else of the library is still there.
  await change.click();
  await expect(library.getByRole("button", { name: "Use Hien" })).toHaveAttribute("aria-pressed", "true");
  await vietnamese.getByRole("button", { name: "Clear filters" }).click();
  await expect(library.getByRole("listitem")).toHaveText([/^Hien/, /^Nhu/, /^Minh/]);
  await vietnamese.getByLabel("Language", { exact: true }).selectOption("French");
  await expect(library.getByRole("listitem")).toHaveCount(4);
});

test("another accent needs another voice, and undo brings the one before back", async ({ open }) => {
  const { page, db } = await open({ at: "/settings/languages", service: elevenService(), db: learner() });
  const vietnamese = language(page, "Vietnamese");
  const undo = page.getByRole("button", { name: "Undo" });
  await vietnamese.getByRole("radio", { name: "Saigon" }).click();
  await page.getByRole("status").getByText("Hien has another accent. Choose a Saigon voice.").waitFor();
  await expect(vietnamese.getByRole("list", { name: "Voices of the library" }).getByRole("listitem")).toHaveText([/^Minh.*Southern accent/]);
  expect(db.learning).toEqual([{ lang: "vi", accent: "Saigon" }]);
  await undo.click();
  await vietnamese.getByRole("button", { name: "Change the voice for Vietnamese" }).waitFor();
  expect(db.learning).toEqual([{ lang: "vi", accent: "Hanoi", voice: "v_hien" }]);
  await expect(vietnamese.getByRole("radio", { name: "Hanoi" })).toBeChecked();
  // The judge doesn't know every accent.
  await expect(vietnamese).toContainText("you’re judged by its sounds.");
  await vietnamese.getByRole("radio", { name: "Huế" }).click();
  await expect(vietnamese).toContainText("you’re judged by Saigon sounds. Some that are right can score low.");
});

test("a language is removed and brought back, and others are added with the keyboard", async ({ open }) => {
  const { page, db } = await open({ at: "/settings/languages", service: elevenService(), db: learner() });
  await language(page, "Vietnamese").getByRole("button", { name: "Remove Vietnamese" }).click();
  await expect(language(page, "Vietnamese")).toHaveCount(0);
  const adding = page.getByRole("button", { name: "Add a language" });
  await expect(adding).toBeFocused();
  expect(db.learning).toEqual([]);
  await page.getByRole("button", { name: "Undo" }).click();
  await language(page, "Vietnamese").getByText("Hien").waitFor();
  await adding.press("Enter");
  await page.getByRole("menuitem", { name: "Arabic" }).waitFor();
  await expect(page.getByRole("menuitem", { name: "Vietnamese" }), "it's there already").toHaveCount(0);
  await page.keyboard.type("fr");
  await expect(page.getByRole("menuitem", { name: "French" })).toBeFocused();
  await page.keyboard.press("Enter");
  const french = language(page, "French");
  await expect(french).toBeFocused();
  await expect(page.getByRole("radiogroup", { name: /^Accent of/ }), "only Vietnamese has more than one").toHaveCount(1);
  await expect(french.getByRole("radiogroup", { name: /^Accent of/ })).toHaveCount(0);
  await expect(french.getByRole("list", { name: "Voices of the library" }).getByRole("listitem")).toHaveCount(4);
  expect(db.learning.map((l: any) => l.lang)).toEqual(["vi", "fr"]);
});

test("a voice says what it's needed for, and can't be removed until then", async ({ open }) => {
  const { page, db, yours } = await voicePicker(open, { db: learner() });
  await page.getByRole("tab", { name: "Yours" }).click();
  const hien = yours.getByRole("listitem").filter({ hasText: "Hien" });
  await expect(hien).toContainText("Says your Vietnamese phrases");
  await expect(yours.getByRole("button", { name: /^Remove/ })).toHaveCount(1);
  await page.getByRole("main").getByRole("link", { name: "Languages" }).last().click();
  await language(page, "Vietnamese").getByRole("button", { name: "Remove Vietnamese" }).click();
  await expect(language(page, "Vietnamese")).toHaveCount(0);
  await go(page, "/settings/voice");
  await page.getByRole("tab", { name: "Yours" }).click();
  await hien.getByRole("button", { name: "Remove Hien" }).waitFor();
  expect(db.learning).toEqual([]);
});

test("the languages are there when ElevenLabs can't be reached, and when a voice is gone", async ({ open }) => {
  const db = learner();
  db.fail["/v2/voice/settings"] = { status: 503, error: "ElevenLabs can’t be reached right now. Try again in a moment." };
  const { page } = await open({ at: "/settings/languages", service: elevenService(), allowErrors: [/503/], db });
  const vietnamese = language(page, "Vietnamese");
  await page.getByRole("alert").getByText("ElevenLabs can’t be reached right now").waitFor();
  await expect(vietnamese.getByRole("radio", { name: "Hanoi" })).toBeChecked();
  delete db.fail["/v2/voice/settings"];
  db.voices.voices = db.voices.voices.filter((v: any) => v.id !== "v_hien");
  await page.getByRole("button", { name: "Try again" }).click();
  await vietnamese.getByText("Its voice isn’t available any more.").waitFor();
  await vietnamese.getByRole("button", { name: "Choose a voice for Vietnamese" }).waitFor();
});
