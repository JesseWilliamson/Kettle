import { Invalid } from "@/lib/server/errors";
import { isSourceId } from "@/lib/server/graph";
import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** The text of an imported note, as it is now. */
export const POST = signedIn(async ({ account, input }) => {
  if (!isSourceId(input.id)) throw new Invalid("id must be a source id (src_ and 16 hex digits).");
  const note = await services().notes.get(account, input.id);
  return note ? { text: note.text } : message(404, "No such source.");
});
