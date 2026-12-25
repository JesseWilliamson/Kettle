import type { Chat, ChatMessage } from "@/lib/schema/chat";
import { chatId, noChat } from "@/lib/server/chat-routes";
import type { StoredMessage } from "@/lib/server/chats";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { publicMessage } from "../../../../cloud/teacher.mjs";

// Stored messages carry server-only fields: a question's answer key, and the
// context a message was sent to Claude with.
function shown(message: StoredMessage): ChatMessage {
  const { context: _context, ...rest } = publicMessage(message) as StoredMessage;
  return rest;
}
export const POST = signedIn(async ({ account, input }) => {
  const chat = await services().chats.get(account, chatId(input));
  return chat ? ({ ...chat, messages: chat.messages.map(shown) } satisfies Chat) : noChat();
});
