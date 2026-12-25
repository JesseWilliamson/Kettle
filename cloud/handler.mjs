import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { gzipSync } from "node:zlib";
import { readFileSync } from "node:fs";
import {
  createAuthServer,
  NEON_AUTH_SESSION_CHALLENGE_COOKIE_NAME,
  NEON_AUTH_SESSION_COOKIE_NAME,
  serializeSetCookie,
} from "@neon/auth/server";
import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { S3VectorsClient } from "@aws-sdk/client-s3vectors";
import { createStore, Conflict, Invalid } from "./store.mjs";
import { createSearch } from "./search.mjs";
import { createAgents } from "./agents.mjs";
import { createMcp } from "./mcp.mjs";
import { createUsage, limitsFromEnv, LimitReached } from "./usage.mjs";
import { createAi } from "./ai.mjs";
import { SecretsManagerClient, GetSecretValueCommand } from "@aws-sdk/client-secrets-manager";
import Anthropic from "@anthropic-ai/sdk";
import { oidcFederationProvider } from "@anthropic-ai/sdk/lib/credentials/oidc-federation";
import { STSClient, GetWebIdentityTokenCommand } from "@aws-sdk/client-sts";

const s3 = new S3Client({
  requestChecksumCalculation: "WHEN_REQUIRED",
  responseChecksumValidation: "WHEN_REQUIRED",
});
const hash = (x) => createHash("sha256").update(x).digest("hex");
const cookieSecret = randomBytes(48).toString("hex");
const Bucket = process.env.VAULT_BUCKET;
const region = process.env.AWS_REGION;
const s3Origin = "https://" + Bucket + ".s3." + region + ".amazonaws.com";
const limits = limitsFromEnv();
const aiModel = process.env.AI_MODEL || "claude-opus-5-6";
// Workload identity federation: the Lambda role's short-lived AWS STS token is
// exchanged for a Claude API token, so no API key is stored anywhere.
// GetWebIdentityToken is only served by regional STS endpoints.
const sts = new STSClient({ region: "us-east-1" });
function claude() {
  return new Anthropic({
    credentials: oidcFederationProvider({
      identityTokenProvider: async () =>
        (
          await sts.send(
            new GetWebIdentityTokenCommand({
              Audience: ["https://api.anthropic.com"],
              SigningAlgorithm: "RS256",
              DurationSeconds: 900,
            }),
          )
        ).WebIdentityToken,
      federationRuleId: process.env.ANTHROPIC_FEDERATION_RULE_ID,
      organizationId: process.env.ANTHROPIC_ORGANIZATION_ID,
      serviceAccountId: process.env.ANTHROPIC_SERVICE_ACCOUNT_ID,
      workspaceId: process.env.ANTHROPIC_WORKSPACE_ID,
      baseURL: "https://api.anthropic.com",
      fetch,
    }),
  });
}
function services(clients) {
  const store = createStore({ s3: clients.s3, sign: clients.sign, bucket: Bucket, maxBytes: limits.storageBytes });
  const usage = createUsage({ s3: clients.s3, bucket: Bucket, limits });
  const search = createSearch({
    s3: clients.s3,
    vectors: clients.vectors,
    bucket: Bucket,
    vectorBucket: process.env.VECTOR_BUCKET,
    store,
  });
  const mcp = createMcp({ store, search, usage });
  const ai = createAi({
    client: clients.ai || claude(),
    model: aiModel,
    store,
    mcp,
    usage,
    turnUsd: Number(process.env.AI_TURN_USD) || 1,
  });
  return { store, search, usage, ai, mcp, agents: createAgents({ s3: clients.s3, bucket: Bucket }) };
}
let notes = services({ s3, sign: getSignedUrl, vectors: new S3VectorsClient({}) });
// Tests substitute in-memory storage and vector clients.
export function useClients(clients) {
  notes = services(clients);
  return notes;
}
// Each entry pins a verified mailbox to one existing Neon identity.
// No email addresses or provider IDs are sent to the browser.
const digest = /^[a-f0-9]{64}$/;
const members = new Map();
for (const pair of (process.env.ALLOWED_ACCOUNTS || "").split(",")) {
  const [mailbox, account, ...rest] = pair.split(":");
  if (!digest.test(mailbox) || !digest.test(account) || rest.length || members.has(mailbox)) {
    members.clear();
    break;
  }
  members.set(mailbox, account);
}
function normalizeEmail(value) {
  if (typeof value !== "string") return "";
  const email = value.trim();
  if (email.length > 254 || !/^[!-~]+$/.test(email) || !/^[^@]+@[^@]+[.][^@]+$/.test(email)) return "";
  return email.toLowerCase();
}
const listed = (email) => email && members.get(hash(email));
function allowedUser(user) {
  if (user?.emailVerified !== true || typeof user.id !== "string" || !user.id) return false;
  const email = normalizeEmail(user.email);
  return !!email && listed(email) === hash("kettle:" + user.id);
}
const hasSession = (cookies) => cookies?.some(
  (cookie) => cookie.startsWith(NEON_AUTH_SESSION_COOKIE_NAME + "=") &&
    cookie.length > NEON_AUTH_SESSION_COOKIE_NAME.length + 1,
);
const apiOrigin = process.env.APP_ORIGIN;
const siteDomain = process.env.SITE_DOMAIN;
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
const page = readFileSync("client.html", "utf8");
const offlineWorker = readFileSync("notes-sw.js", "utf8");
const login = html(readFileSync("login.html", "utf8"));
const challenge = (cookie) =>
  cookie.startsWith(NEON_AUTH_SESSION_CHALLENGE_COOKIE_NAME + "=") ||
  cookie.startsWith("__Secure-neon-auth.session_challange="); // Neon legacy spelling
const redirect = (location, cookies = []) => ({
  statusCode: 303,
  headers: { ...headers, location },
  cookies,
  body: "",
});
const oauthFailure = () => redirect("/auth/login?error=oauth");

async function startSocial(auth, body, cookies, origin) {
  const { provider, email } = JSON.parse(body || "{}") || {};
  if (!["google", "github"].includes(provider)) return json(400);
  // This only filters requests. The callback independently verifies Neon’s identity.
  if (!listed(normalizeEmail(email))) return json(403);
  const callbackURL = origin + "/auth/callback";
  const { data, error } = await auth.signIn.social({
    provider,
    callbackURL,
    errorCallbackURL: callbackURL,
    disableRedirect: true,
  });
  if (error || !data?.url) return json(error?.status === 429 ? 429 : 503);
  const target = new URL(data.url);
  const init = new URL(process.env.NEON_AUTH_URL + "/sign-in/social/init");
  if (
    target.origin !== init.origin || target.pathname !== init.pathname ||
    target.username || target.password || !target.searchParams.get("token") ||
    !cookies.some(challenge)
  ) return json(503);
  return { ...json(200, { url: target.href }), cookies: cookies.filter(challenge) };
}

async function finishSocial(auth, event, cookies) {
  const params = new URLSearchParams(event.rawQueryString);
  const verifiers = params.getAll("neon_auth_session_verifier");
  if (
    params.has("error") || verifiers.length !== 1 || !verifiers[0] ||
    verifiers[0].length > 4096 || !event.cookies?.some(challenge)
  ) return oauthFailure();
  const { data, error } = await auth.getSession({
    query: { disableCookieCache: "true", neon_auth_session_verifier: verifiers[0] },
  });
  if (
    error || !allowedUser(data?.user) || !hasSession(cookies)
  ) return oauthFailure();
  return redirect("/", cookies);
}
const validId = (s) => /^[a-zA-Z0-9_-]{43}$/.test(s || "");
// Account keys live outside the signed transfer namespace. A concurrent
// first sign-in must always read the winner of the conditional write.
export async function accountKey(account, client = s3) {
  if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
  const params = { Bucket, Key: "v1/account-keys/" + account };
  async function read() {
    const { Body } = await client.send(new GetObjectCommand(params));
    const key = await Body.transformToString();
    if (!validId(key) || Buffer.from(key, "base64url").toString("base64url") !== key)
      throw Error("Invalid account key");
    return key;
  }
  try {
    return await read();
  } catch (e) {
    if (e.name !== "NoSuchKey") throw e;
  }
  const key = randomBytes(32).toString("base64url");
  try {
    await client.send(new PutObjectCommand({
      ...params, Body: key, IfNoneMatch: "*", ServerSideEncryption: "AES256",
    }));
    return key;
  } catch (e) {
    if (![409, 412].includes(e.$metadata?.httpStatusCode)) throw e;
    return read();
  }
}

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
  if (input.action === "check") return json(200, { revision });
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
const v2Limits = {
  "/v2/manifest": 4096,
  "/v2/read": 65536,
  "/v2/upload": 131072,
  "/v2/commit": 1048576,
  "/v2/index": 4096,
  "/v2/agents": 4096,
  "/v2/usage": 4096,
  "/v2/ai": 4096,
};
const failure = (e) =>
  e instanceof Conflict ? json(409, { error: e.message })
  : e instanceof Invalid ? json(400, { error: e.message })
  : e instanceof LimitReached ? json(429, { error: e.message })
  : null;
export async function notesRequest(path, account, input) {
  const { store, search, agents } = notes;
  try {
    if (path === "/v2/manifest") return json(200, await store.manifestGrant(account));
    if (path === "/v2/read") return json(200, await store.readGrants(account, input.hashes));
    if (path === "/v2/upload") return json(200, await store.uploadGrants(account, input.blobs));
    if (path === "/v2/commit") {
      const { revision } = await store.commit(account, input, "web");
      const { pending } = await search.catchUp(account, 6000).catch(() => ({ pending: -1 }));
      return json(200, { revision, pending });
    }
    if (path === "/v2/index") return json(200, await search.catchUp(account, 12000));
    if (path === "/v2/usage") {
      const { manifest } = await store.loadManifest(account);
      return json(200, await notes.usage.summary(account, { manifest, agents: (await agents.list(account)).length }));
    }
    if (path === "/v2/ai") {
      if (!process.env.CHAT_URL) return json(503, { error: "AI chat is not configured." });
      return json(200, { url: process.env.CHAT_URL, ...(await chatToken(account)) });
    }
    if (path === "/v2/agents") {
      if (input.action === "create") return json(201, await agents.create(account, input.name, input.scope));
      if (input.action === "revoke") return json(200, { revoked: await agents.revoke(account, String(input.id || "")) });
      return json(200, { agents: await agents.list(account) });
    }
  } catch (e) {
    const r = failure(e);
    if (r) return r;
    throw e;
  }
  return json(404);
}
const { "x-slate-sync": _sync, ...mcpHeaders } = headers;
export async function agentRequest(method, h, body) {
  const reply = (statusCode, value, extra = {}) => ({
    statusCode,
    headers: { ...mcpHeaders, ...extra },
    body: value === undefined ? "" : JSON.stringify(value),
  });
  if (method !== "POST")
    return reply(405, undefined, { allow: "POST" });
  const challenge = { "www-authenticate": 'Bearer realm="fillament"' };
  const token = /^Bearer (\S+)$/i.exec(h.authorization || "")?.[1];
  if (!token) return reply(401, { error: "missing_token" }, challenge);
  if (body.length > 1048576) return reply(413, { error: "too_large" });
  const who = await notes.agents.authenticate(token);
  if (!who || ![...members.values()].includes(who.account))
    return reply(401, { error: "invalid_token" }, challenge);
  let message;
  try {
    message = JSON.parse(body);
  } catch {
    return reply(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  const response = await notes.mcp.handle(message, who);
  return response ? reply(200, response) : reply(202);
}
// The chat endpoint is a Lambda function URL on another origin, so it can't
// see the session cookie. The signed-in API issues a short-lived token instead.
let secret;
async function chatSecret() {
  if (secret) return secret;
  if (process.env.AI_SECRET) return (secret = process.env.AI_SECRET);
  const r = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: process.env.AI_SECRET_ARN }));
  return (secret = r.SecretString);
}
const sign = async (payload) => createHmac("sha256", await chatSecret()).update(payload).digest("base64url");
export async function chatToken(account, ttl = 900) {
  const expires = Math.floor(Date.now() / 1000) + ttl;
  const payload = Buffer.from(JSON.stringify({ a: account, e: expires })).toString("base64url");
  return { token: payload + "." + (await sign(payload)), expires };
}
export async function verifyChatToken(token) {
  const [payload, mac, extra] = String(token || "").split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = Buffer.from(await sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const { a, e } = JSON.parse(Buffer.from(payload, "base64url").toString());
  if (!Number.isSafeInteger(e) || e < Date.now() / 1000 || ![...members.values()].includes(a)) return null;
  return a;
}
const chatOrigins = () => [apiOrigin, siteDomain && "https://" + siteDomain].filter(Boolean);
// Streams newline-delimited JSON events. CORS is handled by the function URL.
export async function chatStream(event, out, open) {
  const send = (statusCode, events) => {
    const stream = open(out, { statusCode, headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
    for (const e of events) stream.write(JSON.stringify(e) + "\n");
    stream.end();
  };
  const h = event.headers || {};
  if (event.requestContext?.http?.method !== "POST") return send(405, [{ type: "error", message: "Use POST." }]);
  if (h.origin && !chatOrigins().includes(h.origin)) return send(403, [{ type: "error", message: "Forbidden" }]);
  const account = await verifyChatToken(/^Bearer (\S+)$/i.exec(h.authorization || "")?.[1]);
  if (!account) return send(401, [{ type: "error", message: "Sign in again to use AI chat." }]);
  const body = event.isBase64Encoded ? Buffer.from(event.body || "", "base64").toString("utf8") : event.body || "";
  if (body.length > 512 * 1024) return send(413, [{ type: "error", message: "This chat is too long. Start a new chat." }]);
  let input;
  try {
    input = JSON.parse(body);
    notes.ai.checkInput(input);
  } catch (e) {
    return send(400, [{ type: "error", message: e instanceof Invalid ? e.message : "Invalid request." }]);
  }
  const stream = open(out, { statusCode: 200, headers: { "content-type": "application/x-ndjson", "cache-control": "no-store" } });
  const emit = (e) => stream.write(JSON.stringify(e) + "\n");
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 270000);
  try {
    await notes.ai.run(account, input, emit, control.signal);
  } catch (e) {
    console.error("chat", e?.name, e?.status, e?.message);
    emit({
      type: "error",
      message:
        e instanceof LimitReached || e instanceof Invalid
          ? e.message
          : control.signal.aborted
            ? "The reply took too long and stopped. Ask again."
            : e?.status === 403
              ? "AI chat isn't connected to Claude yet. Check the workload identity rule in the Claude Console."
              : e?.status === 429
                ? "Claude is busy or rate limited. Try again in a minute."
                : "AI chat failed. Try again.",
    });
    emit({ type: "done", edited: [] });
  } finally {
    clearTimeout(timer);
    stream.end();
  }
}
const lambdaStreams = globalThis.awslambda;
export const chat = typeof lambdaStreams?.streamifyResponse === "function"
  ? lambdaStreams.streamifyResponse((event, out) =>
      chatStream(event, out, (o, meta) => lambdaStreams.HttpResponseStream.from(o, meta)),
    )
  : chatStream;
export async function handler(event) {
  try {
    const path = event.rawPath,
      method = event.requestContext.http.method,
      h = event.headers;
    if (method === "GET" && path === "/health")
      return json(200, { service: "Fillament" });
    // Bind callbacks and CSRF checks to the API Gateway domain for this request.
    // The original API stays usable for accounts with local, unsynced changes.
    const domain = event.requestContext.domainName;
    if (siteDomain && domain === "www." + siteDomain) {
      if (method !== "GET" && method !== "HEAD") return json(405);
      const query = event.rawQueryString ? "?" + event.rawQueryString : "";
      return redirect("https://" + siteDomain + path + query);
    }
    const origin = siteDomain && domain === siteDomain ? "https://" + siteDomain : apiOrigin;
    if (domain && "https://" + domain !== origin) return json(403);
    // All members are pre-provisioned. This Neon before-create hook is a
    // constant denial, never trusts the payload and has no side effects.
    if (path === "/auth/registration" && method === "POST")
      return json(200, { allowed: false, error_code: "REGISTRATION_CLOSED",
        error_message: "This workspace is private." });
    const body = event.isBase64Encoded
      ? Buffer.from(event.body || "", "base64").toString("utf8")
      : event.body || "";
    // Agents authenticate with bearer tokens, never cookies. Browsers may
    // reach this route only from Fillament itself.
    if (path === "/mcp") {
      if (h.origin && h.origin !== origin) return json(403);
      return await agentRequest(method, h, body);
    }
    if (h.origin && h.origin !== origin) return json(403);
    if (method === "POST" && h.origin !== origin) return json(403);
    if (!process.env.NEON_AUTH_URL) {
      if (method === "GET" && ["/", "/auth/login"].includes(path))
        return {
          statusCode: 503,
          headers: { ...headers, "content-type": "text/html; charset=utf-8" },
          body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Fillament</title><style>body{background:#191919;color:#eee;font:16px/1.55 system-ui;margin:20vh auto;padding:24px;max-width:450px}p{color:#bbb}a{color:#55b4ff}</style><h1>Fillament</h1><p>Account setup is in progress. Sign-in and sync are temporarily unavailable.</p><a href="https://slate-notebook-jw.jesse-williamson-mai.chatgpt.site">Open the existing app</a>`
        };
      return json(503, { error: "auth_unavailable" });
    }
    if (method === "GET" && path === "/notes-sw.js")
      return {
        statusCode: 200,
        headers: { ...headers, "content-type": "text/javascript; charset=utf-8" },
        body: offlineWorker,
      };
    if (method === "GET" && path === "/auth/login") return login;
    if (
      ![
        "/",
        "/v1/session",
        "/v1/vault",
        "/v1/notes-key",
        ...Object.keys(v2Limits),
        "/auth/logout",
        "/auth/social",
        "/auth/callback",
        "/auth/code",
        "/auth/verify",
      ].includes(path)
    )
      return json(404);
    const callback = path === "/auth/callback";
    if (method !== (callback || ["/", "/v1/session"].includes(path) ? "GET" : "POST"))
      return json(405);
    if (body.length > (v2Limits[path] || 4096)) return json(413);
    if (!members.size) return json(503, { error: "access_unavailable" });
    const publicAuth = callback || ["/auth/social", "/auth/code", "/auth/verify"].includes(path);
    if (!publicAuth && !hasSession(event.cookies)) return path === "/" ? login : json(401);
    const cookies = [];
    const auth = createAuthServer({
      baseUrl: process.env.NEON_AUTH_URL,
      cookieSecret,
      context: async () => ({
        getCookies: () => (event.cookies || [])
          .filter((cookie) => !callback || challenge(cookie)).join("; "),
        getHeader: (name) => h[name.toLowerCase()] || null,
        getOrigin: () => origin,
        getFramework: () => "fillament-lambda",
        setCookie: (name, value, options) =>
          cookies.push(
            serializeSetCookie({
              ...options,
              name,
              value,
              domain: undefined,
              path: "/",
              secure: true,
              httpOnly: true,
              sameSite: "lax",
            }),
          ),
      }),
    });
    if (path === "/auth/social") return await startSocial(auth, body, cookies, origin);
    if (callback) return await finishSocial(auth, event, cookies);
    if (path === "/auth/code" || path === "/auth/verify") {
      const input = JSON.parse(body || "{}");
      const email = normalizeEmail(input?.email);
      if (!email) return json(400);
      if (!listed(email)) return json(403);
      const otp = input?.otp;
      const verify = path === "/auth/verify";
      if (verify && (typeof otp !== "string" || !/^\d{6}$/.test(otp))) return json(400);
      const r = verify
        ? await auth.signIn.emailOtp({ email, otp })
        : await auth.emailOtp.sendVerificationOtp({ email, type: "sign-in" });
      if (r.error) return json(r.error.status === 429 ? 429 : 400);
      if (verify && (!allowedUser(r.data?.user) || normalizeEmail(r.data.user.email) !== email || !hasSession(cookies)))
        return json(403);
      return { ...json(200, { ok: true }), cookies: verify ? cookies : [] };
    }
    const session = await auth.getSession({
      query: { disableCookieCache: "true" },
    });
    if (session.error && session.error.status !== 401) return json(503);
    const u = session.data?.user;
    if (!u?.id || u.emailVerified !== true) return path === "/" ? login : json(401);
    if (!allowedUser(u)) return path === "/" ? login : json(403);
    // This namespace is part of the existing S3 key layout, independent of branding.
    const account = hash("kettle:" + u.id);
    if (path === "/")
      return {
        ...html(
          page
            .replace(
              "<head>",
              '<head><meta name="slate-site" content="accounts"><meta name="fillament-ai" content="' +
                (process.env.CHAT_URL ? "1" : "") +
                '"><meta name="slate-account" content="' +
                account +
                '"><meta name="kettle-s3" content="' +
                s3Origin +
                '">',
            )
            .replace(
              "connect-src blob:",
              "connect-src 'self' " + s3Origin + (process.env.CHAT_URL ? " " + new URL(process.env.CHAT_URL).origin : "") + " blob:",
            )
            .replace("worker-src blob:", "worker-src 'self' blob:"),
          { "x-kettle-account": account },
        ),
        cookies,
      };
    if (path === "/v1/session")
      return {
        ...json(200, { account, email: u.email, signedIn: true }),
        cookies,
      };
    if (h["x-slate-account"] !== account) return json(403);
    if (path === "/v1/notes-key")
      return { ...json(200, { account, secret: await accountKey(account) }), cookies };
    if (path === "/auth/logout") {
      const r = await auth.signOut();
      return r.error
        ? json(503)
        : { ...json(200, { location: origin + "/auth/login" }), cookies };
    }
    if (path.startsWith("/v2/"))
      return { ...(await notesRequest(path, account, JSON.parse(body || "{}"))), cookies };
    const input = JSON.parse(body || "{}");
    // Once an account moves to per-note storage the legacy snapshot is
    // read-only, so an outdated tab cannot publish changes nobody will see.
    if (input?.action === "write" && (await notes.store.exists(account))) return json(410);
    return {
      ...(await vault(event, account, input)),
      cookies,
    };
  } catch (e) {
    if (event.rawPath === "/auth/callback") return oauthFailure();
    return json(e instanceof SyntaxError ? 400 : 503);
  }
}
