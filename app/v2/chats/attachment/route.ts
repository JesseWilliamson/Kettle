import { chatId } from "@/lib/server/chat-routes";
import { message, signedIn } from "@/lib/server/http";
import { securityHeaders } from "@/lib/server/site";
import { services } from "@/lib/server/services";

/** What is in a file sent in a chat: "picture", "text", or a page of a PDF by its number. */
export const POST = signedIn(async ({ account, input }) => {
  const { part } = input;
  const found = part === "meta" || part === "start" ? null : await services().attachments.read(account, chatId(input), input.file, part);
  if (!found) return message(404, "No such file.");
  return new Response(new Uint8Array(found), {
    headers: { ...securityHeaders, "content-type": part === "text" ? "text/plain; charset=utf-8" : "image/jpeg", "x-content-type-options": "nosniff" },
  });
});
