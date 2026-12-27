// Runs before every request. There is no sign-in, so this server is for the
// computer it runs on: it answers to that computer's own names only, which also
// keeps other sites from reaching it through a name of theirs, and takes changes
// only from its own pages.
import { NextResponse, type NextRequest } from "next/server";

const HERE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const refuse = () => NextResponse.json({ message: "Not here." }, { status: 403 });
const always = { "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-frame-options": "DENY" };
/** The judge of pronunciation is WebAssembly and comes from Pronunciada's page. It
    runs in a worker, which answers to the policy of its own script. */
const worker = "script-src 'self' 'wasm-unsafe-eval'; connect-src 'self' https://huggingface.co https://*.hf.co; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

export function proxy(request: NextRequest) {
  const { headers, method, nextUrl } = request;
  const host = headers.get("host") ?? "";
  if (!HERE.test(host)) return refuse();
  const origin = headers.get("origin");
  if (method !== "GET" && method !== "HEAD" && (origin !== "http://" + host || !headers.get("content-type")?.startsWith("application/json"))) return refuse();
  if (nextUrl.pathname.startsWith("/_next/static/")) return NextResponse.next({ headers: { ...always, "content-security-policy": worker } });
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const dev = process.env.NODE_ENV === "development";
  const policy = [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data:",
    `connect-src 'self'${dev ? " ws://" + host : ""}`,
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
  ].join("; ");
  const inside = new Headers(headers);
  inside.set("x-nonce", nonce);
  inside.set("content-security-policy", policy);
  return NextResponse.next({ request: { headers: inside }, headers: { ...always, "content-security-policy": policy } });
}
