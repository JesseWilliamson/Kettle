import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** The voices in the account at ElevenLabs and the one that reads, after changing it
    when `voice` is given. One of the library is added to the account there first. */
export const POST = signedIn(({ account, input }) => services().voices.settings(account, input.voice));
