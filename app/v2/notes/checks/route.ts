import { isSourceId } from "@/lib/server/graph";
import { message, signedIn } from "@/lib/server/http";
import { isNoteId } from "@/lib/server/notes";
import { services } from "@/lib/server/services";

/** What reading and checking a note found. Empty for a note that hasn't been read. */
export const POST = signedIn(async ({ account, input: { id } }) =>
  isNoteId(id) || isSourceId(id) ? services().checks.detail(account, id) : message(404, "No such note."),
);
