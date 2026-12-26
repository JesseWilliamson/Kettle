import { Invalid } from "@/lib/server/errors";
import { isSourceId } from "@/lib/server/graph";
import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

export const POST = signedIn(async ({ account, input }) => {
  if (!isSourceId(input.id)) throw new Invalid("id must be a source id (src_ and 16 hex digits).");
  const text = await services().graph.sourceText(account, input.id);
  return text === null ? message(404, "No such source.") : { text };
});
