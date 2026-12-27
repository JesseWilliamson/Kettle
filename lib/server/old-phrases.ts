// Chats from before language learning moved to an app of its own (idiolect/) can
// hold phrases to say: marks in a reply, [xin chào](say:vi "hello"), and questions
// of the kind "say" with a judged reading as their answer. Here they are read as
// ordinary text. What is stored stays as it was.
import type { StoredMessage } from "./chats";

const MARK = /\[((?:\\.|[^[\]\\\n])+)\]\(\s*say:[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)*(?:\s+(?:"(?:\\.|[^\n\\])*?"|'(?:\\.|[^\n\\])*?'|“[^\n]*?”))?\s*\)/g;
const unmarked = (text: string) => (text.includes("say:") ? text.replace(MARK, "$1") : text);

function plain(message: StoredMessage): StoredMessage {
  const text = typeof message.text === "string" ? unmarked(message.text) : message.text;
  const question = message.question as { kind: string; question: string; phrase?: { text: string; meaning?: string } } | undefined;
  if (question?.kind === "say") {
    const { question: _question, hidden: _hidden, tests: _tests, ...rest } = message;
    const phrase = question.phrase && `**${question.phrase.text}**${question.phrase.meaning ? ` (${question.phrase.meaning})` : ""}`;
    return { ...rest, text: [text, unmarked(question.question), phrase].filter(Boolean).join("\n\n") };
  }
  return text === message.text ? message : { ...message, text };
}
export function withoutPhrases(messages: StoredMessage[]): StoredMessage[] {
  return messages.map((message, i) => {
    const asked = messages[i - 1]?.question as { id: string; kind: string } | undefined;
    if (message.role !== "user" || asked?.kind !== "say") return plain(message);
    // The text already says how it went: "Said “xin chào” · 1 of 2 words clear".
    const { answer: _answer, ...rest } = message;
    return plain(rest);
  });
}
/** The messages to store: those nobody changed as they were, phrases included. */
export function withPhrasesKept(next: StoredMessage[], stored: StoredMessage[]): StoredMessage[] {
  const read = new Map(withoutPhrases(stored).map((message, i) => [message.id, { message: JSON.stringify(message), before: stored[i] }]));
  return next.map((message) => {
    const known = read.get(message.id);
    return known?.message === JSON.stringify(message) ? known.before : message;
  });
}
