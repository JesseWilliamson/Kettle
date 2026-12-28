// The app's addresses. One page serves all of them (app/(app)/[[...view]]) and
// the browser switches between views without asking the server, so moving
// around is instant and a reply keeps streaming.
//   /                       new chat
//   /c/<chatId>[/<msgId>]   a chat, optionally scrolled to a message
//   /graph[/<nodeId>]       the graph, optionally with a proposition open
//   /library[/<tab>]        chats and notes
//   /note[/<id>]            a new note; a written one (note_…) or an imported file (src_…)
//   /settings[/<section>]   settings
/** "models" and "computer" are only in the desktop app. */
export const sections = ["account", "models", "computer", "usage", "notes", "voice", "languages", "agents", "appearance"] as const;
export type Section = (typeof sections)[number];
/** Where Settings opens. In the desktop app the models matter most, and nobody needs an account. */
export const firstSection: Section = process.env.DESKTOP_SITE === "1" ? "models" : "account";
export const tabs = ["notes", "chats"] as const;
/** What the Library shows; everything without one. */
export type Tab = (typeof tabs)[number];
export type Route =
  | { view: "chat"; chatId?: string; messageId?: string }
  | { view: "graph"; nodeId?: string }
  | { view: "library"; tab?: Tab }
  | { view: "note"; noteId?: string }
  | { view: "settings"; section: Section };
/** Where a link can lead: a view, or an imported file by its source's id. */
export type Target = Route | { view: "sources"; sourceId?: string };

const part = (s?: string) => {
  try {
    return s ? decodeURIComponent(s) : undefined;
  } catch {
    return undefined;
  }
};
/** The view at a path, or null when there is none. */
export function parse(path: string): Route | null {
  const [view, a, b, ...rest] = path.split("/").slice(1);
  if (rest.length || (b && view !== "c")) return null;
  switch (view) {
    case "":
      return { view: "chat" };
    case "c":
      return a ? { view: "chat", chatId: part(a), messageId: part(b) } : { view: "chat" };
    case "graph":
      return { view: "graph", nodeId: part(a) };
    // A page there used to be; the server redirects.
    case "practice":
      return { view: "chat" };
    case "library":
      return a && !tabs.some((t) => t === a) ? null : { view: "library", tab: tabs.find((t) => t === a) };
    case "note":
      return { view: "note", noteId: part(a) };
    // Its address before the Library; the server redirects.
    case "sources":
      return a ? { view: "note", noteId: part(a) } : { view: "library" };
    case "settings":
      return { view: "settings", section: sections.find((s) => s === a) ?? firstSection };
    default:
      return null;
  }
}
const enc = encodeURIComponent;
export function href(route: Target): string {
  switch (route.view) {
    case "chat":
      return route.chatId ? "/c/" + enc(route.chatId) + (route.messageId ? "/" + enc(route.messageId) : "") : "/";
    case "graph":
      return "/graph" + (route.nodeId ? "/" + enc(route.nodeId) : "");
    case "library":
      return "/library" + (route.tab ? "/" + route.tab : "");
    case "note":
      return "/note" + (route.noteId ? "/" + enc(route.noteId) : "");
    case "sources":
      return route.sourceId ? "/note/" + enc(route.sourceId) : "/library";
    case "settings":
      return "/settings/" + route.section;
  }
}
