// Links to what is in Learnbetter: a note, a date, a proposition, a chat. What
// they are called now is looked up; the text keeps what was written.
import { noteAt } from "@/lib/schema/notes";
import { useNotes } from "@/lib/notes";
import { href, navigate, type Target } from "@/lib/route";
import { getApp, lookup, requestNodes, useApp } from "@/lib/store";

export type Found = { kind: "note" | "date" | "graph" | "chat"; label: string; to: Target | null; icon?: string; missing?: boolean };
const day = new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "long", year: "numeric" });
const DATE = /^(\d{4})-(\d\d)-(\d\d)$/;
/** "Today", "Tomorrow", "Yesterday" or the day itself. */
export function sayDate(iso: string): string | null {
  const m = DATE.exec(iso);
  if (!m) return null;
  const then = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (then.getMonth() !== Number(m[2]) - 1) return null;
  const now = new Date();
  const away = Math.round((then.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000);
  return away === 0 ? "Today" : away === 1 ? "Tomorrow" : away === -1 ? "Yesterday" : day.format(then);
}
export function findRef(target: string, words = ""): Found {
  const date = sayDate(target);
  if (date) return { kind: "date", label: date, to: null };
  if (/^n_\w{4,40}$/.test(target)) {
    const node = lookup(target);
    if (node === undefined) requestNodes([target]);
    return { kind: "graph", label: words || node?.name || "Proposition", to: { view: "graph", nodeId: target }, missing: node === null };
  }
  if (/^c_[0-9A-Za-z]{12}$/.test(target)) {
    const chat = getApp().chats?.find((c) => c.id === target);
    return { kind: "chat", label: words || chat?.title || "Chat", to: { view: "chat", chatId: target }, missing: !!getApp().chats && !chat };
  }
  const list = useNotes.getState().list;
  const note = noteAt(list ?? [], target);
  const part = target.split("#")[1];
  return { kind: "note", label: words || (note?.name ?? target.split("#")[0]) + (part && !words ? " › " + part : ""), to: note ? { view: "note", noteId: note.id } : null, icon: note?.icon, missing: !!list && !note };
}
const SIGNS = {
  note: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>',
  chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
};
export function showRef(dom: HTMLAnchorElement, target: string, words: string) {
  const found = findRef(target, words);
  dom.dataset.kind = found.kind;
  dom.dataset.target = target;
  dom.toggleAttribute("data-missing", !!found.missing);
  if (found.to) dom.href = href(found.to);
  else dom.removeAttribute("href");
  dom.replaceChildren();
  if (found.kind === "note" || found.kind === "chat") {
    const sign = document.createElement("span");
    sign.className = "ne-sign";
    sign.setAttribute("aria-hidden", "true");
    if (found.icon) sign.textContent = found.icon;
    else sign.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${SIGNS[found.kind]}</svg>`;
    dom.append(sign);
  }
  const text = document.createElement("span");
  text.className = "ne-name";
  text.textContent = found.kind === "date" ? "@" + found.label : found.label;
  dom.append(text);
}
let followed = -Infinity;
export function follow(target: string) {
  const { to } = findRef(target);
  if (!to) return false;
  followed = performance.now();
  navigate(to);
  return true;
}
// ProseMirror follows a link when the button is let go. The click comes after
// that, when the editor may be gone, and would have the browser load the page
// anew: that breaks off the note being saved.
window.addEventListener(
  "click",
  (e) => {
    if (performance.now() - followed < 1000 && !e.ctrlKey && !e.metaKey && (e.target as Element).closest?.("a[data-target]")) e.preventDefault();
  },
  true,
);
/** The links on the page; they are looked up again when names change. */
export const refs = new Set<() => void>();
const again = () => refs.forEach((show) => show());
useNotes.subscribe((s, was) => s.list !== was.list && again());
useApp.subscribe((s, was) => (s.chats !== was.chats || s.index !== was.index || s.cacheVersion !== was.cacheVersion) && again());
