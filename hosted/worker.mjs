// The server only accepts encrypted snapshots. Identity comes from the private hosting boundary.
const headers = {
  "Cache-Control": "no-store",
  "Content-Type": "application/json",
  "X-Slate-Sync": "1",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const json = (status, value = {}) =>
  new Response(JSON.stringify(value), { status, headers });
const hash = async (value) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
const max = 17 * 1024 * 1024;
async function limited(request) {
  if (
    !request.body ||
    Number(request.headers.get("content-length")) > max + 128
  )
    throw Error();
  const reader = request.body.getReader(),
    decoder = new TextDecoder("utf-8", { fatal: true });
  let s = "",
    bytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    if (bytes > max + 128) {
      await reader.cancel();
      throw Error();
    }
    s += decoder.decode(value, { stream: true });
  }
  return JSON.parse(s + decoder.decode());
}
export async function route(req, env) {
  const url = new URL(req.url),
    match = url.pathname.match(/^\/v1\/vaults\/([A-Za-z0-9_-]{43})$/);
  const user = req.headers.get("oai-authenticated-user-id");
  if (!user) return json(401);
  if (url.pathname === "/v1/session")
    return req.method !== "GET"
      ? json(405)
      : req.headers.get("Origin") && req.headers.get("Origin") !== url.origin
        ? json(403)
        : json(200, { signedIn: true });
  if (!match || url.search) return json(400);
  if (!["GET", "PUT"].includes(req.method)) return json(405);
  const origin = req.headers.get("Origin");
  if (origin && origin !== url.origin) return json(403);
  const token = req.headers.get("X-Slate-Token");
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return json(403);
  const key = "v1/" + (await hash(user)) + "/" + match[1];
  const proof = await hash(token);
  const obj = await env.VAULTS[req.method === "GET" ? "get" : "head"](key);
  if (obj && obj.customMetadata?.proof !== proof) return json(403);
  if (req.method === "GET")
    return obj ? new Response(obj.body, { headers }) : json(404);
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    return json(415);
  let data;
  try {
    data = await limited(req);
  } catch {
    return json(400);
  }
  const { revision, payload } = data || {};
  if (
    !Number.isSafeInteger(revision) ||
    revision < 0 ||
    revision >= Number.MAX_SAFE_INTEGER ||
    typeof payload !== "string" ||
    payload.length < 60 ||
    payload.length % 4 === 1 ||
    !/^A[Q-Za-f]/.test(payload) ||
    payload.length > max ||
    /[^A-Za-z0-9_-]/.test(payload)
  )
    return json(400);
  if ((obj ? Number(obj.customMetadata.revision) : 0) !== revision)
    return json(409);
  const next = revision + 1;
  const onlyIf = new Headers(
    obj ? { "If-Match": obj.httpEtag } : { "If-None-Match": "*" },
  );
  const put = await env.VAULTS.put(
    key,
    JSON.stringify({ revision: next, payload }),
    { onlyIf, customMetadata: { proof, revision: String(next) } },
  );
  return put ? json(obj ? 200 : 201, { revision: next }) : json(409);
}
export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const path = url.pathname;
      if (path.startsWith("/v1/")) return await route(request, env);
      if (request.method !== "GET" && request.method !== "HEAD")
        return json(405);
      // Keep old sample links and existing installations on the same origin.
      const key =
        (path === "/" && url.searchParams.get("sample") === "1") ||
        path === "/app/"
          ? "/app"
          : path;
      const asset = assets[key];
      if (!Array.isArray(asset)) return json(404);
      const [type, content, binary] = asset;
      const page = type.startsWith("text/html") && key !== "/app";
      return new Response(
        request.method === "HEAD"
          ? null
          : binary
            ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0))
            : content,
        {
          headers: {
            "Content-Type": type,
            "Cache-Control": "private, no-cache",
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "X-Slate-Shell": "1",
            ...(page
              ? {
                  "Content-Security-Policy":
                    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; font-src 'self'; object-src 'none'; form-action 'none'; base-uri 'none'",
                  "Permissions-Policy":
                    "camera=(), microphone=(), geolocation=()",
                }
              : {}),
          },
        },
      );
    } catch {
      return json(503);
    }
  },
};
const assets = /*__ASSETS__*/ {};
