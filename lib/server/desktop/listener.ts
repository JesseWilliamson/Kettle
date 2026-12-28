// Signing in happens in the system's browser. It comes back to an address on
// this computer, where the app listens until it did, for one right answer.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** As long as somebody may take to sign in, with a code from their mailbox. */
const WAITS_MS = 10 * 60_000;
const same = (a: string, b: string) => timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

const page = (title: string, text: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><title>Learnbetter</title>
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;min-height:100vh;display:grid;place-items:center;text-align:center}main{max-width:26rem;padding:2rem}h1{font-size:1.4rem;margin:0 0 .5rem}p{margin:0;opacity:.75}</style>
<main><h1>${title}</h1><p>${text}</p></main></html>`;

/**
 * Listens on a free port. `answered` gets the code of the right answer and says
 * how it went, in words for the page the browser shows then.
 */
export async function listen(answered: (code: string) => Promise<{ title: string; text: string }>, ended: () => void, waits = WAITS_MS) {
  const state = randomBytes(24).toString("base64url");
  let taken = false;
  const answer = async (request: IncomingMessage, response: ServerResponse) => {
    const say = (status: number, title: string, text: string) =>
      void response
        .writeHead(status, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "referrer-policy": "no-referrer", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'", connection: "close" })
        .end(page(title, text));
    const { port } = server.address() as AddressInfo;
    const url = new URL(request.url ?? "/", "http://127.0.0.1:" + port);
    // A page on another address that leads here has another host.
    if (request.headers.host !== "127.0.0.1:" + port || request.method !== "GET" || url.pathname !== "/connected") return say(404, "There is nothing here", "This address belongs to Learnbetter.");
    // Other pages can send the browser here, too, so what isn't the answer changes nothing.
    if (taken || !same(url.searchParams.get("state") ?? "", state)) return say(400, "This isn’t the answer Learnbetter waits for", "Go back to Learnbetter and start again there.");
    taken = true;
    const { title, text } = await answered(url.searchParams.get("code") ?? "");
    say(200, title, text);
    stop();
  };
  const server = createServer((request, response) => void answer(request, response).catch(() => response.destroy()));
  server.headersTimeout = 10_000;
  await new Promise<void>((ready, failed) => server.once("error", failed).listen(0, "127.0.0.1", () => ready()));
  const late = setTimeout(() => (stop(), ended()), waits);
  late.unref();
  const stop = () => {
    clearTimeout(late);
    server.close();
    // What still hangs on it, without the answer that is on its way.
    server.closeIdleConnections();
  };
  return { port: (server.address() as AddressInfo).port, state, stop };
}
