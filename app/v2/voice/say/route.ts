import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { securityHeaders, voiceHost } from "@/lib/server/site";

/** A phrase in the voice of its language (MP3). */
export const POST = signedIn(async ({ account, input }) => {
  if (!voiceHost()) return message(404, "Voice isn’t set up here.");
  const sound = await services().spoken(account, { lang: input.lang, text: input.text });
  return new Response(new Uint8Array(sound), { headers: { ...securityHeaders, "content-type": "audio/mpeg" } });
});
