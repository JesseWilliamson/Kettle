// Where things are on the page, by role and name. The few without a role of
// their own are "hooks": the app keeps these ids, attributes or classes for the
// tests, and this file is the only place that knows them.
import type { Locator, Page } from "@playwright/test";

export const graphLink = /^Graph( [\d,]+ propositions?)?$/;

export function controls(page: Page) {
  const nav = page.getByRole("navigation", { name: "Learnbetter" });
  return {
    nav,
    message: page.getByRole("textbox", { name: "Message", exact: true }),
    send: page.getByRole("button", { name: "Send message" }),
    stop: page.getByRole("button", { name: "Stop reply" }),
    /** The message box with its buttons, also while recording. */
    composer: page.locator("form").filter({ has: page.getByLabel("Message", { exact: true }) }),
    replies: page.getByRole("article", { name: "Reply" }),
    /** What the user sent. */
    sent: page.getByRole("article", { name: "You" }),
    /** A stored message, by id (hook: `m-<id>`, `data-highlight` while flashing). */
    stored: (id: string, highlighted = false) => page.locator("#m-" + id + (highlighted ? "[data-highlight]" : "")),
    submit: page.getByRole("button", { name: /^Submit/ }),
    option: (text: string) => page.getByRole("radiogroup").locator("label").filter({ hasText: text }),
    /** Hook: `data-nodes` and `data-chains` count what the graph shows. */
    graph: page.getByRole("img", { name: /^Knowledge graph with/ }),
    /** What the dots' colours or their lightness say. */
    graphKey: page.getByRole("img", { name: /^How well you know it/ }),
    /** The graph's search: a button until it is asked for. */
    unfoldSearch: page.getByRole("button", { name: "Search propositions" }),
    graphSearch: page.getByRole("combobox", { name: "Search propositions" }),
    /** The panel of one proposition. */
    details: (name?: string) => page.getByRole("tooltip", name ? { name } : {}),
    /** A row in the Library, by its whole name. */
    row: (name: string | RegExp) =>
      page
        .getByRole("table", { name: "Library" })
        .getByRole("row")
        .filter({ has: page.getByRole("link", { name, exact: true }) }),
    /** A list in the sidebar. */
    section: (name: "Recents" | "Chats" | "Notes") => nav.getByRole("region", { name }),
    /** The agents at work, at the bottom of the sidebar. */
    working: page.getByRole("region", { name: "Activity" }),
    noteTitle: page.getByRole("textbox", { name: "Title" }),
    noteText: page.getByRole("textbox", { name: "Note text" }),
    /** The ring at the bottom of the sidebar. */
    usage: page.getByRole("button", { name: /^Usage: / }),
    accountMenu: page.getByRole("button", { name: /, account menu/ }),
    openMenu: page.getByRole("button", { name: "Open menu" }),
    menu: page.getByRole("dialog", { name: "Menu" }),
    button: (name: string) => page.getByRole("button", { name, exact: true }).first(),
    /** The place a conversation scrolls. */
    scroller: page.getByRole("log", { name: "Conversation" }).locator(".."),
  };
}
export type Controls = ReturnType<typeof controls>;

/** Replies that are read aloud. `under`: one of them. */
export const reading = (page: Page) => ({
  read: (under: Locator) => under.getByRole("button", { name: "Read aloud" }),
  /** The same button, while it is read. */
  stop: (under: Locator) => under.getByRole("button", { name: "Stop reading" }),
  /** What stops it where that button is out of reach. */
  pill: page.getByRole("button", { name: "Stop reading" }).and(page.locator(":not(article *)")),
  /** Hook: `data-reading` on the button is "preparing" until the voice can be heard, then "speaking". */
  sounds: page.locator("article [data-reading=speaking]"),
});

/** Dictation and conversations. */
export const voice = (page: Page) => {
  const recording = page.getByRole("group", { name: "Dictation", exact: true });
  return {
    /** The microphone of the message box; a question card has its own. */
    mic: controls(page).composer.getByRole("button", { name: "Dictate" }),
    cancel: recording.getByRole("button", { name: "Cancel dictation" }),
    finish: recording.getByRole("button", { name: "Finish dictation" }),
    /** Hook: `data-source` is "level" on a real microphone level, "words" without one. */
    wave: recording.locator("canvas"),
    talk: page.getByRole("button", { name: "Start a voice conversation" }),
    /** The pill. */
    stop: page.getByRole("button", { name: "Stop the conversation" }),
    /** Hook: `data-state` on the pill's dots. */
    dots: page.locator(".voice-dots"),
    mute: page.getByRole("button", { name: "Turn the microphone off" }),
    unmute: page.getByRole("button", { name: "Turn the microphone on" }),
    /** The message box while it says `status`. */
    says: (status: string | RegExp) => page.getByPlaceholder(status),
    /** Words of older messages, from a microphone that was left on. */
    aloud: page.getByRole("button", { name: /^Said aloud/ }),
  };
};
