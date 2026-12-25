import { Invalid } from "@/lib/server/errors";
import { signedIn } from "@/lib/server/http";
import { services } from "@/lib/server/services";

/** Longest query, in characters. */
const MAX_QUERY = 1000;

export const POST = signedIn(
  async ({ account, input: { query, limit } }) => {
    if (typeof query !== "string" || !query.trim()) throw new Invalid("query must be a non-empty string.");
    if (query.length > MAX_QUERY) throw new Invalid("query must be at most " + MAX_QUERY + " characters.");
    if (limit !== undefined && !(Number.isInteger(limit) && limit >= 1 && limit <= 100))
      throw new Invalid("limit must be a whole number from 1 to 100.");
    return { nodes: await services().graph.find(account, query, limit ?? 20) };
  },
  { limit: 8192 },
);
