import { chatId, noChat } from "@/lib/server/chat-routes";
import { signedIn } from "@/lib/server/http";
import { publicChat } from "@/lib/server/public";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  const chat = await services().chats.get(account, chatId(input));
  return chat ? publicChat(chat) : noChat();
});
