import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** How far today's review is, and the days with answers. */
export const POST = signedIn(({ account, input }) => services().review.today(account, input));
