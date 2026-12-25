// Hash routes, because the account site serves the app only at "/".
//   #/                       new chat
//   #/c/<chatId>[/<msgId>]   a chat, optionally scrolled to a message
//   #/graph[/<nodeId>]       the graph, optionally with a proposition open
//   #/sources[/<sourceId>]   sources, optionally with one highlighted
//   #/settings[/<section>]   settings
import { useSyncExternalStore } from "react";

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
export function parse(hash: string): Route {
  const [view, a, b] = hash.replace(/^#\/?/, "").split("/");
  if (view === "c" && a) return { view: "chat", chatId: part(a), messageId: part(b) };
  if (view === "graph") return { view: "graph", nodeId: part(a) };
  if (view === "sources") return { view: "sources", sourceId: part(a) };
  if (view === "settings")
    return { view: "settings", section: (sections as readonly string[]).includes(a) ? (a as Section) : "account" };
  return { view: "chat" };
}
const enc = encodeURIComponent;
export function href(route: Route): string {
  switch (route.view) {
    case "chat":
      return route.chatId ? "#/c/" + enc(route.chatId) + (route.messageId ? "/" + enc(route.messageId) : "") : "#/";
    case "graph":
      return "#/graph" + (route.nodeId ? "/" + enc(route.nodeId) : "");
    case "sources":
      return "#/sources" + (route.sourceId ? "/" + enc(route.sourceId) : "");
    case "settings":
      return "#/settings/" + route.section;
  }
}

let current = parse(location.hash);
const listeners = new Set<() => void>();
function update() {
  const next = parse(location.hash);
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  listeners.forEach((l) => l());
}
window.addEventListener("hashchange", update);
window.addEventListener("popstate", update);

export function navigate(route: Route, { replace = false } = {}) {
  const target = href(route);
  if (target === (location.hash || "#/")) return;
  if (replace) history.replaceState(history.state, "", target);
  else history.pushState(history.state, "", target);
  update();
}
export const getRoute = () => current;
export const useRoute = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
