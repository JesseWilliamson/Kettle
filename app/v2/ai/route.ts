import type { ChatGrant } from "@/lib/schema/chat";
import { chatToken } from "@/lib/server/chat-token";
import { message, signedIn } from "@/lib/server/http";

export const POST = signedIn(async ({ account, name, email }) => {
  const url = process.env.CHAT_URL;
  if (!url) return message(503, "Chat is not configured.");
  return { url, ...(await chatToken(account, undefined, { name, email })) } satisfies ChatGrant;
});
