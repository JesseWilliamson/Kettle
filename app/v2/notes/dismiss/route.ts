import { Invalid } from "@/lib/server/errors";
import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Keeps the person's words for a disputed claim, or takes that back. */
export const POST = signedIn(async ({ account, input: { id, claim, dismissed } }) => {
  if (typeof id !== "string" || typeof claim !== "string" || typeof dismissed !== "boolean")
    throw new Invalid("Send a note's id, a claim's id and dismissed.");
  return (await services().checks.dismiss(account, id, claim, dismissed)) ? { ok: true } : message(404, "This claim has changed.");
});
