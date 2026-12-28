// What language a chat teaches now, by its last replies.
import type { ChatMessage, Question } from "@/lib/schema/chat";
import { marksIn } from "./marks";

/** So many replies without a phrase, and the chat has gone on to something else. */
const NEWEST = 4;
/** The language that a question is about: of something to say or to write. */
const languageOf = (question?: Question) => (question?.kind === "say" ? [question.phrase.lang] : question?.kind === "write" ? [question.lang] : []);

type Said = Pick<ChatMessage, "role" | "text" | "question">;
/** A message that changes is another object, so what one says is only looked up once. */
const known = new WeakMap<Said, string[]>();
function languagesIn(m: Said) {
  if (m.role !== "assistant") return [];
  if (!known.has(m)) known.set(m, [...languageOf(m.question), ...marksIn(m.text).map((p) => p.lang)]);
  return known.get(m)!;
}
/** The languages of the phrases in a chat's last replies, and of what those ask to say or to write. */
export const taughtIn = (messages: Said[]): string[] => [...new Set(messages.filter((m) => m.role === "assistant").slice(-NEWEST).flatMap(languagesIn))];
/** What a chat taught when each of its messages came, as "vi" or "vi es": an old reply
    stays what it was when the chat goes on to something else. */
export function taughtAt(messages: Said[]): string[] {
  const last: string[][] = [];
  return messages.map((m) => {
    if (m.role === "assistant") last.push(languagesIn(m));
    return [...new Set(last.slice(-NEWEST).flat())].join(" ");
  });
}
