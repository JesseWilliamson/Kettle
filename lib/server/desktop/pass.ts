// Signed in to an account, the page's requests go on to Learnbetter's site, which
// answers them as it answers a browser. What passes, either way, is named here:
// the window's secret and cookies stay, the account's token never reaches the
// page, and nothing the site sends can run as a page of this server, which can
// start programs.
import { chatResponse } from "../chat-stream";
import { verifyChatToken } from "../chat-token";
import type { ChatEvent, ChatGrant } from "@/lib/schema/chat";
import { LimitReached, Unavailable } from "../errors";
import { explained, json, message } from "../http";
import { ask, isOffline, offline, OFFLINE, reach, reason } from "./ask";
import { host } from "./host";
import { ENDED, type Link } from "./link";

const link = () => (globalThis as { learnbetterLink?: Link }).learnbetterLink!;

const PROBLEM = "Learnbetter had a problem. Try again in a moment.";
const ASKED = ["accept", "content-type", "range", "if-none-match"];
const ANSWERED = ["cache-control", "content-disposition", "content-range", "accept-ranges", "etag", "retry-after", "x-slate-sync"];
/** What a browser would show as a page, or run. As text it is only read. */
const ACTIVE = /html|xml|javascript|ecmascript|css|wasm/i;

/** Sends a request of the page on, and its answer back as it comes in. */
export async function pass(request: Request, path: string): Promise<Response> {
  // The site could read another spelling of a path as one that is refused below.
  if (!/^\/v[12](\/[a-z0-9-]+)+$/.test(path)) return json(404);
  const it = link();
  const session = it.session;
  if (!session) return json(404);
  const { account } = session.who;
  const reads = request.method === "GET" || request.method === "HEAD";
  // Checked here as well, so that a page of the data on this computer sends none of it to the account.
  if (!reads && request.headers.get("x-slate-account") !== account) return json(403);
  if (!session.token) return json(401, { error: ENDED });
  const { token } = session;
  // Whole, so that its length goes with it, as from a browser: what stands before the site wants to know.
  let body: BodyInit | null = reads ? null : new Uint8Array(await request.arrayBuffer());
  if (path === "/v2/desktop-link") {
    // "open" answers with credentials for the account's storage, which are for this process alone.
    const { action, id } = JSON.parse(new TextDecoder().decode(body as Uint8Array<ArrayBuffer>) || "{}") ?? {};
    if (action !== "list" && action !== "remove") return json(403);
    body = JSON.stringify({ action, ...(action === "remove" ? { id } : {}) });
  }
  const headers = new Headers();
  for (const name of ASKED) if (request.headers.has(name)) headers.set(name, request.headers.get(name)!);
  let answer: Response;
  try {
    // It arrives also when the page is gone meanwhile, as what it saves while it closes.
    answer = await it.during(ask(path, { method: request.method, token, account, headers, body }));
  } catch (e) {
    if (isOffline(e)) return message(503, OFFLINE);
    throw e;
  }
  if (answer.status === 401) it.refused(token);
  const back = new Headers();
  for (const name of ANSWERED) if (answer.headers.has(name)) back.set(name, answer.headers.get(name)!);
  const type = answer.headers.get("content-type") ?? "";
  if (type) back.set("content-type", ACTIVE.test(type) && !/^image\/svg\+xml/i.test(type) ? "text/plain; charset=utf-8" : type);
  back.set("x-content-type-options", "nosniff");
  back.set("content-security-policy", "default-src 'none'; sandbox; frame-ancestors 'none'");
  // Gateways explain themselves with a page. The person gets a sentence.
  if (answer.status >= 500 && /html/i.test(type)) {
    await answer.body?.cancel().catch(() => {});
    return message(503, PROBLEM);
  }
  return new Response(answer.body, { status: answer.status, headers: back });
}

// ---- Chats ----

const said = (status: number, message: string) =>
  new Response(JSON.stringify({ type: "error", message } satisfies ChatEvent) + "\n", { status, headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });

let grant: { for: string; its: ChatGrant } | undefined;
/** What the site's own chat asks for. It is told where that is by the site, and gives it only this. */
async function granted(token: string, account: string): Promise<ChatGrant> {
  if (grant?.for === token && grant.its.expires - 60 > Date.now() / 1000) return grant.its;
  const answer = await ask("/v2/ai", { token, account, headers: { "content-type": "application/json" }, body: "{}", signal: AbortSignal.timeout(20_000) });
  if (answer.status === 401) link().refused(token);
  if (answer.status === 401) throw new LimitReached(ENDED);
  if (!answer.ok) throw new Unavailable((await reason(answer)).error ?? PROBLEM);
  const its = (await answer.json()) as ChatGrant;
  const url = new URL(its.url);
  // Without encryption only where the site itself is on this computer, as in tests.
  if (url.protocol !== "https:" && url.hostname !== new URL(host().site).hostname) throw offline();
  grant = { for: token, its };
  return its;
}

/** A turn of a chat: with a model connected here in this process, and otherwise on the site. */
export async function turn(request: Request): Promise<Response> {
  const it = link();
  const session = it.session;
  if (!session) return chatResponse(request);
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") || "")?.[1];
  if ((await verifyChatToken(token)) !== session.who.account) return said(401, "Sign in again to chat.");
  if (!session.token) return said(403, ENDED);
  const body = await request.text();
  let model: unknown;
  try {
    model = JSON.parse(body)?.model;
  } catch {
    return said(400, "Invalid request.");
  }
  try {
    if (typeof model === "string" && model.startsWith("own:")) {
      await it.ready();
      return await chatResponse(new Request(request.url, { method: "POST", headers: request.headers, body }));
    }
    for (let again = false; ; again = true) {
      const { url, token } = await granted(session.token, session.who.account);
      const answer = await reach(new URL(url), { method: "POST", headers: { authorization: "Bearer " + token, "content-type": "application/json", origin: host().site }, body, signal: request.signal });
      // One that isn't taken never reached a model, so asking again is safe.
      if (answer.status === 401 && !again) {
        grant = undefined;
        await answer.body?.cancel().catch(() => {});
        continue;
      }
      if (!/ndjson/.test(answer.headers.get("content-type") ?? "")) return said(answer.ok ? 502 : answer.status, "Chat failed. Try again.");
      return new Response(answer.body, { status: answer.status, headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
    }
  } catch (e: any) {
    if (request.signal.aborted) return said(499, "Stopped.");
    // Never 401: the page would ask for another ticket of this server's, which has nothing to do with it.
    const known = explained(e);
    if (!known) console.error("chat", e?.name);
    return known ? said(known.status, e.message) : said(500, "Chat failed. Try again.");
  }
}
