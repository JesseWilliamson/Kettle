import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(({ account, input }) => services().interactives.state(account, input), { limit: 8192 });
