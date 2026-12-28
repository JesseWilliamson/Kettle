import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** A page of ElevenLabs' library, as `LibraryQuery` asks for it. */
export const POST = signedIn(({ input }) => services().voices.library(input));
