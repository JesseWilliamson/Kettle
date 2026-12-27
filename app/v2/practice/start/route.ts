import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Starts a session, about everything, one topic or one piece. Its questions come on the chat's stream. */
export const POST = signedIn(({ account, input }) => services().practice.start(account, input));
