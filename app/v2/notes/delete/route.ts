import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => ((await services().deleteNote(account, input.id)) ? { ok: true } : message(404, "No such note.")));
