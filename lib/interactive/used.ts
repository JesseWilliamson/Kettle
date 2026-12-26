// The pages the person has used since their last message, sent with the next
// one so the teacher knows how they left them.
import type { PageState, UsedInteractive } from "@/lib/schema/interactive";

const used = new Map<string, UsedInteractive & { chatId: string }>();
export function noteUse(chatId: string, page: { id: string; version: number }, state: PageState, error?: string) {
  const key = page.id + "@" + page.version;
  used.delete(key);
  used.set(key, { chatId, id: page.id, version: page.version, state, ...(error ? { error } : {}) });
}
/** What to send with a turn; taking it starts over. The newest five count. */
export function takeUsed(chatId: string): UsedInteractive[] {
  const mine = [...used].filter(([, u]) => u.chatId === chatId);
  mine.forEach(([key]) => used.delete(key));
  return mine.slice(-5).map(([, { chatId: _chat, ...u }]) => u);
}
/** The turn didn't arrive: what it carried goes with the next one, unless the
    page has been used again since. */
export function returnUsed(chatId: string, pages: UsedInteractive[] = []) {
  for (const page of pages) if (!used.has(page.id + "@" + page.version)) noteUse(chatId, page, page.state, page.error);
}
