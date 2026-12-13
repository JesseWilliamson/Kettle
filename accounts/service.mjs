import { DatabaseSync } from "node:sqlite";
import { createHash, randomBytes } from "node:crypto";
import * as oidc from "openid-client";
import { route } from "../hosted/worker.mjs";

const hash = (value) => createHash("sha256").update(value).digest("hex");
const token = () => randomBytes(32).toString("base64url");
const cookie = (name, value, age) =>
  "__Host-slate-" +
  name +
  "=" +
  value +
  "; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=" +
  age;
const safe = {
  "cache-control": "private, no-store",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "content-security-policy":
    "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
};
function reply(status, body = "", headers = {}) {
  return new Response(body, { status, headers: { ...safe, ...headers } });
}
function redirect(location, session) {
  return reply(303, "", {
    location,
    ...(session ? { "set-cookie": session } : {}),
  });
}
function read(req, name) {
  const values = (req.headers.get("cookie") || "")
    .split(/;\s*/)
    .filter((v) => v.startsWith("__Host-slate-" + name + "="));
  return values.length === 1 ? values[0].split("=")[1] : "";
}
export async function cognito({ issuer, clientId, domain, origin }) {
  if (
    !/^https:\/\/cognito-idp\.[a-z0-9-]+\.amazonaws\.com\/[a-z0-9-]+_[A-Za-z0-9]+$/.test(
      issuer,
    ) ||
    !clientId ||
    !/^https:\/\/[a-z0-9.-]+$/.test(domain)
  )
    throw Error(
      "Configure a Cognito issuer, app client and managed login origin",
    );
  const config = await oidc.discovery(
    new URL(issuer),
    clientId,
    undefined,
    oidc.None(),
  );
  oidc.enableNonRepudiationChecks(config);
  const meta = config.serverMetadata();
  for (const endpoint of [meta.authorization_endpoint, meta.token_endpoint])
    if (new URL(endpoint).origin !== domain)
      throw Error("Check the managed login domain");
  return {
    async start() {
      const verifier = oidc.randomPKCECodeVerifier(),
        nonce = oidc.randomNonce(),
        state = oidc.randomState();
      const url = oidc.buildAuthorizationUrl(config, {
        redirect_uri: origin + "/auth/callback",
        scope: "openid email",
        response_type: "code",
        code_challenge_method: "S256",
        code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
        state,
        nonce,
      });
      return { verifier, nonce, state, url: url.href };
    },
    async finish(url, flow) {
      const tokens = await oidc.authorizationCodeGrant(config, url, {
        pkceCodeVerifier: flow.verifier,
        expectedState: flow.state,
        expectedNonce: flow.nonce,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      if (
        !claims?.sub ||
        claims.token_use !== "id" ||
        claims.email_verified !== true ||
        !claims.email
      )
        throw Error("Verified account required");
      return {
        user: hash(issuer + "#" + claims.sub),
        email: claims.email,
        expires: claims.exp * 1000,
      };
    },
    logout:
      domain +
      "/logout?" +
      new URLSearchParams({
        client_id: clientId,
        logout_uri: origin + "/signed-out",
      }),
  };
}
function snapshots(db) {
  const get = (key, body = false) => {
    const row = db
      .prepare(
        "SELECT rev,proof" +
          (body ? ",body" : "") +
          " FROM snapshots WHERE id=?",
      )
      .get(key);
    return (
      row && {
        customMetadata: { revision: String(row.rev), proof: row.proof },
        httpEtag: '"' + row.rev + '"',
        body: row.body,
      }
    );
  };
  return {
    head: (k) => get(k),
    get: (k) => get(k, true),
    put(key, body, { onlyIf, customMetadata: m }) {
      const prev = Number(m.revision) - 1;
      if (prev === 0 && onlyIf.get("if-none-match") === "*") {
        const account = key.split("/")[1];
        const result = db
          .prepare(
            "INSERT OR IGNORE INTO snapshots(id,account,rev,proof,body) SELECT ?,?,1,?,? WHERE (SELECT count(*) FROM snapshots WHERE account=?) < 8",
          )
          .run(key, account, m.proof, body, account);
        if (!result.changes && !get(key)) throw Error("Vault quota reached");
        return result.changes;
      }
      if (onlyIf.get("if-match") !== '"' + prev + '"') return false;
      return db
        .prepare(
          "UPDATE snapshots SET rev=rev+1,body=? WHERE id=? AND rev=? AND proof=?",
        )
        .run(body, key, prev, m.proof).changes;
    },
  };
}
export function service({ origin, provider, html, file, clock = Date.now }) {
  if (!/^https:\/\/[a-z0-9.-]+$/.test(origin) || !html.includes("<head>"))
    throw Error("Expected HTTPS public origin and built app");
  const db = new DatabaseSync(file);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=3000; CREATE TABLE IF NOT EXISTS snapshots(id TEXT PRIMARY KEY,account TEXT NOT NULL,rev INTEGER NOT NULL,proof TEXT NOT NULL,body TEXT NOT NULL); CREATE INDEX IF NOT EXISTS accounts ON snapshots(account);",
  );
  const store = snapshots(db),
    pending = new Map(),
    sessions = new Map();
  const page = html.replace(
    "connect-src blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat; worker-src blob:",
    "connect-src 'self' blob: http://127.0.0.1:11434/api/chat http://127.0.0.1:11435/chat; worker-src blob:",
  );
  const cleanup = () => {
    for (const set of [pending, sessions])
      for (const [id, v] of set) if (v.expires <= clock()) set.delete(id);
  };
  const authError = () =>
    reply(401, "Sign in again at the Kettle Notes home page.", {
      "X-Slate-Sync": "1",
    });
  async function handle(req) {
    const url = new URL(req.url),
      path = url.pathname;
    if (
      url.origin !== origin ||
      (req.headers.has("origin") && req.headers.get("origin") !== origin)
    )
      return reply(403);
    cleanup();
    const sid = hash(read(req, "session") || ""),
      session = sessions.get(sid);
    if (req.method === "GET" && path === "/signed-out")
      return reply(
        200,
        '<!doctype html><title>Kettle Notes</title><p>Signed out of Kettle Notes.</p><a href="/">Sign in again</a>',
        { "content-type": "text/html" },
      );
    if (req.method === "GET" && path === "/auth/login") {
      if (pending.size >= 512) return reply(429);
      const f = await provider.start(),
        id = token();
      pending.set(hash(id), { ...f, expires: clock() + 600000 });
      return redirect(f.url, cookie("flow", id, 600));
    }
    if (req.method === "GET" && path === "/auth/callback") {
      const id = hash(read(req, "flow") || ""),
        flow = pending.get(id);
      pending.delete(id);
      if (
        !flow ||
        url.searchParams.get("state") !== flow.state ||
        !url.searchParams.get("code")
      )
        return authError();
      try {
        const identity = await provider.finish(url, flow);
        const expires = Math.min(clock() + 3600000, identity.expires);
        if (
          !/^[a-f0-9]{64}$/.test(identity.user) ||
          !Number.isFinite(expires) ||
          expires <= clock()
        )
          return authError();
        sessions.delete(sid);
        const key = token();
        sessions.set(hash(key), { ...identity, expires });
        const response = redirect(
          "/",
          cookie("session", key, Math.floor((expires - clock()) / 1000)),
        );
        response.headers.append("set-cookie", cookie("flow", "", 0));
        return response;
      } catch {
        return authError();
      }
    }
    if (!session)
      return path === "/" && req.method === "GET"
        ? redirect("/auth/login")
        : authError();
    if (path === "/" && req.method === "GET") {
      const meta =
        '<meta name="slate-site" content="accounts"><meta name="slate-account" content="' +
        session.user +
        '">';
      return reply(200, page.replace("<head>", "<head>" + meta), {
        "content-type": "text/html; charset=utf-8",
      });
    }
    if (path === "/v1/session" && req.method === "GET")
      return reply(
        200,
        JSON.stringify({
          signedIn: true,
          account: session.user,
          email: session.email,
          expires: session.expires,
        }),
        { "content-type": "application/json", "X-Slate-Sync": "1" },
      );
    if (req.headers.get("X-Slate-Account") !== session.user) return authError();
    if (path === "/auth/logout" && req.method === "POST") {
      sessions.delete(sid);
      return reply(200, JSON.stringify({ location: provider.logout }), {
        "content-type": "application/json",
        "set-cookie": cookie("session", "", 0),
      });
    }
    if (!path.startsWith("/v1/vaults/")) return reply(404);
    const headers = new Headers(req.headers);
    headers.set("oai-authenticated-user-id", session.user);
    return route(new Request(req, { headers }), { VAULTS: store });
  }
  return { handle, close: () => db.close() };
}
