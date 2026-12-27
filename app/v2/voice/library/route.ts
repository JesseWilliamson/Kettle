import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** ElevenLabs' voices for a language, in the accent asked for. */
export const POST = signedIn(({ input }) => services().voices.library(input));
