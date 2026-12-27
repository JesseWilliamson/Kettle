import { message, signedIn } from "@/lib/server/http";
import { isNoteId } from "@/lib/server/notes";
import { services } from "@/lib/server/services";

/** The page says that editing a note is over, or asks to read and check it again. `all`: also what was left at its import. */
export const POST = signedIn(async ({ account, input: { id, all } }) => {
  const { notes, reader, checks, startJob, readJob } = services();
  if (!isNoteId(id) || !(await notes.get(account, id))) return message(404, "No such note.");
  if (all === true) {
    // An old file has to be a note first.
    await notes.prepare(account, id);
    await reader.open(account, id);
    await checks.open(account, id);
  }
  return { job: await startJob(account, readJob(id), id, { reuse: true }) };
});
