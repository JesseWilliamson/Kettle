import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Today's review chat, or a new one about one proposition. */
export const POST = signedIn(async ({ account, input }) => ({ chat: await services().review.start(account, input) }));
