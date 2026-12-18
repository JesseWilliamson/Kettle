import test from "node:test";
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
Object.assign(process.env, {
  VAULT_BUCKET: "kettle-test-only",
  AWS_REGION: "ap-southeast-2",
  NEON_AUTH_URL: "https://auth.example.invalid/neondb/auth",
  APP_ORIGIN: "https://test.invalid",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  AWS_EC2_METADATA_DISABLED: "true",
});
process.chdir("bundle");
const { handler, vault } = await import("./bundle/index.cjs");
const origin = process.env.APP_ORIGIN;
function call(path, body, headers = {}, cookies = []) {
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
const calls = [];
global.fetch = async (url, init) => {
  calls.push([String(url), init]);
  assert.equal(new URL(url).hostname, "auth.example.invalid");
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
test("Login and identity boundary", async () => {
  assert.match(html(await call("/")), /Send code/);
  assert.equal((await call("/v1/session")).statusCode, 401);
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
  const app = await call("/");
  assert(app.body.length < 6 * 1024 * 1024);
  assert(html(app).includes('slate-account" content="' + user.account + '"'));
  assert(
    html(app).includes(
      "connect-src 'self' https://kettle-test-only.s3.ap-southeast-2.amazonaws.com",
    ),
  );
  assert.equal(
    (await call("/auth/logout", {}, { "x-slate-account": user.account }))
      .statusCode,
    200,
  );
  who.user.id = "two";
  assert.equal(
    (await call("/v1/vault", {}, { "x-slate-account": user.account }))
      .statusCode,
    403,
  );
  who.user.emailVerified = false;
  assert.equal((await call("/v1/session")).statusCode, 401);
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
test("Mobile login opens account-scoped editor and Study", async () => {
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
        cookies: [],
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
    await p.screenshot({ path: "/tmp/kettle-signin.png" });
    await p.getByLabel("Email address").fill("a@b.test");
    await p.getByText("Send code").click();
    await p.getByLabel("Verification code").fill("123456");
    await p.getByText("Continue", { exact: true }).click();
    await p.locator(".phone-nav").getByRole("button", { name: "More" }).click();
    await p.getByRole("button", { name: "Study flashcards" }).click();
    await p.locator(".study-room").waitFor();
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
