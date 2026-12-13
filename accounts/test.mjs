import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, createHash, sign } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { cognito, service } from "./service.mjs";
import { deriveKeys, generateSecret, seal } from "../sync/crypto.ts";

const origin = "https://slate.invalid",
  domain = "https://login.invalid",
  issuer =
    "https://cognito-idp.ap-southeast-2.amazonaws.com/ap-southeast-2_Test",
  clientId = "client";
const pair = () => generateKeyPairSync("rsa", { modulusLength: 2048 });
const enc = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
test("Signed OIDC, state, PKCE, verified email, nonce and signature validation", async (t) => {
  const { privateKey, publicKey } = pair();
  const prev = global.fetch;
  t.after(() => (global.fetch = prev));
  let mode = "normal",
    flow,
    exchanges = 0;
  global.fetch = async (input, opts) => {
    const url = String(input);
    if (url === issuer + "/.well-known/openid-configuration")
      return Response.json({
        issuer,
        authorization_endpoint: domain + "/oauth2/authorize",
        token_endpoint: domain + "/oauth2/token",
        jwks_uri: issuer + "/keys",
        id_token_signing_alg_values_supported: ["RS256"],
      });
    if (url === issuer + "/keys")
      return Response.json({
        keys: [
          {
            ...publicKey.export({ format: "jwk" }),
            alg: "RS256",
            kid: "test",
            use: "sig",
          },
        ],
      });
    assert.equal(url, domain + "/oauth2/token");
    const values = new URLSearchParams(opts.body);
    assert.equal(values.get("code_verifier"), flow.verifier);
    assert.equal(values.get("redirect_uri"), origin + "/auth/callback");
    const now = Math.floor(Date.now() / 1000);
    const jwt =
      enc({ alg: "RS256", kid: "test" }) +
      "." +
      enc({
        iss: issuer,
        sub: "stable-user",
        token_use: "id",
        email_verified: mode !== "unverified",
        email: "test@example.invalid",
        aud: clientId,
        exp: now + 600,
        iat: now,
        nonce: mode === "nonce" ? "invalid" : flow.nonce,
      });
    const signature = sign(
      "RSA-SHA256",
      Buffer.from(jwt),
      mode === "badkey" ? pair().privateKey : privateKey,
    );
    exchanges++;
    return Response.json({
      access_token: "example",
      token_type: "Bearer",
      id_token: jwt + "." + signature.toString("base64url"),
    });
  };
  const provider = await cognito({ origin, domain, issuer, clientId });
  for (mode of ["normal", "nonce", "badkey", "unverified", "state"]) {
    flow = await provider.start();
    const params = new URL(flow.url).searchParams;
    assert.equal(
      params.get("code_challenge"),
      createHash("sha256").update(flow.verifier).digest("base64url"),
    );
    assert.equal(params.get("code_challenge_method"), "S256");
    const url = new URL(
      origin +
        "/auth/callback?code=sample&state=" +
        (mode === "state" ? "invalid" : flow.state),
    );
    if (mode === "normal")
      assert.equal(
        (await provider.finish(url, flow)).email,
        "test@example.invalid",
      );
    else await assert.rejects(provider.finish(url, flow));
  }
  assert.equal(exchanges, 4);
});
test("Session isolation, sign-out, expiry, SQLite durability and conditional writes", async (t) => {
  const folder = mkdtempSync(tmpdir() + "/slate-account-");
  let now = Date.now(),
    subject = "a".repeat(64);
  const provider = {
    start: () => ({ state: "test", url: domain }),
    finish: () => ({
      user: subject,
      email: "example@example.invalid",
      expires: now + 3600000,
    }),
    logout: domain + "/logout",
  };
  const make = () =>
    service({
      origin,
      provider,
      html: "<head></head>",
      file: folder + "/test.db",
      clock: () => now,
    });
  let app = make();
  t.after(() => {
    app.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const req = (path, cookie = "", headers = {}, method = "GET", body) =>
    app.handle(
      new Request(origin + path, {
        headers: { cookie, ...headers },
        method,
        body,
      }),
    );
  const login = async () => {
    const flow = (await req("/auth/login")).headers
      .get("set-cookie")
      .split(";")[0];
    const url = "/auth/callback?state=test&code=test";
    const response = await req(url, flow);
    assert.equal(response.status, 303);
    assert.equal((await req(url, flow)).status, 401);
    const cookie = response.headers.getSetCookie()[0];
    assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/);
    return cookie.split(";")[0];
  };
  const keys = await deriveKeys(generateSecret());
  const path = "/v1/vaults/" + keys.vaultId;
  const a = await login(),
    ha = {
      "X-Slate-Token": keys.token,
      "X-Slate-Account": subject,
      "Content-Type": "application/json",
    };
  assert.equal(
    (await req(path, "", { ...ha, "oai-authenticated-user-id": subject }))
      .status,
    401,
  );
  assert.equal((await req(path, a, { ...ha, Origin: domain })).status, 403);
  assert.match(await (await req("/", a)).text(), /slate-account/);
  const write = async (rev) =>
    req(
      path,
      a,
      ha,
      "PUT",
      JSON.stringify({
        revision: rev,
        payload: await seal(keys, rev + 1, "snapshot", { value: "private" }),
      }),
    );
  assert.equal((await write(0)).status, 201);
  assert.deepEqual(
    (await Promise.all([write(1), write(1)])).map((r) => r.status).sort(),
    [200, 409],
  );
  subject = "b".repeat(64);
  const b = await login();
  assert.equal((await req(path, b, ha)).status, 401);
  assert.equal(
    (
      await req(path, b, {
        ...ha,
        "X-Slate-Account": subject,
        "oai-authenticated-user-id": "a".repeat(64),
      })
    ).status,
    404,
  );
  assert.equal((await req("/auth/logout", a, ha, "POST")).status, 200);
  assert.equal((await req(path, a, ha)).status, 401);
  now += 3600001;
  assert.equal((await req("/v1/session", b)).status, 401);
  app.close();
  app = make();
  subject = "a".repeat(64);
  const result = await (await req(path, await login(), ha)).json();
  assert.equal(result.revision, 2);
  assert(!result.payload.includes("private"));
});
