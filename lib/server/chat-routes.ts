// Shared by the routes about one chat: the id in the request must be one.
import { ChatId } from "@/lib/schema/chat";
import { Invalid } from "./errors";
import { message, type Input } from "./http";

export function chatId(input: Input, field = "id") {
  const id = ChatId.safeParse(input[field]);
  if (!id.success) throw new Invalid(field + " must be a chat id.");
  return id.data;
}
export const noChat = () => message(404, "No such chat.");
