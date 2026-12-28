// Connecting the desktop app to an account: the code, the token, what a token
// opens and what it doesn't, and how it ends. Requests go through proxy.ts and the
// routes, as from the app's own server. Neon and AWS are stand-ins.
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { connectedUrl, connectPath, ConnectRequest, DesktopLink, STORAGE, TokenAnswer } from "../../lib/schema/desktop-link";
import { createDesktopAccess } from "../../lib/server/desktop-access";
import { fakeS3, fakeVectors } from "../../lib/server/fakes";
import { services, useClients } from "../../lib/server/services";
import { fetchApp } from "./lambda";

const { assumed } = vi.hoisted(() => ({ assumed: vi.fn() }));
vi.mock("@aws-sdk/client-sts", async (real) => ({ ...(await real<object>()), STSClient: class { send = assumed; } }));

const sum = (text: string) => createHash("sha256").update(text).digest("hex");
const origin = "https://notes.test";
const [email, account, bucket] = ["ada@example.com", sum("kettle:ada"), "kettle-test-only"];
const session = "__Secure-neon-auth.session_token=";
const verifier = "v".repeat(43);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const asked = { port: 49152, state: "s".repeat(22), challenge, name: "ada-laptop" };
let s3: ReturnType<typeof fakeS3>;

const send = async (path: string, body?: object, headers: Record<string, string> = {}) => {
  const response = await fetchApp(new Request(origin + path, { method: body ? "POST" : "GET", headers: { host: "notes.test", origin, ...headers }, body: body && JSON.stringify(body) }));
  return { status: response.status, body: response.headers.get("content-type")?.includes("json") ? await response.json() : undefined, cookies: response.headers.getSetCookie(), location: response.headers.get("location") };
};
/** As the page in the browser asks, and as the app does. */
const browser = (path: string, body?: object, as = account) => send(path, body, { cookie: session + "ada", "x-slate-account": as });
const app = (token: string, path: string, body?: object) => send(path, body, { "x-learnbetter-desktop": token, "x-slate-account": account });
const connect = async (more: object = {}) => (await browser("/auth/desktop/connect", { ...asked, ...more })).body.code as string;
const exchange = (code: string, secret = verifier) => send("/auth/desktop/token", { code, verifier: secret });
const token = async (more?: object) => (await exchange(await connect(more))).body.token as string;
const computers = async () => (await browser("/v2/desktop-link", { action: "list" })).body.computers;
const again = { error: "This sign-in is no longer valid. Start again in the app." };

beforeEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  for (const [name, value] of Object.entries({
    APP_ORIGIN: origin,
    NEON_AUTH_URL: "https://auth.test/neondb/auth",
    ALLOWED_ACCOUNTS: sum(email) + ":" + account,
    VAULT_BUCKET: bucket,
    VECTOR_BUCKET: "kettle-test-vectors",
    AWS_REGION: "ap-southeast-2",
    DESKTOP_ROLE_ARN: "arn:aws:iam::123456789012:role/desktop",
  }))
    vi.stubEnv(name, value);
  s3 = fakeS3();
  useClients({ s3: s3 as any, vectors: fakeVectors() as any, ai: {} as any, enqueue: vi.fn() });
  assumed.mockReset().mockResolvedValue({ Credentials: { AccessKeyId: "ASIA-test", SecretAccessKey: "secret-test", SessionToken: "session-test", Expiration: new Date("2026-12-29T10:15:00Z") } });
  vi.stubGlobal("fetch", async (url: string, init: any) => {
    const { pathname, searchParams } = new URL(url);
    const user = { id: "ada", email, name: "Ada", emailVerified: true };
    if (pathname.endsWith("/sign-in/social")) return Response.json({ url: "https://auth.test/neondb/auth/sign-in/social/init?token=t" }, { headers: { "set-cookie": "__Secure-neon-auth.session_challenge=c; Path=/; Secure" } });
    if (searchParams.has("neon_auth_session_verifier")) return Response.json({ user: { ...user, ...(searchParams.get("neon_auth_session_verifier") === "eve" && { id: "eve" }) } }, { headers: { "set-cookie": session + "ada; Path=/; Secure" } });
    if (pathname.endsWith("/get-session")) return Response.json(new Headers(init.headers).get("cookie")?.includes(session + "ada") ? { user, session: { id: "s" } } : null);
    throw Error("Unexpected request to " + url);
  });
});

test("a click in the browser gives a code, and the app gets a token for it that signs it in", async () => {
  const code = await connect();
  const { status, body } = await exchange(code);
  expect(status).toBe(200);
  expect(TokenAnswer.parse(body)).toEqual({ token: body.token, account, email, name: "Ada" });
  expect((await app(body.token, "/v1/session")).body).toEqual({ account, email, signedIn: true });
  expect((await app(body.token, "/v2/chats", {})).body).toMatchObject({ chats: [] });
  // Nothing that is stored lets anybody in, or could be exchanged again.
  const stored = [...s3.objects].map(([key, { body }]) => key + body).join("\n");
  for (const secret of [code, verifier, body.token]) expect(stored).not.toContain(secret);
  expect([...s3.objects.keys()].filter((key) => key.includes("desktop"))).toEqual(["v2/desktop-tokens/" + sum(body.token), `v2/${account}/desktops.json`]);
});

describe("a code", () => {
  test("works once, also when it is tried twice at the same moment", async () => {
    const code = await connect();
    const tries = await Promise.all([exchange(code), exchange(code), exchange(code)]);
    expect(tries.map((t) => t.status).sort()).toEqual([200, 400, 400]);
    expect(await exchange(code)).toMatchObject({ status: 400, body: again });
    expect(await computers()).toHaveLength(1);
  });
  test("works only with the secret it was made for, and a wrong one uses it up", async () => {
    const code = await connect();
    expect(await exchange(code, "w".repeat(43))).toMatchObject({ status: 400, body: again });
    expect((await exchange(code)).status).toBe(400);
    expect(await computers()).toEqual([]);
  });
  test("works for two minutes", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [soon, late] = [await connect(), await connect()];
    vi.setSystemTime(Date.now() + 119_000);
    expect((await exchange(soon)).status).toBe(200);
    vi.setSystemTime(Date.now() + 2_000);
    expect((await exchange(late)).status).toBe(400);
  });
  test("is no use to an account that is taken off the list meanwhile", async () => {
    const code = await connect();
    vi.stubEnv("ALLOWED_ACCOUNTS", sum("eve@example.com") + ":" + sum("kettle:eve"));
    expect((await exchange(code)).status).toBe(400);
  });
  test("is checked without a word about what is wrong", async () => {
    for (const body of [{}, { code: "../x", verifier }, { code: "c".repeat(43), verifier }, { code: ["c"], verifier }, { code: "c".repeat(43) }]) expect(await send("/auth/desktop/token", body)).toMatchObject({ status: 400, body: again });
    expect((await send("/auth/desktop/token", { code: "c".repeat(5000) })).status).toBe(413);
    // The app says where it belongs, and no other site can.
    expect((await send("/auth/desktop/token", {}, { origin: "https://evil.test" })).status).toBe(403);
  });
  test("is given only to someone signed in, for the account the page showed", async () => {
    expect((await send("/auth/desktop/connect", asked, { "x-slate-account": account })).status).toBe(401);
    expect((await browser("/auth/desktop/connect", asked, sum("another"))).status).toBe(403);
    expect((await send("/auth/desktop/connect", asked, { cookie: session + "ada", "x-slate-account": account, origin: "https://evil.test" })).status).toBe(403);
    expect((await browser("/auth/desktop/connect", { ...asked, challenge: "short" })).status).toBe(400);
  });
});

describe("a token", () => {
  test("ends at once when the computer is removed, and only that one", async () => {
    const [one, two] = [await token({ name: "one" }), await token({ name: "two" })];
    const [first] = await computers();
    expect((await app(two, "/v2/desktop-link", { action: "list" })).body.computers).toEqual([
      { id: expect.any(String), name: "one", created: expect.any(String) },
      { id: expect.any(String), name: "two", created: expect.any(String), current: true },
    ]);
    expect((await browser("/v2/desktop-link", { action: "remove", id: first.id })).body).toEqual({ removed: true });
    expect((await app(one, "/v1/session")).status).toBe(401);
    expect((await app(two, "/v1/session")).status).toBe(200);
    expect((await browser("/v2/desktop-link", { action: "remove", id: first.id })).body).toEqual({ removed: false });
    // Its record alone, were it left behind, opens nothing.
    s3.upload("v2/desktop-tokens/" + sum(one), JSON.stringify({ account, id: first.id }));
    expect((await app(one, "/v1/session")).status).toBe(401);
  });
  test("ends when the app signs out", async () => {
    const [one, two] = [await token(), await token()];
    expect((await app(one, "/auth/logout", {})).body).toEqual({ location: origin + "/auth/login" });
    expect((await app(one, "/v1/session")).status).toBe(401);
    expect((await app(two, "/v1/session")).status).toBe(200);
  });
  test("counts only while the account is on the list, with the same address", async () => {
    const it = await token();
    vi.stubEnv("ALLOWED_ACCOUNTS", sum("new@example.com") + ":" + account);
    expect((await app(it, "/v1/session")).status).toBe(403);
    vi.stubEnv("ALLOWED_ACCOUNTS", "");
    expect((await app(it, "/v1/session")).status).toBe(403);
  });
  test("is all that counts where one is shown", async () => {
    for (const bad of ["", "lbd_", "lbd_" + "x".repeat(43), "fil_" + "x".repeat(43), "../" + account]) expect((await send("/v1/session", undefined, { cookie: session + "ada", "x-learnbetter-desktop": bad })).status, bad).toBe(401);
    expect((await send("/v2/chats", {}, { "x-learnbetter-desktop": await token(), "x-slate-account": sum("another") })).status).toBe(403);
  });
  test("can't connect another computer", async () => {
    expect((await app(await token(), "/auth/desktop/connect", asked)).status).toBe(403);
    expect(await computers()).toHaveLength(1);
  });
  test("there are twenty at most", async () => {
    const waiting = await connect();
    for (let i = 0; i < 20; i++) await token({ name: "n" + i });
    expect((await browser("/auth/desktop/connect", asked)).body.error).toMatch(/as many computers/);
    expect((await exchange(waiting)).body.error).toMatch(/as many computers/);
    expect([...s3.objects.keys()].filter((key) => key.startsWith("v2/desktop-tokens/"))).toHaveLength(20);
  });
  test("computers that connect at the same moment are all there", async () => {
    const codes = await Promise.all(["a", "b", "c"].map((name) => connect({ name })));
    await Promise.all(codes.map((code) => exchange(code)));
    expect((await computers()).map((c: any) => c.name).sort()).toEqual(["a", "b", "c"]);
  });
});

describe("the account's storage", () => {
  const open = { action: "open", storage: STORAGE };
  test("is opened for the app, for that account and a quarter of an hour", async () => {
    vi.stubEnv("OPENROUTER_API_KEY", "test-only");
    vi.stubEnv("INTERACTIVE_URL", "https://pages.test/interactive.html");
    const it = await token();
    const { status, body } = await app(it, "/v2/desktop-link", open);
    expect(status).toBe(200);
    expect(DesktopLink.parse(body)).toEqual(body);
    expect(body).toEqual({
      ...{ account, email, name: "Ada", voice: "", models: true, interactive: "https://pages.test/interactive.html", region: "ap-southeast-2", bucket, vectorBucket: "kettle-test-vectors" },
      credentials: { accessKeyId: "ASIA-test", secretAccessKey: "secret-test", sessionToken: "session-test", expiration: "2026-12-29T10:15:00.000Z" },
    });
    const { input } = assumed.mock.calls[0][0];
    expect(input).toMatchObject({ RoleArn: "arn:aws:iam::123456789012:role/desktop", DurationSeconds: 900, RoleSessionName: "desktop-" + (await computers())[0].id });
    expect(input.RoleSessionName).toMatch(/^[\w+=,.@-]{2,64}$/);
    expect(input.Policy).toContain(`arn:aws:s3:::${bucket}/v2/${account}/*`);
  });
  test("is never opened for a page, or for an app that knows another format", async () => {
    expect((await browser("/v2/desktop-link", open)).status).toBe(403);
    const it = await token();
    for (const storage of [STORAGE + 1, STORAGE - 1, String(STORAGE), undefined]) expect(await app(it, "/v2/desktop-link", { ...open, storage })).toMatchObject({ status: 409, body: { error: expect.stringContaining("Update Learnbetter"), update: true } });
    expect((await app(it, "/v2/desktop-link", {})).status).toBe(400);
    expect(assumed).not.toHaveBeenCalled();
  });
  test("a refusal by AWS says nothing of it to the person", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    assumed.mockRejectedValue(Object.assign(Error("arn:aws:iam::123456789012 is not authorized"), { name: "AccessDenied" }));
    const { status, body } = await app(await token(), "/v2/desktop-link", open);
    expect([status, JSON.stringify(body)]).toEqual([503, expect.not.stringContaining("arn:")]);
    vi.stubEnv("DESKTOP_ROLE_ARN", "");
    expect((await app(await token(), "/v2/desktop-link", open)).status).toBe(503);
    log.mockRestore();
  });
});

describe("what the page is opened with", () => {
  test("is a port of this computer, and nothing that leads elsewhere", () => {
    const read = (more: object) => ConnectRequest.safeParse({ ...asked, port: "49152", ...more }).data;
    expect(read({})).toEqual(asked);
    for (const port of ["80", "0", "-1", "65536", "49152.5", "49152@evil.test", "evil.test", "", undefined, ["1", "2"]]) expect(read({ port }), String(port)).toBeUndefined();
    for (const state of ["", "short", "a b".repeat(9), "s".repeat(129), "&next=https://evil.test"]) expect(read({ state }), state).toBeUndefined();
    for (const challenge of ["", "c".repeat(42), "c".repeat(44), "=".repeat(43)]) expect(read({ challenge }), challenge).toBeUndefined();
    const url = new URL(connectedUrl(asked, "c".repeat(43)));
    expect([url.origin, url.pathname, Object.fromEntries(url.searchParams)]).toEqual(["http://127.0.0.1:49152", "/connected", { code: "c".repeat(43), state: asked.state }]);
  });
  test("names the computer on one line, without what turns text around", () => {
    const name = (name?: unknown) => ConnectRequest.parse({ ...asked, name }).name;
    expect(name("  Ada’s\n\tLaptop ")).toBe("Ada’s Laptop");
    expect(name("a\u202Egnp.exe\u200B")).toBe("a gnp.exe");
    expect(name("x".repeat(500))).toHaveLength(64);
    expect(name("x".repeat(63) + "😀")).toBe("x".repeat(63) + "\uFFFD");
    for (const none of [undefined, "", " \u200B "]) expect(name(none)).toBe("Unnamed computer");
  });
});

describe("signing in on the way", () => {
  const cookie = (cookies: string[]) => cookies.find((c) => c.startsWith("__Host-learnbetter-connect="));
  const back = (waits: string, query = "neon_auth_session_verifier=ok") => send("/auth/callback?" + query, undefined, { cookie: "__Secure-neon-auth.session_challenge=c; " + waits });
  const start = (body: object = {}, headers = {}) => send("/auth/social", { provider: "google", ...body }, headers);

  test("with Google or GitHub, one comes back to connect the app", async () => {
    const waits = cookie((await start({ connect: asked })).cookies)!;
    expect(waits).toMatch(/; Path=\/; Max-Age=600; Secure; HttpOnly; SameSite=Lax$/);
    const { location, cookies } = await back(waits.split(";")[0]);
    expect(location).toBe(connectPath(asked));
    expect(cookies.some((c) => c.startsWith(session + "ada"))).toBe(true);
    expect(cookie(cookies)).toContain("Max-Age=0");
    // Also when it didn't work, to try again.
    for (const [query, why] of [["error=access_denied", "oauth"], ["neon_auth_session_verifier=eve", "unlisted"]]) {
      const failed = await back(waits.split(";")[0], query);
      expect(failed.location).toBe(connectPath(asked) + "&error=" + why);
      expect(failed.cookies).toEqual([expect.stringContaining("Max-Age=0")]);
    }
  });
  test("nothing else that is asked for or kept leads anywhere", async () => {
    expect(cookie((await start({ connect: { ...asked, port: "80" } })).cookies)).toBeUndefined();
    expect(cookie((await start({ connect: "https://evil.test" })).cookies)).toBeUndefined();
    for (const value of ["https://evil.test", "", "port=1&state=x", new URLSearchParams({ ...asked, port: "1@evil.test" })]) expect((await back("__Host-learnbetter-connect=" + value)).location).toBe("/");
    // One who began to connect and then signs in for the app itself goes there.
    expect(cookie((await start({}, { cookie: "__Host-learnbetter-connect=" + connectPath(asked).split("?")[1] })).cookies)).toContain("Max-Age=0");
  });
});

test("another account's computers are its own", async () => {
  const mine = await token();
  const access = createDesktopAccess({ s3: services().s3, bucket });
  const [own] = await access.list(account);
  expect(await access.remove(sum("another"), own.id)).toBe(false);
  expect((await app(mine, "/v1/session")).status).toBe(200);
});
