import { chatId, noChat } from "@/lib/server/chat-routes";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  const { chats, drawings, extraction } = services();
  const id = chatId(input);
  // Propositions keep their provenance in the deleted chat.
  if (!(await chats.remove(account, id))) return noChat();
  await drawings.removeChat(account, id).catch((e: Error) => console.error("forget drawings", e?.message));
  await extraction.forget(account, { chatId: id }).catch((e: Error) => console.error("forget chat", e?.message));
  return { ok: true };
});
