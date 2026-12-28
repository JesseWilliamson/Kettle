import { test } from "vitest";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
const sum = (value) => createHash("sha256").update(value).digest("hex");
const sessionCookie = "__Secure-neon-auth.session_token=fake";
Object.assign(process.env, {
  ALLOWED_ACCOUNTS: sum("a@b.test") + ":" + sum("kettle:one"),
  VAULT_BUCKET: "kettle-test-only",
  AWS_REGION: "ap-southeast-2",
  NEON_AUTH_URL: "https://auth.example.invalid/neondb/auth",
  APP_ORIGIN: "https://test.invalid",
  SITE_DOMAIN: "learnbetter.dev",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  AWS_EC2_METADATA_DISABLED: "true",
});
mkdirSync(import.meta.dirname + "/bundle", { recursive: true });
process.chdir(import.meta.dirname + "/bundle");
// tests/server/lambda.ts runs these tests on the Next app, whose pages the
// browser tests cover instead.
const next = !!process.env.NEXT_SERVER;
// What the sign-in page of each says.
const says = next ? { closed: /invite-only/, code: /Email me a code/ } : { closed: /workspace is private/, code: /Send code/ };
const { handler, vault, accountKey, useClients } = await import("./bundle/index.cjs");
const { fakeS3, fakeVectors, fakeSign } = await import("./fakes.mjs");
const origin = process.env.APP_ORIGIN;
function call(path, body, headers = {}, cookies = [sessionCookie]) {
  return handler({
    rawPath: path,
    requestContext: { http: { method: body ? "POST" : "GET" } },
    headers: { origin, ...headers },
    cookies,
    body: JSON.stringify(body),
  });
}
const html = (r) => gunzipSync(Buffer.from(r.body, "base64")).toString();
let who = null;
const socialInit = "https://auth.example.invalid/neondb/auth/sign-in/social/init?token=fake";
let socialUrl = socialInit;
const challenge = "__Secure-neon-auth.session_challenge=fake";
const calls = [];
global.fetch = async (url, init) => {
  calls.push([String(url), init]);
  assert.equal(new URL(url).hostname, "auth.example.invalid");
  if (url.endsWith("/sign-in/social"))
    return Response.json({ url: socialUrl }, {
      headers: { "set-cookie": challenge + "; Path=/; Max-Age=600; Secure; SameSite=None" },
    });
  const verifier = new URL(url).searchParams.get("neon_auth_session_verifier");
  if (verifier) {
    if (verifier === "expired") return Response.json({}, {status: 401});
    return Response.json({ user: {
      id: verifier === "different-id" ? "two" : "one",
      email: verifier === "wrong-email" ? "notlisted@b.test" : "a@b.test",
      emailVerified: verifier !== "unverified",
    } }, {
      headers: { "set-cookie": "__Secure-neon-auth.session_token=abc; Path=/; Secure" },
    });
  }
  if (String(url).includes("get-session")) return Response.json(who);
  if (String(url).includes("sign-in/email-otp"))
    return Response.json(
      { user: who?.user },
      {
        headers: {
          "set-cookie":
            "__Secure-neon-auth.session_token=abc; Path=/; Secure; HttpOnly; SameSite=None",
        },
      },
    );
  return Response.json({ success: true });
};
test("Learnbetter and the original API use separate, fixed origins", async () => {
  const request = (domainName, origin, post = true) => handler({
    rawPath: post ? "/auth/social" : "/auth/login",
    requestContext: { domainName, http: { method: post ? "POST" : "GET" } },
    headers: { origin, "x-forwarded-host": "bad.invalid" },
    body: post ? JSON.stringify({ provider: "google", email: "a@b.test" }) : undefined,
  });
  const site = "https://learnbetter.dev";
  assert.match(html(await request("learnbetter.dev", undefined, false)), /Welcome to Learnbetter/);
  for (const value of [site, origin]) {
    const domain = new URL(value).hostname;
    assert.equal((await request(domain, value)).statusCode, 200);
    assert.equal(JSON.parse(calls.at(-1)[1].body).callbackURL, value + "/auth/callback");
    assert.equal((await request(domain, value === site ? origin : site)).statusCode, 403);
    assert.equal((await request(domain, undefined)).statusCode, 403);
  }
  assert.equal((await request("bad.invalid", origin)).statusCode, 403);
  assert.equal((await request("www.learnbetter.dev", undefined, false)).headers.location, site + "/auth/login");
  assert.equal((await request("www.learnbetter.dev", site)).statusCode, 405);
});
test("Unlisted emails and anonymous requests never contact Neon", async () => {
  const before = calls.length;
  const loginPage = html(await call("/", undefined, {}, []));
  assert.match(loginPage, says.closed);
  assert.doesNotMatch(loginPage, /create an account|a@b[.]test|ALLOWED_ACCOUNTS/i);
  for (const email of ["unknown@b.test", "a+extra@b.test", "a@b.test.example"]) {
    for (const path of ["/auth/code", "/auth/verify", "/auth/social"]) {
      const result = await call(path, { email, otp: "123456", provider: "google" });
      assert.equal(result.statusCode, 403);
      assert.equal(result.cookies, undefined);
    }
  }
  assert.equal((await call("/auth/social", {provider:"google"})).statusCode, 403);
  for (const path of ["/v1/session", "/v1/notes-key", "/v1/vault", "/v2/manifest", "/v2/commit", "/v2/agents", "/v2/chats", "/v2/graph", "/v2/graph/import"]) {
    assert.equal((await call(path, path === "/v1/session" ? undefined : {}, {}, [])).statusCode, 401);
  }
  for (const email of ["unknown@b.test", "a@b.test"]) {
    const hook = await call("/auth/registration", {user: {email}, allowed: true}, {origin:undefined});
    assert.equal(hook.statusCode, 200);
    assert.equal(JSON.parse(hook.body).allowed, false);
  }
  assert.equal(calls.length, before);
  assert.equal((await call("/auth/code", {email:" A@B.TEST "})).statusCode, 200);
  assert.equal(JSON.parse(calls.at(-1)[1].body).email, "a@b.test");
});
test("Revoked or mismatched identities cannot reuse a session, verify a code or get signed storage", async () => {
  const previous = who;
  try {
    for (const user of [
      {id:"two", email:"a@b.test", emailVerified:true},
      {id:"one", email:"different@b.test", emailVerified:true},
      {id:"one", email:"a@b.test", emailVerified:false},
      {id:"one", emailVerified:true},
    ]) {
      const dates = { createdAt: new Date(), updatedAt: new Date() };
      who = {
        user: { ...user, ...dates },
        session: { id:"s", userId:user.id, expiresAt:new Date(Date.now()+3600000), ...dates },
      };
      const headers = {"x-slate-account":sum("kettle:"+user.id)};
      const loginPage = await call("/");
      assert.match(html(loginPage), says.closed);
      assert.equal(loginPage.headers["x-kettle-account"], undefined);
      for (const path of ["/v1/session", "/v1/notes-key", "/v1/vault", "/v2/manifest", "/v2/commit", "/v2/agents", "/v2/chats", "/v2/graph", "/v2/graph/import"]) {
        const result = await call(path, path === "/v1/session" ? undefined : {}, headers);
        assert.equal(result.statusCode, user.emailVerified ? 403 : 401);
        assert.equal(result.body, "{}");
        assert.equal(result.cookies, undefined);
      }
      const verify = await call("/auth/verify", {email:"a@b.test",otp:"123456"});
      assert.equal(verify.statusCode, 403);
      assert.equal(verify.cookies, undefined);
    }
  } finally { who = previous; }
});
test("Login and identity boundary", async () => {
  assert.match(html(await call("/")), says.code);
  assert.equal((await call("/v1/session")).statusCode, 401);
  assert.equal((await call("/v1/notes-key", {})).statusCode, 401);
  assert.equal((await call("/v1/notes-key", {}, {origin:"https://bad.invalid"})).statusCode, 403);
  assert.equal((await call("/v1/notes-key")).statusCode, 405);
  assert.equal(
    (
      await call(
        "/auth/code",
        { email: "a@b.test" },
        { origin: "https://evil.invalid" },
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (await call("/auth/code", { email: "a@b.test" })).statusCode,
    200,
  );
  assert.match(calls.at(-1)[0], /send-verification-otp/);
  const dates = { createdAt: new Date(), updatedAt: new Date() };
  who = {
    user: { id: "one", email: "a@b.test", emailVerified: true, ...dates },
    session: {
      id: "s",
      userId: "one",
      expiresAt: new Date(Date.now() + 3600000),
      ...dates,
    },
  };
  const r = await call("/auth/verify", { email: "a@b.test", otp: "123456" });
  assert.match(r.cookies[0], /HttpOnly/);
  const user = JSON.parse((await call("/v1/session")).body);
  if (!next) {
  const app = await call("/");
  assert(app.body.length < 6 * 1024 * 1024);
  assert.equal(app.headers["x-kettle-account"],user.account);
  assert.equal(user.account, createHash("sha256").update("kettle:one").digest("hex"));
  assert.match(html(app), /worker-src 'self' blob:/);
  assert.doesNotMatch(html(app),/Harbour notebook|Open large sample vault|Field notes/);
  assert.match((await call("/notes-sw.js")).headers["content-type"],/javascript/);
  assert(html(app).includes('slate-account" content="' + user.account + '"'));
  assert(
    html(app).includes(
      "connect-src 'self' https://kettle-test-only.s3.ap-southeast-2.amazonaws.com blob:;",
    ),
  );
  }
  assert.equal(user.account, createHash("sha256").update("kettle:one").digest("hex"));
  assert.equal(
    (await call("/auth/logout", {}, { "x-slate-account": user.account }))
      .statusCode,
    200,
  );
  who.user.id = "two";
  assert.equal((await call("/v1/notes-key", {}, { "x-slate-account": user.account })).statusCode, 403);
  assert.equal(
    (await call("/v1/vault", {}, { "x-slate-account": user.account }))
      .statusCode,
    403,
  );
  who.user.emailVerified = false;
  assert.equal((await call("/v1/session")).statusCode, 401);
});
test("Social sign-in uses fixed callbacks, a trusted Neon URL and HttpOnly cookies", async () => {
  const page = html(await call("/auth/login"));
  for (const provider of ["google", "github"]) {
    assert.match(page, new RegExp("continue with " + provider, "i"));
    const res = await call("/auth/social", { provider, email: "a@b.test", callbackURL: "https://evil.invalid" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(JSON.parse(res.body), {url: socialInit});
    const req = calls.at(-1)[1];
    assert.deepEqual(JSON.parse(req.body), {
      provider,
      callbackURL: origin + "/auth/callback",
      errorCallbackURL: origin + "/auth/callback",
      disableRedirect: true,
    });
    assert.ok(res.cookies[0].startsWith(challenge));
    assert.match(res.cookies[0], /HttpOnly; Secure; SameSite=Lax/);
  }
  assert.equal((await call("/auth/social", {provider:"other"})).statusCode, 400);
  assert.equal((await call("/auth/social", {provider:"google"}, {origin:"https://evil.invalid"})).statusCode, 403);
  assert.equal((await call("/auth/social")).statusCode, 405);
  try {
    socialUrl = "https://evil.invalid/neondb/auth/sign-in/social/init?token=fake";
    assert.equal((await call("/auth/social", {provider:"github",email:"a@b.test"})).statusCode, 503);
  } finally { socialUrl = socialInit; }
});

test("OAuth callback binds the challenge and redirects without leaking the verifier", async () => {
  const back = (query, cookies = [challenge]) => handler({
    rawPath: "/auth/callback", rawQueryString: query, cookies, headers: {},
    requestContext: {http:{method:"GET"}},
  });
  const key = "neon_auth_session_verifier=";
  for (const r of [
    await back(key + "ok", []), await back("error=access_denied"),
    await back(key + "ok&" + key + "no"), await back(key + "expired"),
    await back(key + "unverified"), await back(key + "different-id"),
    await back(key + "wrong-email"),
  ]) {
    assert.equal(r.statusCode, 303);
    assert.equal(r.headers.location, "/auth/login?error=oauth");
    assert.deepEqual(r.cookies, []);
  }
  const res = await back(key + "ok&next=https://evil.invalid", [challenge, "__Secure-neon-auth.session_token=prior"]);
  assert.equal(res.statusCode, 303);
  assert.equal(res.headers.location, "/");
  assert.equal(res.body, "");
  assert.match(res.cookies[0], /session_token=abc;.*HttpOnly; Secure; SameSite=Lax/);
  const exchange = calls.find(([url]) => url.includes(key + "ok"));
  assert.equal(new Headers(exchange[1].headers).get("cookie"), challenge);
  assert.equal(new URL(exchange[0]).searchParams.get("disableCookieCache"), "true");
});
test("Signed transfers enforce proof, size, conditional writes and stale revisions", async () => {
  const token = "B".repeat(43),
    event = { headers: { "x-slate-token": token } };
  const checksum = createHash("sha256").update("A".repeat(80)).digest("base64");
  const args = {
    id: "A".repeat(43),
    action: "write",
    checksum,
    size: 80,
    revision: 0,
  };
  let obj = null;
  const mock = {
    send: async (c) => {
      if (c.input.MaxKeys) return { KeyCount: 0 };
      if (obj) return obj;
      throw { $metadata: { httpStatusCode: 404 } };
    },
  };
  const write = await vault(event, "one", args, mock, (c, cmd, opt) =>
    sign(cmd, opt),
  );
  async function sign(cmd, opt) {
    const { S3Client } = await import("@aws-sdk/client-s3");
    const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
    return getSignedUrl(
      new S3Client({ requestChecksumCalculation: "WHEN_REQUIRED" }),
      cmd,
      opt,
    );
  }
  assert.equal(write.statusCode, 201);
  const url = new URL(JSON.parse(write.body).url);
  assert.equal(url.searchParams.get("x-amz-checksum-sha256"), checksum);
  assert.equal(url.searchParams.get("X-Amz-Expires"), "90");
  obj = {
    Metadata: {
      revision: "1",
      proof: createHash("sha256").update(token).digest("hex"),
    },
    ETag: '"version1"',
  };
  assert.equal((await vault(event, "one", args, mock)).statusCode, 409);
  assert.equal(
    (await vault(event, "one", { ...args, size: 18000000 }, mock)).statusCode,
    400,
  );
  assert.equal(
    (
      await vault(
        { headers: { "x-slate-token": "C".repeat(43) } },
        "one",
        args,
        mock,
      )
    ).statusCode,
    403,
  );
  const update = await vault(
    event,
    "one",
    { ...args, revision: 1 },
    mock,
    (c, cmd, opt) => sign(cmd, opt),
  );
  assert.equal(JSON.parse(update.body).condition["If-Match"], obj.ETag);
});
test.skipIf(next)("Mobile login opens the account's chat app", async () => {
  // Account data comes from in-memory storage: the page never reaches AWS.
  useClients({ s3: fakeS3(), vectors: fakeVectors(), sign: fakeSign("https://kettle-test-only.s3.ap-southeast-2.amazonaws.com") });
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  try {
    const p = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
    });
    p.setDefaultTimeout(5000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    let connected = false;
    await p.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/v1/notes-key") return route.fulfill({status:503,json:{}});
      if (url.pathname === "/auth/verify") connected = true;
      const dates = { createdAt: new Date(), updatedAt: new Date() };
      who = connected
        ? {
            user: {
              id: "one",
              email: "a@b.test",
              emailVerified: true,
              ...dates,
            },
            session: {
              id: "s",
              userId: "one",
              expiresAt: new Date(Date.now() + 3600000),
              ...dates,
            },
          }
        : null;
      const response = await handler({
        rawPath: url.pathname,
        requestContext: { http: { method: req.method() } },
        headers: req.headers(),
        cookies: connected ? [sessionCookie] : [],
        body: req.postData(),
      });
      const headers = { ...response.headers };
      delete headers["content-encoding"];
      await route.fulfill({
        status: response.statusCode,
        headers,
        body: response.isBase64Encoded ? html(response) : response.body,
      });
    });
    await p.goto(origin);

    await p.getByLabel("Email address").fill("unlisted@example.test");
    await p.getByText("Continue with Google").click();
    await p.getByRole("status").filter({hasText:"approved accounts"}).waitFor();
    await p.getByLabel("Email address").fill("a@b.test");
    await p.getByText("Send code").click();
    await p.getByLabel("Verification code").fill("123456");
    await p.getByText("Continue", { exact: true }).click();
    // The chat-first app: a composer for Claude, and the sidebar in a drawer.
    await p.getByRole("textbox", { name: "Message" }).waitFor();
    await p.getByRole("button", { name: "Open menu" }).click();
    await p.getByRole("navigation", { name: "Learnbetter" }).waitFor();
    // Claude is the only AI provider: no other provider or key field is offered.
    assert.doesNotMatch(
      await p.locator("body").innerText(),
      /ChatGPT|OpenAI|API key|Ollama|pairing token|port 1143|bridge|ACP|Built-in/i,
    );
    assert.equal(await p.locator('[aria-label="Chat provider"], input[type="password"]').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
test("Encrypted browser sync round trip with simulated storage", async () => {
  const { build } = await import("esbuild");
  const { outputFiles } = await build({
    stdin: {
      contents: `
 import {runSync} from './sync/engine'
 import {generateSecret} from './sync/crypto'
 import {accountFetch} from './account'
 window.roundTrip=async()=>{
 const secret=generateSecret(),endpoint=location.origin,fetcher=accountFetch
 const files={'my private note.md':'synthetic note text'}
 const first=await runSync({secret,endpoint,fetcher,files,create:true})
 const second=await runSync({secret,endpoint,fetcher,files:{}})
 return [first.state.revision,second.files]
 }`,
      resolveDir: process.cwd() + "/../..",
    },
    bundle: true,
    platform: "browser",
    write: false,
  });
  const { chromium } = await import("playwright-core");
  const b = await chromium.launch({
    executablePath: await (
      await import("@sparticuz/chromium")
    ).default.executablePath(),
    args: ["--no-sandbox"],
  });
  let obj = null,
    blob = "";
  const account = "a".repeat(64);
  const client = {
    send: async (cmd) => {
      if (cmd.input.MaxKeys) return { KeyCount: 0 };
      if (!obj) throw { $metadata: { httpStatusCode: 404 } };
      return obj;
    },
  };
  let grant;
  try {
    const page = await b.newPage();
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.hostname === "test.invalid" && url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body:
            '<meta name="slate-account" content="' +
            account +
            '"><meta name="kettle-s3" content="https://bucket.invalid">',
        });
      if (url.pathname === "/v1/vault") {
        assert.equal(req.headers()["x-slate-account"], account);
        const response = await vault(
          { headers: req.headers() },
          account,
          req.postDataJSON(),
          client,
          async (c, cmd) => {
            grant = cmd.input;
            return "https://bucket.invalid/v1/test?X-Amz-SignedHeaders=content-length%3Bif-none-match";
          },
        );
        return route.fulfill({
          status: response.statusCode,
          headers: response.headers,
          body: response.body,
        });
      }
      assert.equal(url.hostname, "bucket.invalid");
      assert.equal(req.headers()["x-slate-token"], undefined);
      const headers = {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "if-match, if-none-match, content-type",
        "Access-Control-Allow-Methods": "GET, PUT",
      };
      if (req.method() === "PUT") {
        blob = req.postData();
        assert(!blob.includes("synthetic note text"));
        assert.equal(grant.ContentLength, blob.length);
        assert.equal(
          createHash("sha256").update(blob).digest("base64"),
          grant.ChecksumSHA256,
        );
        obj = { Metadata: grant.Metadata, ETag: '"etag"' };
      }
      return route.fulfill({
        headers,
        status: 200,
        body: req.method() === "GET" ? blob : "",
      });
    });
    await page.goto(origin);
    await page.addScriptTag({ content: outputFiles[0].text });
    assert.deepEqual(await page.evaluate(() => window.roundTrip()), [
      1,
      { "my private note.md": "synthetic note text" },
    ]);
  } finally {
    await b.close();
  }
});

test("Unconfigured deployments never expose a vault or accept credentials", async () => {
  const saved = process.env.NEON_AUTH_URL;
  try {
    delete process.env.NEON_AUTH_URL;
    assert.equal((await call("/health")).statusCode, 200);
    for (const route of ["/", "/auth/login", "/v1/session", "/v1/vault", "/auth/code"])
      assert.equal((await call(route, ["/auth/code", "/v1/vault"].includes(route) ? {} : undefined)).statusCode, 503);
  } finally {
    process.env.NEON_AUTH_URL = saved;
  }
});

test("A site password guards every page and API before sign-in", async () => {
  const password = "correct-horse-battery-01";
  const basic = (pair) => ({ authorization: "Basic " + Buffer.from(pair).toString("base64") });
  process.env.SITE_PASSWORD_HASH = createHash("sha256").update(password).digest("hex");
  try {
    for (const login of [{}, basic("me:wrong"), basic(password), basic("me:"), { authorization: "Bearer " + password }, { authorization: "Basic !" }])
      for (const route of ["/", "/auth/login", "/v1/session", "/auth/callback"]) {
        const r = await call(route, undefined, login);
        assert.equal(r.statusCode, 401);
        assert.match(r.headers["www-authenticate"], /^Basic /);
      }
    assert.equal((await call("/v2/graph", {}, {})).headers["www-authenticate"]?.slice(0, 5), "Basic");
    assert.equal((await call("/auth/login", undefined, basic("anyone:" + password), [])).statusCode, 200);
    // The password doesn't replace signing in.
    const signedOut = await call("/v1/session", undefined, basic("me:" + password), []);
    assert.equal(signedOut.statusCode, 401);
    assert.equal(signedOut.headers["www-authenticate"], undefined);
    assert.equal((await call("/health")).statusCode, 200);
  } finally {
    delete process.env.SITE_PASSWORD_HASH;
  }
});

test("First sign-ins converge on one private key per account", async () => {
  const keys = new Map();
  const client = {
    async send({input}) {
      assert.match(input.Key, /^v1\/account-keys\/[a-f0-9]{64}$/);
      if(input.Body) {
        assert.equal(input.IfNoneMatch, "*");
        assert.equal(input.ServerSideEncryption, "AES256");
        if(keys.has(input.Key)) throw {$metadata: {httpStatusCode:412}};
        keys.set(input.Key, input.Body);
        return {};
      }
      if(!keys.has(input.Key)) throw {name:"NoSuchKey"};
      return {Body:{transformToString:async()=>keys.get(input.Key)}};
    }
  };
  const id="a".repeat(64), other="b".repeat(64);
  const [one,two] = await Promise.all([accountKey(id,client),accountKey(id,client)]);
  assert.equal(one,two);
  assert.equal(one,await accountKey(id,client));
  assert.notEqual(one,await accountKey(other,client));
  assert.equal(keys.size,2);
  await assert.rejects(accountKey("../",client));
  keys.set("v1/account-keys/"+id,"damaged");
  await assert.rejects(accountKey(id,client));
  assert.equal(keys.get("v1/account-keys/"+id),"damaged");
});
