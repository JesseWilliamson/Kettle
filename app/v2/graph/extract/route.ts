import { chatId, noChat } from "@/lib/server/chat-routes";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  const { chats, extraction, startJob } = services();
  const id = chatId(input, "chatId");
  if (!(await chats.get(account, id))) return noChat();
  const waiting = await extraction.uncovered(account, id);
  return { job: waiting ? await startJob(account, "chat", id, { reuse: true }) : null };
});
