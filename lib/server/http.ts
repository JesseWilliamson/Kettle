// What every API route has in common. A route file is one call:
//
//   export const POST = signedIn(async ({ account, input }) => {
//     return services().chats.list(account);        // sent as JSON
//   }, { limit: 4096 });
//
// Origins, hosts and the staging password are checked before this, in proxy.ts.
import { authenticate } from "./auth";
import { Conflict, Invalid, LimitReached, Unavailable } from "./errors";
import { securityHeaders } from "./site";

const headers = { ...securityHeaders, "x-slate-sync": "1" };
export function json(status: number, body: unknown = {}, cookies: string[] = []) {
  const response = Response.json(body, { status, headers });
  for (const cookie of cookies) response.headers.append("set-cookie", cookie);
  return response;
}
export const message = (status: number, error: string) => json(status, { error });

/** The answer to an error the person can do something about. */
export function explained(e: unknown) {
  if (e instanceof Conflict) return json(409, { error: e.message, ...e.data });
  if (e instanceof Invalid) return message(400, e.message);
  if (e instanceof Unavailable) return message(503, e.message);
  if (e instanceof LimitReached) return json(429, { error: e.message, ...(e.limit && { limit: e.limit }) });
}

export type Input = Record<string, any>;
type Context = { account: string; email: string; name?: string; /** Which computer asks, when it is the desktop app. */ desktop?: string; input: Input; request: Request };
/** Largest request body, in bytes, unless a route says otherwise. */
const LIMIT = 4096;

/** Reads a JSON body of at most `limit` bytes; throws SyntaxError on bad JSON. */
export async function body(request: Request, limit = LIMIT): Promise<Input | null> {
  const text = await request.text();
  return text.length > limit ? null : JSON.parse(text || "{}");
}
/** Runs a route that needs no session, with the same handling of errors. */
export const open =
  (run: (request: Request) => Promise<Response>) =>
  async (request: Request): Promise<Response> => {
    try {
      return await run(request);
    } catch (e: any) {
      if (e instanceof SyntaxError) return json(400);
      console.error(new URL(request.url).pathname, e?.name, e?.message);
      return json(503);
    }
  };
/**
 * A route for the signed-in account. `run` returns a value to send as JSON, or
 * a Response; it may throw Invalid, Conflict, Unavailable or LimitReached with a
 * message for the person.
 */
export const signedIn = (run: (context: Context) => Promise<unknown>, { limit = LIMIT } = {}) =>
  open(async (request) => {
    const read = request.method !== "GET";
    const text = read ? await request.text() : "";
    if (text.length > limit) return json(413);
    const who = await authenticate(request.headers);
    if ("refused" in who) return json(who.refused);
    const { account, email, name, desktop, cookies } = who;
    // The page says which account it was opened for, so a tab left open from
    // another sign-in can't write into this one.
    if (read && request.headers.get("x-slate-account") !== account) return json(403);
    const input = JSON.parse(text || "{}");
    let result: unknown;
    try {
      result = await run({ account, email, name, desktop, request, input: input && typeof input === "object" && !Array.isArray(input) ? input : {} });
    } catch (e) {
      const response = explained(e);
      if (!response) throw e;
      result = response;
    }
    if (!(result instanceof Response)) return json(200, result, cookies);
    for (const cookie of cookies) result.headers.append("set-cookie", cookie);
    return result;
  });
