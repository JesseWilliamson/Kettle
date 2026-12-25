import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(
  async ({ account, input }) => (await services().notes.get(account, input.id)) ?? message(404, "No such note."),
);
