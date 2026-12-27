import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** What was just written by hand on the whiteboard, in a line (lib/server/handwriting.ts). */
export const POST = signedIn(({ account, input }) => services().handwriting.read(account, input), { limit: 700_000 });
