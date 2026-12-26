import { isSourceId } from "@/lib/server/graph";
import { message, signedIn } from "@/lib/server/http";
import { isNoteId } from "@/lib/server/notes";
import { services } from "@/lib/server/services";

/** The page says that editing a note is over, or asks to read or check it again. */
export const POST = signedIn(async ({ account, input: { id } }) => {
  const { notes, graph, startJob } = services();
  if (isNoteId(id) && (await notes.get(account, id))) return { job: await startJob(account, "note", id, { reuse: true }) };
  // Reading an imported note again goes through the import; this checks its facts.
  if (isSourceId(id) && (await graph.read(account)).sources[id]) return { job: await startJob(account, "check", id, { reuse: true }) };
  return message(404, "No such note.");
});
