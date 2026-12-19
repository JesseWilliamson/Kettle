import { aiRequest, maxBody } from "./ai.mjs";
import { createHash, randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import { createAuthServer, serializeSetCookie } from "@neon/auth/server";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const s3 = new S3Client({
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});
const hash = (x) => createHash("sha256").update(x).digest("hex");
const cookieSecret = randomBytes(48).toString("hex");
const Bucket = process.env.VAULT_BUCKET;
const region = process.env.AWS_REGION;
const s3Origin = "https://" + Bucket + ".s3." + region + ".amazonaws.com";
const origin = process.env.APP_ORIGIN;
const headers = {
  "cache-control": "no-store, private",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000",
  "x-slate-sync": "1",
  "content-type": "application/json",
};
const json = (statusCode, v = {}) => ({
  statusCode,
  headers,
  body: JSON.stringify(v),
});
const html = (body, extra = {}) => ({
  statusCode: 200,
  headers: {
    ...headers,
    "content-type": "text/html; charset=utf-8",
    "content-encoding": "gzip",
    "content-security-policy":
      "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    ...extra,
  },
  isBase64Encoded: true,
  body: gzipSync(body, { level: 2 }).toString("base64"),
});
const prompt =
  readFileSync("Kettle.md", "utf8") +
  "\nYou have no tools for direct file access. Use only supplied text and Kettle's enabled lookups. Edits are proposals for review.";
const page = readFileSync("client.html", "utf8");
const login = html(readFileSync("login.html", "utf8"));
const validId = (s) => /^[a-zA-Z0-9_-]{43}$/.test(s || "");
export async function vault(
  event,
  account,
  input,
  client = s3,
  sign = getSignedUrl,
) {
  const token = event.headers["x-slate-token"];
  if (!validId(token) || !validId(input.id)) return json(403);
  const proof = hash(token),
    Prefix = "v1/" + account + "/",
    Key = Prefix + input.id;
  const params = { Bucket, Key };
  let head;
  try {
    head = await client.send(new HeadObjectCommand(params));
  } catch (e) {
    if (e.$metadata?.httpStatusCode !== 404) throw e;
  }
  if (head && head.Metadata?.proof !== proof) return json(403);
  const revision = Number(head?.Metadata?.revision || 0);
  if (input.action === "read") {
    if (!head) return json(404);
    const url = await sign(
      client,
      new GetObjectCommand({ ...params, IfMatch: head.ETag }),
      { expiresIn: 90, signableHeaders: new Set(["if-match"]) },
    );
    return json(200, { url, revision, condition: { "If-Match": head.ETag } });
  }
  if (
    input.action !== "write" ||
    !Number.isSafeInteger(input.revision) ||
    input.revision < 0 ||
    !Number.isSafeInteger(input.size) ||
    input.size < 60 ||
    input.size > 17 * 1024 * 1024 ||
    !/^([a-zA-Z0-9+/]{43})=$/.test(input.checksum)
  )
    return json(400);
  if (input.revision !== revision) return json(409);
  if (!head) {
    const list = await client.send(
      new ListObjectsV2Command({ Bucket, Prefix, MaxKeys: 8 }),
    );
    if (list.KeyCount >= 8) return json(429);
  }
  const cmd = new PutObjectCommand({
    ...params,
    ...(head ? { IfMatch: head.ETag } : { IfNoneMatch: "*" }),
    ContentLength: input.size,
    ChecksumSHA256: input.checksum,
    Metadata: { proof, revision: String(revision + 1) },
  });
  const url = await sign(client, cmd, {
    expiresIn: 90,
    signableHeaders: new Set(["content-length", "if-match", "if-none-match"]),
  });
  const signed = new URL(url).searchParams
    .get("X-Amz-SignedHeaders")
    .split(";");
  if (
    !signed.includes("content-length") ||
    !signed.includes(head ? "if-match" : "if-none-match")
  )
    throw Error("Incomplete signature");
  return json(head ? 200 : 201, {
    url,
    revision: revision + 1,
    condition: head ? { "If-Match": head.ETag } : { "If-None-Match": "*" },
  });
}
export async function handler(event) {
  try {
    const path = event.rawPath,
      method = event.requestContext.http.method,
      h = event.headers;
    if (method === "GET" && path === "/health")
      return json(200, { service: "Kettle Notes" });
    if (h.origin && h.origin !== origin) return json(403);
    if (method === "POST" && h.origin !== origin) return json(403);
    if (!process.env.NEON_AUTH_URL) {
      if (method === "GET" && ["/", "/auth/login"].includes(path))
        return {
          statusCode: 503,
          headers: { ...headers, "content-type": "text/html; charset=utf-8" },
          body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kettle Notes</title><style>body{background:#191919;color:#eee;font:16px/1.55 system-ui;margin:20vh auto;padding:24px;max-width:450px}p{color:#bbb}a{color:#55b4ff}</style><h1>Kettle Notes</h1><p>Account setup is in progress. Sign-in and sync are temporarily unavailable.</p><a href="https://slate-notebook-jw.jesse-williamson-mai.chatgpt.site">Open the existing app</a>`,
        };
      return json(503, { error: "auth_unavailable" });
    }
    if (method === "GET" && path === "/auth/login") return login;
    if (
      ![
        "/",
        "/v1/session",
        "/v1/vault",
        "/v1/ai/chat",
        "/v1/ai/usage",
        "/auth/logout",
        "/auth/code",
        "/auth/verify",
      ].includes(path)
    )
      return json(404);
    if (
      method !==
      (["/", "/v1/session", "/v1/ai/usage"].includes(path) ? "GET" : "POST")
    )
      return json(405);
    const chat = path === "/v1/ai/chat";
    if (Buffer.byteLength(event.body || "") > (chat ? maxBody : 4096))
      return json(413, { error: "too_large" });
    if (
      chat &&
      (event.isBase64Encoded ||
        !/^application\/json(?:;\s*charset=utf-8)?$/i.test(
          h["content-type"] || "",
        ))
    )
      return json(415);
    const cookies = [];
    const auth = createAuthServer({
      baseUrl: process.env.NEON_AUTH_URL,
      cookieSecret,
      context: async () => ({
        getCookies: () => (event.cookies || []).join("; "),
        getHeader: (name) => h[name.toLowerCase()] || null,
        getOrigin: () => origin,
        getFramework: () => "kettle-lambda",
        setCookie: (name, value, options) =>
          cookies.push(
            serializeSetCookie({
              ...options,
              name,
              value,
              path: "/",
              secure: true,
              httpOnly: true,
              sameSite: "lax",
            }),
          ),
      }),
    });
    if (path === "/auth/code" || path === "/auth/verify") {
      const { email, otp } = JSON.parse(event.body || "{}");
      if (
        typeof email !== "string" ||
        email.length > 254 ||
        !/^\S+@\S+\.\S+$/.test(email)
      )
        return json(400);
      const verify = path === "/auth/verify";
      if (verify && !/^\d{6}$/.test(otp)) return json(400);
      const r = verify
        ? await auth.signIn.emailOtp({ email, otp })
        : await auth.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
      if (r.error) return json(r.error.status === 429 ? 429 : 400);
      return { ...json(200, { ok: true }), cookies };
    }
    const session = await auth.getSession({
      query: { disableCookieCache: "true" },
    });
    if (session.error && session.error.status !== 401) return json(503);
    const u = session.data?.user;
    if (!u?.id || !u.emailVerified) return path === "/" ? login : json(401);
    const account = hash("kettle:" + u.id);
    if (path === "/")
      return {
        ...html(
          page
            .replace(
              "<head>",
              '<head><meta name="slate-site" content="accounts"><meta name="slate-account" content="' +
                account +
                '"><meta name="kettle-s3" content="' +
                s3Origin +
                '">' +
                (process.env.NEON_AI_SECRET_ARN
                  ? '<meta name="kettle-ai" content="neon">'
                  : ""),
            )
            .replace(
              "connect-src blob:",
              "connect-src 'self' " + s3Origin + " blob:",
            ),
        ),
        cookies,
      };
    if (path === "/v1/session")
      return {
        ...json(200, { account, email: u.email, signedIn: true }),
        cookies,
      };
    if (h["x-slate-account"] !== account) return json(403);
    if (chat || path === "/v1/ai/usage") {
      const result = await aiRequest(
        account,
        chat ? JSON.parse(event.body || "{}") : undefined,
        prompt,
      );
      const response = json(result.status, result.body);
      if (result.retryAfter)
        response.headers = {
          ...headers,
          "retry-after": String(result.retryAfter),
        };
      return { ...response, cookies };
    }
    if (path === "/auth/logout") {
      const r = await auth.signOut();
      return r.error
        ? json(503)
        : { ...json(200, { location: origin + "/auth/login" }), cookies };
    }
    return {
      ...(await vault(event, account, JSON.parse(event.body || "{}"))),
      cookies,
    };
  } catch (e) {
    return json(e instanceof SyntaxError ? 400 : 503);
  }
}
