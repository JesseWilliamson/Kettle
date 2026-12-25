import { Invalid } from "@/lib/server/errors";
import { message, signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";
import { isNodeId, isSourceId } from "../../../../cloud/graph.mjs";

const deleted = (found: unknown, what: string) => (found ? { ok: true } : message(404, "No such " + what + "."));

export const POST = signedIn(async ({ account, input: { nodeId, sourceId } }) => {
  const { graph } = services();
  if ((nodeId === undefined) === (sourceId === undefined)) throw new Invalid("Send either nodeId or sourceId.");
  if (nodeId !== undefined) {
    if (!isNodeId(nodeId)) throw new Invalid("nodeId must be a proposition id (n_ and 12 letters or digits).");
    return deleted(await graph.deleteNode(account, nodeId), "proposition");
  }
  if (!isSourceId(sourceId)) throw new Invalid("sourceId must be a source id (src_ and 16 hex digits).");
  return deleted(await graph.deleteSource(account, sourceId), "source");
});
