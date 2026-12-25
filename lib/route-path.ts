// The app's addresses. One page serves all of them (app/(app)/[[...view]]) and
// the browser switches between views without asking the server, so moving
// around is instant and a reply keeps streaming.
//   /                       new chat
//   /c/<chatId>[/<msgId>]   a chat, optionally scrolled to a message
//   /graph[/<nodeId>]       the graph, optionally with a proposition open
//   /sources[/<sourceId>]   sources, optionally with one highlighted
//   /settings[/<section>]   settings
export const sections = ["account", "usage", "agents", "appearance"] as const;
export type Section = (typeof sections)[number];
export type Route =
  | { view: "chat"; chatId?: string; messageId?: string }
  | { view: "graph"; nodeId?: string }
  | { view: "sources"; sourceId?: string }
  | { view: "settings"; section: Section };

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
    case "sources":
      return { view: "sources", sourceId: part(a) };
    case "settings":
      return { view: "settings", section: sections.find((s) => s === a) ?? "account" };
    default:
      return null;
  }
}
const enc = encodeURIComponent;
export function href(route: Route): string {
  switch (route.view) {
    case "chat":
      return route.chatId ? "/c/" + enc(route.chatId) + (route.messageId ? "/" + enc(route.messageId) : "") : "/";
    case "graph":
      return "/graph" + (route.nodeId ? "/" + enc(route.nodeId) : "");
    case "sources":
      return "/sources" + (route.sourceId ? "/" + enc(route.sourceId) : "");
    case "settings":
      return "/settings/" + route.section;
  }
}
