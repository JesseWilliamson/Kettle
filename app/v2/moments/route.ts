import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** How many pictures of the whiteboard and the calculator go with what is said, after changing it when `level` is given. */
export const POST = signedIn(({ account, input }) => services().moments.settings(account, input.level));
