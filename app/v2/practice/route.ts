import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** What the practice page shows before a session. */
export const POST = signedIn(({ account, input }) => services().practice.home(account, input));
