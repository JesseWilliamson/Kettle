import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Takes a voice out of the account at ElevenLabs, and answers as `/v2/voice/settings`. */
export const POST = signedIn(({ account, input }) => services().voices.remove(account, input.voice));
