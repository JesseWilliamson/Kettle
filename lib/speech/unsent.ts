// What somebody has written in a card and not sent yet, by question: it is there
// again after another chat, and after the page was loaded anew. A lesson has many
// short cards, so only the latest few are kept.
import { preferences } from "@/lib/account";

const KEY = "write:unsent";
const MOST = 12;
/** One text for each field of the card. */
type Unsent = [question: string, texts: string[]][];

let unsent: Unsent | undefined;
function all(): Unsent {
  if (unsent) return unsent;
  try {
    const kept: unknown = JSON.parse(preferences.getItem(KEY) ?? "[]");
    unsent = Array.isArray(kept) ? (kept as Unsent).filter(([id, texts]) => typeof id === "string" && Array.isArray(texts)) : [];
  } catch {
    unsent = [];
  }
  return unsent;
}

export const unsentOf = (question: string): string[] | undefined => all().find(([id]) => id === question)?.[1];
export function keepUnsent(question: string, texts: string[]) {
  const others = all().filter(([id]) => id !== question);
  if (!texts.some(Boolean) && others.length === all().length) return;
  unsent = texts.some(Boolean) ? [...others, [question, texts] satisfies Unsent[number]].slice(-MOST) : others;
  try {
    if (unsent.length) preferences.setItem(KEY, JSON.stringify(unsent));
    else preferences.removeItem(KEY);
  } catch {} // without storage it is kept as long as the page is open
}
export const forgetUnsent = (question: string) => keepUnsent(question, []);
