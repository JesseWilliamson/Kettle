import { chatId } from "@/lib/server/chat-routes";
import { message, signedIn } from "@/lib/server/http";
import { securityHeaders } from "@/lib/server/site";
import { services } from "@/lib/server/services";

/** A picture of a drawing by its position, or "scene" for the editable drawing. */
export const POST = signedIn(async ({ account, input }) => {
  const { part } = input;
  const found = await services().drawings.read(account, chatId(input), input.drawing, part);
  if (!found) return message(404, "No such drawing.");
  const type = part === "scene" ? "application/gzip" : "image/png";
  return new Response(new Uint8Array(found), {
    headers: { ...securityHeaders, "content-type": type, "x-content-type-options": "nosniff" },
  });
});
