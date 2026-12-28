// What language a chat teaches now, by its last replies.
import type { ChatMessage, Question } from "@/lib/schema/chat";
import { marksIn } from "./marks";

/** So many replies without a phrase, and the chat has gone on to something else. */
const NEWEST = 4;
/** The language that a question is about: of something to say or to write. */
const languageOf = (question?: Question) => (question?.kind === "say" ? [question.phrase.lang] : question?.kind === "write" ? [question.lang] : []);

/** The languages of the phrases in a chat's last replies, and of what those ask to say or to write. */
export const taughtIn = (messages: Pick<ChatMessage, "role" | "text" | "question">[]): string[] => [
  ...new Set(messages.filter((m) => m.role === "assistant").slice(-NEWEST).flatMap((m) => [...languageOf(m.question), ...marksIn(m.text).map((p) => p.lang)])),
];
