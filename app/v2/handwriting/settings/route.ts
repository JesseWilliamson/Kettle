import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Whether handwriting is read in conversations, after changing it when `on` is given. */
export const POST = signedIn(({ account, input }) => services().handwriting.settings(account, input.on));
