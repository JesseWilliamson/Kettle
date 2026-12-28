// One turn of a chat as a streamed response of
// newline-delimited JSON events (ChatEvent in lib/schema/chat.ts).
import type { ChatEvent } from "@/lib/schema/chat";
import { explain } from "./ai";
import { personOf, verifyChatToken } from "./chat-token";
import { MAX_BODY as MAX_WITH_DRAWING } from "./drawings";
import { Invalid, LimitReached } from "./errors";
import { services } from "./services";

/** Longest turn, in characters, not counting its pictures. */
const MAX_BODY = 512 * 1024;
const headers = { "content-type": "application/x-ndjson", "cache-control": "no-store" };
const line = (event: ChatEvent) => JSON.stringify(event) + "\n";
const refuse = (status: number, message: string) =>
  new Response(line({ type: "error", message }), { status, headers });

type Emit = (event: ChatEvent) => void;

export async function chatResponse(request: Request) {
  const { SITE_DOMAIN, APP_ORIGIN } = process.env;
  const origin = request.headers.get("origin");
  // CORS itself is handled by the function URL.
  if (origin && ![APP_ORIGIN, SITE_DOMAIN && "https://" + SITE_DOMAIN].includes(origin))
    return refuse(403, "Forbidden");
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") || "")?.[1];
  const account = await verifyChatToken(token);
  if (!token || !account) return refuse(401, "Sign in again to chat.");
  const body = await request.text();
  const tooLong = () => refuse(413, "This message is too long to send.");
  if (body.length > MAX_WITH_DRAWING) return tooLong();
  const { ai } = services();
  let input: any;
  let run: (emit: Emit, signal: AbortSignal) => Promise<void>;
  try {
    input = JSON.parse(body);
    if (body.length > MAX_BODY && body.length - (JSON.stringify([input?.drawing, input?.moments]).length) > MAX_BODY) return tooLong();
    // What goes out to look something up is checked for their name.
    const prepared = { ...(await ai.prepare(account, input)), person: personOf(token) };
    run = (emit, signal) => ai.run(account, input, emit, signal, prepared);
  } catch (e: any) {
    if (!(e instanceof Invalid || e instanceof SyntaxError)) {
      console.error("chat", e?.name, e?.status, e?.message);
      return refuse(500, "Chat failed. Try again.");
    }
    return refuse(400, e instanceof Invalid ? e.message : "Invalid request.");
  }
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 270000);
  const text = new TextEncoder();
  // The turn finishes and is saved even when the browser stops listening.
  let listening = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(out) {
      const emit: Emit = (event) => {
        if (listening) out.enqueue(text.encode(line(event)));
      };
      try {
        await run(emit, control.signal);
      } catch (e: any) {
        // Only failures before the turn has a chat to save into end up here.
        if (!(e instanceof Invalid || e instanceof LimitReached))
          console.error("chat", e?.name, e?.status, e?.message);
        emit({ type: "error", message: explain(e, control.signal) });
        emit({ type: "done", messageId: null, usd: 0 });
      } finally {
        clearTimeout(timer);
        if (listening) out.close();
      }
    },
    cancel() {
      listening = false;
    },
  });
  return new Response(stream, { headers });
}
