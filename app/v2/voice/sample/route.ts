import { voiceSample } from "@/lib/server/elevenlabs";
import { message, signedIn } from "@/lib/server/http";
import { securityHeaders, voiceHost } from "@/lib/server/site";

/** A few seconds of a voice, to choose it by. It passes through here, so the
    page needs no other host. */
export const POST = signedIn(async ({ input }) => {
  const sound = voiceHost() && (await voiceSample(String(input.voice)));
  if (!sound) return message(404, "There’s no sample of that voice.");
  return new Response(sound, { headers: { ...securityHeaders, "content-type": "audio/mpeg" } });
});
