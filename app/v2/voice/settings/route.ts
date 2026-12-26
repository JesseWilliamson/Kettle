import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** The voices there are and the one that reads, after changing it when `voice` is given. */
export const POST = signedIn(({ account, input }) => services().voices.settings(account, input.voice));
