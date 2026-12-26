import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** A sentence with maths, which the page is about to read aloud, in words. Null
    when the page should use its own. */
export const POST = signedIn(async ({ account, input }) => {
  if (typeof input.text !== "string") return message(400, "text must be a string.");
  return { said: await services().spokenMaths(account, input.text) };
});
