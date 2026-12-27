import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** The title and text a note had at `rev`, one of its `versions`. */
export const POST = signedIn(async ({ account, input: { id, rev } }) => (await services().notes.version(account, id, rev)) ?? message(404, "This version isn’t kept any more."));
