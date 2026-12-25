// Moved to lib/server/graph.ts, except the old server's routes.
import { isNodeId, isSourceId } from "../lib/server/graph";
import { Invalid } from "../lib/server/errors";
export * from "../lib/server/graph";

const LIMITS = { query: 1000 };

// HTTP routes for reading and pruning the graph. Resolves to
// { statusCode, json } for the paths below and null for any other path.
export function graphRoutes({ graph }) {
  const reply = (statusCode, json) => ({ statusCode, json });
  const bad = (error) => reply(400, { error });
  const deleted = (found, what) => (found ? reply(200, { ok: true }) : reply(404, { error: "No such " + what + "." }));
  const routes = {
    "/v2/graph": async (account) => reply(200, await graph.snapshot(account)),
    "/v2/graph/node": async (account, { id }) => {
      if (!isNodeId(id)) return bad("id must be a proposition id (n_ and 12 letters or digits).");
      const found = await graph.node(account, id);
      return found ? reply(200, found) : reply(404, { error: "No such proposition." });
    },
    "/v2/graph/search": async (account, { query, limit }) => {
      if (typeof query !== "string" || !query.trim()) return bad("query must be a non-empty string.");
      if (query.length > LIMITS.query) return bad("query must be at most " + LIMITS.query + " characters.");
      if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1 && limit <= 100))
        return bad("limit must be a whole number from 1 to 100.");
      return reply(200, { nodes: await graph.find(account, query, limit ?? 20) });
    },
    "/v2/graph/delete": async (account, { nodeId, sourceId }) => {
      if ((nodeId === undefined) === (sourceId === undefined)) return bad("Send either nodeId or sourceId.");
      if (nodeId !== undefined) {
        if (!isNodeId(nodeId)) return bad("nodeId must be a proposition id (n_ and 12 letters or digits).");
        return deleted(await graph.deleteNode(account, nodeId), "proposition");
      }
      if (!isSourceId(sourceId)) return bad("sourceId must be a source id (src_ and 16 hex digits).");
      return deleted(await graph.deleteSource(account, sourceId), "source");
    },
  };
  return async (path, account, body) => {
    if (!Object.hasOwn(routes, path)) return null;
    if (!body || typeof body !== "object" || Array.isArray(body)) return bad("The request body must be a JSON object.");
    try {
      return await routes[path](account, body);
    } catch (e) {
      if (e instanceof Invalid) return bad(e.message);
      throw e;
    }
  };
}
