import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { securityHeaders } from "@/lib/server/site";

/** A few seconds of a voice, to choose it by. It passes through here, so the
    page needs no other host. */
export const POST = signedIn(async ({ input }) => {
  const sound = await services().voices.sample(input);
  if (!sound) return message(404, "There’s no sample of that voice.");
  return new Response(sound, { headers: { ...securityHeaders, "content-type": "audio/mpeg" } });
});
