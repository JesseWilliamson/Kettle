// Where things are on the page, by role and name. The few without a role of
// their own are "hooks": the app keeps these ids, attributes or classes for the
// tests, and this file is the only place that knows them.
import type { Locator, Page } from "@playwright/test";

export const graphLink = /^Graph( [\d,]+ propositions?)?$/;

export function controls(page: Page) {
  const nav = page.getByRole("navigation", { name: "Fillament" });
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
    legend: page.getByRole("list", { name: "Sources", exact: true }),
    /** The panel of one proposition. */
    details: (name?: string) => page.getByRole("complementary", name ? { name } : {}),
    /** A row in the Library, by its whole name. */
    row: (name: string) =>
      page
        .getByRole("table", { name: "Library" })
        .getByRole("row")
        .filter({ has: page.getByRole("link", { name, exact: true }) }),
    /** Switches the sidebar between its modes. */
    mode: (name: "Home" | "Chats") => nav.getByRole("tab", { name }).click(),
    /** A part of the sidebar's Home. */
    section: (name: "Recents" | "Chats" | "Notes") => nav.getByRole("region", { name }),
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

/** Recording controls inside the composer or a question card. */
export const voice = (page: Page, area: Locator = controls(page).composer) => ({
  box: area.locator("textarea"),
  mic: area.getByRole("button", { name: "Think aloud" }),
  words: area.getByRole("group", { name: "Your words so far" }),
  cancel: area.getByRole("button", { name: "Cancel recording" }),
  done: area.getByRole("button", { name: "Done recording" }),
  quiet: area.getByText("Still listening"),
  /** Hook: `data-source` is "level" on a real microphone level, "words" without one. */
  wave: area.locator("canvas"),
  /** Hook: the row of recording controls. */
  row: area.locator(".voice-row"),
  /** Hook: words that may still change. */
  unsettled: area.locator(".voice-interim"),
});
