import { Invalid } from "@/lib/server/errors";
import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { isNodeId } from "../../../../cloud/graph.mjs";

export const POST = signedIn(async ({ account, input }) => {
  if (!isNodeId(input.id)) throw new Invalid("id must be a proposition id (n_ and 12 letters or digits).");
  return (await services().graph.node(account, input.id)) ?? message(404, "No such proposition.");
});
