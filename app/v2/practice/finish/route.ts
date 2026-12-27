import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Stops a session early. What was answered counts already. */
export const POST = signedIn(({ account, input }) => services().practice.finish(account, input.id));
