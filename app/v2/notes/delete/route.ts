import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  const { notes, forgetNote } = services();
  if (!(await notes.remove(account, input.id))) return message(404, "No such note.");
  await forgetNote(account, input.id);
  return { ok: true };
});
