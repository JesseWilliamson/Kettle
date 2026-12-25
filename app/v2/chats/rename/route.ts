import { chatId, noChat } from "@/lib/server/chat-routes";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) =>
  (await services().chats.rename(account, chatId(input), input.title)) ? { ok: true } : noChat(),
);
