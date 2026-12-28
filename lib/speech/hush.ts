// "Can't listen now" on a card: for a while nothing says itself in that chat. It ends
// by itself, and at once when they show that they can listen: they press something to
// hear it, answer by ear or aloud, or start a conversation.
import { preferences } from "@/lib/account";
import type { ChatMessage, Question } from "@/lib/schema/chat";

const HOUR = 3_600_000;
const KEY = "speech:listened";

/** They want to hear something, or to talk. */
export function listens() {
  try {
    preferences.setItem(KEY, String(Date.now()));
  } catch {} // then it ends after its hour
}
const listened = () => Number(preferences.getItem(KEY)) || 0;

type Said = Pick<ChatMessage, "at" | "question" | "answer" | "spoken">;
const byEar = (question?: Question) => question?.kind === "write" && (question.task === "listen" || question.task === "dictation");
export function hushed(messages: Said[], now = Date.now(), last = listened()): boolean {
  const told = messages.findLastIndex((m) => m.answer?.pass === "later");
  if (told < 0) return false;
  const at = Date.parse(messages[told].at);
  if (now - at > HOUR || last > at) return false;
  return !messages.some((m, i) => i > told && (!!m.spoken || !!m.answer?.reading || (!!m.answer?.text && byEar(messages[i - 1].question))));
}
