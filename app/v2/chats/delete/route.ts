import { chatId, noChat } from "@/lib/server/chat-routes";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  const { chats, drawings, extraction, interactives } = services();
  const id = chatId(input);
  const chat = await chats.get(account, id);
  // Propositions keep their provenance in the deleted chat.
  if (!(await chats.remove(account, id))) return noChat();
  await drawings.removeChat(account, id).catch((e: Error) => console.error("forget drawings", e?.message));
  await extraction.forget(account, { chatId: id }).catch((e: Error) => console.error("forget chat", e?.message));
  await interactives.forget(account, chat).catch((e: Error) => console.error("forget interactives", e?.message));
  return { ok: true };
});
