// Runs before every request (Next's middleware). It decides whether a request
// may reach the app at all: the right host, the staging password, and changes
// only from our own pages. Who is signed in is checked where it matters, by
// signedIn() in routes and by the page itself.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { EMBED_HTML, EMBED_PATH, embedHeaders, embedUrl } from "@/lib/server/interactive/embed";
import { LOADER_HTML, LOADER_PATH, loaderHeaders } from "@/lib/server/interactive/loader";
import { chatOrigin, interactiveUrl, originFor, securityHeaders, siteOrigin, speechHosts, voiceHost } from "@/lib/server/site";

const refuse = (status: number, body: object = {}, headers = {}) =>
  NextResponse.json(body, { status, headers: { ...securityHeaders, ...headers } });

// Only the password's SHA-256 is configured, so it must be long and random.
// Any username works. Production leaves this unset.
function passwordOk(authorization: string | null) {
  const expected = process.env.SITE_PASSWORD_HASH;
  if (!expected) return true;
  const given = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(authorization || "")?.[1] || "";
  const pair = Buffer.from(given, "base64").toString("utf8");
  const at = pair.indexOf(":");
  if (at < 0) return false;
  const hash = createHash("sha256").update(pair.slice(at + 1)).digest("hex");
  const [a, b] = [Buffer.from(hash), Buffer.from(expected)];
  return a.length === b.length && timingSafeEqual(a, b);
}

// The only answers without a page's policy: files Next serves as they are.
// Everything else could end in a rendered page (an unknown address does), so a
// new file in public/ has to be named here (the drawing fonts, pdf.js and the speech sounds are folders); tests/server/proxy.test.ts checks.
const files = new Set(["/icon.svg", "/notes-sw.js", "/images/google.png", "/images/home.png"]);
const isFile = (path: string) => files.has(path) || path.startsWith("/_next/static/") || path.startsWith("/excalidraw/fonts/") || path.startsWith("/pdfjs/") || path.startsWith("/sounds/");
// A missing chunk is answered with a page. This fits that and a worker's script.
const policyOf = (scripts: string) => `script-src ${scripts}; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`;
const filePolicy = policyOf("'self'");
// A worker answers to the policy of its own script, not to the page's, and all
// of them start from one file of Next's. The one that judges speech
// (lib/speech/ear.worker.ts) runs WebAssembly and fetches its model. A page's
// own scripts gain nothing from this: the page's policy counts for them.
const chunkPolicy = policyOf("'self' 'wasm-unsafe-eval'") + "; connect-src 'self' " + speechHosts;
const isApi = (path: string) => /^\/(v1|v2|mcp|chat|health|s3)(\/|$)|^\/auth\/(?!(login|desktop)$)/.test(path);
/** Shown until sign-in has been configured. */
const setup = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Learnbetter</title><h1>Learnbetter</h1><p>Account setup is in progress. Sign-in and sync are temporarily unavailable.</p>`;

function pagePolicy(nonce: string) {
  const dev = process.env.NODE_ENV === "development";
  const chat = chatOrigin();
  return [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // KaTeX and React write style attributes.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    ["connect-src 'self'", chat, voiceHost()].filter(Boolean).join(" "),
    "worker-src 'self' blob:",
    ...(interactiveUrl() ? [`frame-src ${interactiveUrl()} ${embedUrl(interactiveUrl())}`] : []),
    "manifest-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join("; ");
}

/** The desktop app's server answers its own window and nobody else: other programs
    and pages on the computer don't know the secret, which is new at each start
    and which Electron adds to what the window asks (desktop/main.mjs). */
function fromWindow(headers: Headers) {
  const [given, secret] = [headers.get("x-learnbetter-window") ?? "", process.env.LEARNBETTER_WINDOW ?? ""].map((s) => createHash("sha256").update(s).digest());
  return !!process.env.LEARNBETTER_WINDOW && timingSafeEqual(given, secret);
}

/** The desktop app signed in to an account: the page's requests go on to its site
    (lib/server/desktop/pass.ts), except those about the app itself, and for the
    ticket to its own /chat. */
function passesOn(path: string) {
  const { learnbetterLink } = globalThis as { learnbetterLink?: { session?: object } };
  return !!learnbetterLink?.session && /^\/v[12]\//.test(path) && !path.startsWith("/v2/desktop/") && path !== "/v2/ai";
}

export function proxy(request: NextRequest) {
  if (process.env.DESKTOP_SITE === "1" && !fromWindow(request.headers)) return refuse(403, { error: "This is Learnbetter’s own server. Use its window." });
  const { pathname: path, search } = request.nextUrl;
  const { method, headers } = request;
  // The interactive pages' own domain answers with the page they open in and the
  // one that shows other sites in notes, and these are served nowhere else.
  const pages = !process.env.CHAT_ONLY && interactiveUrl() && new URL(interactiveUrl()).host === headers.get("host");
  if (pages && path === LOADER_PATH && (method === "GET" || method === "HEAD"))
    return new NextResponse(LOADER_HTML, { headers: { ...loaderHeaders(siteOrigin()), "strict-transport-security": securityHeaders["strict-transport-security"], "cache-control": "public, max-age=300" } });
  if (pages && path === EMBED_PATH && (method === "GET" || method === "HEAD"))
    return new NextResponse(EMBED_HTML, { headers: { ...embedHeaders(siteOrigin()), "strict-transport-security": securityHeaders["strict-transport-security"], "cache-control": "public, max-age=300" } });
  if (pages || path === LOADER_PATH || path === EMBED_PATH) return refuse(404);
  if (path === "/health") return NextResponse.next();
  // The chat function runs this same app behind its own URL and serves
  // nothing else; the site's own function never serves /chat.
  if (process.env.CHAT_ONLY) return path === "/chat" ? NextResponse.next() : refuse(404);
  const host = headers.get("host");
  const { SITE_DOMAIN } = process.env;
  if (SITE_DOMAIN && host === "www." + SITE_DOMAIN) {
    if (method !== "GET" && method !== "HEAD") return refuse(405);
    return NextResponse.redirect("https://" + SITE_DOMAIN + path + search, { status: 303, headers: securityHeaders });
  }
  const origin = originFor(host);
  if (!origin) return refuse(403);
  if (path === "/chat") return chatOrigin() === origin ? NextResponse.next() : refuse(404);
  const from = headers.get("origin");
  // Neon's server calls this one, without a browser's origin.
  if (path === "/auth/registration" && method === "POST") return NextResponse.next();
  // Agents authenticate with bearer tokens, never cookies. Browsers may reach
  // this route only from Learnbetter itself.
  if (path === "/mcp") return from && from !== origin ? refuse(403) : NextResponse.next();
  if (!passwordOk(headers.get("authorization")))
    return refuse(
      401,
      { error: "password_required" },
      { "www-authenticate": 'Basic realm="Learnbetter staging", charset="UTF-8"' },
    );
  if (from && from !== origin) return refuse(403);
  if (method !== "GET" && method !== "HEAD" && from !== origin) return refuse(403);
  if (isFile(path)) return NextResponse.next({ headers: { "content-security-policy": path.startsWith("/_next/static/") ? chunkPolicy : filePolicy, "x-content-type-options": "nosniff" } });
  if (!process.env.NEON_AUTH_URL && process.env.LOCAL_SITE !== "1")
    return isApi(path) ? refuse(503, { error: "auth_unavailable" }) : new NextResponse(setup, { status: 503, headers: { ...securityHeaders, "content-type": "text/html; charset=utf-8" } });

  // API paths too: one without a route is answered by the page.
  const nonce = randomBytes(16).toString("base64");
  const policy = pagePolicy(nonce);
  // Next reads the nonce from the request's policy and puts it on its scripts.
  const forwarded = new Headers(headers);
  forwarded.set("content-security-policy", policy);
  forwarded.set("x-nonce", nonce);
  const on = process.env.DESKTOP_SITE === "1" && passesOn(path) ? request.nextUrl.clone() : undefined;
  if (on) on.pathname = "/v2/desktop/site" + path;
  const response = on ? NextResponse.rewrite(on, { request: { headers: forwarded } }) : NextResponse.next({ request: { headers: forwarded } });
  for (const [name, value] of Object.entries(securityHeaders)) response.headers.set(name, value);
  response.headers.set("content-security-policy", policy);
  return response;
}
