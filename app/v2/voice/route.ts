import { isVoiceUse, voicePass } from "@/lib/server/elevenlabs";
import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { voiceHost } from "@/lib/server/site";

/** A pass for one stretch of speech, or for reading one reply (cloud/VOICE.md). */
export const POST = signedIn(async ({ account, input }) => {
  if (!voiceHost()) return message(404, "Voice isn’t set up here.");
  if (!isVoiceUse(input.use)) return message(400, "That isn’t a use of voice.");
  const { usage, voices } = services();
  await usage.countVoice(account);
  // The server says which voice reads, so the page can't use just any.
  const [pass, chosen] = await Promise.all([voicePass(input.use), input.use === "speak" ? voices.reading(account) : {}]);
  return { ...pass, ...chosen };
});
