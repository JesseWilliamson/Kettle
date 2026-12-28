// The desktop app around the server: who reaches it, its keys, its window, and
// everything as one file. That it starts and ends is in desktop/tests.
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strFromU8, unzipSync, zipSync } from "fflate";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { openKeys } from "../../desktop/keys.mjs";
import { HEADER, leadsTo, permitted, trusted } from "../../desktop/window.mjs";
import { proxy } from "../../proxy";

const origin = "http://localhost:4000";
let folder: string;
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "learnbetter-desktop-"))));
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

describe("the server", () => {
  const ask = (path: string, headers: Record<string, string> = {}, method = "GET") => proxy(new NextRequest(origin + path, { method, headers: { host: "localhost:4000", ...headers } })).status;
  beforeEach(() => {
    for (const [name, value] of Object.entries({ DESKTOP_SITE: "1", LOCAL_SITE: "1", APP_ORIGIN: origin, CHAT_URL: origin + "/chat", LEARNBETTER_WINDOW: "right", SITE_DOMAIN: "", SITE_PASSWORD_HASH: "", CHAT_ONLY: "", INTERACTIVE_URL: "" })) vi.stubEnv(name, value);
  });
  test("answers nobody without the window's secret, whatever they ask", () => {
    for (const path of ["/", "/health", "/chat", "/mcp", "/s3/x", "/v1/session", "/v2/desktop/state", "/icon.svg", "/_next/static/a.js"]) {
      expect(ask(path), path).toBe(403);
      expect(ask(path, { [HEADER]: "wrong" }), path).toBe(403);
      expect(ask(path, { [HEADER]: "right" }), path).toBe(200);
    }
  });
  test("checks host and origin as well", () => {
    expect(ask("/", { [HEADER]: "right", host: "evil.example" })).toBe(403);
    expect(ask("/v2/notes", { [HEADER]: "right", origin: "http://localhost:4001" }, "POST")).toBe(403);
    expect(ask("/v2/notes", { [HEADER]: "right" }, "POST")).toBe(403);
    expect(ask("/v2/notes", { [HEADER]: "right", origin }, "POST")).toBe(200);
  });
  test("is closed when there is no secret", () => {
    vi.stubEnv("LEARNBETTER_WINDOW", "");
    expect(ask("/", { [HEADER]: "" })).toBe(403);
  });
});

describe("the window", () => {
  test("gives the secret to its own page's requests to its own server only", () => {
    const [page, inside] = [{ parent: null }, { parent: {} }];
    expect(trusted({ url: origin + "/v2/notes", frame: page }, origin)).toBe(true);
    // A worker has no frame.
    expect(trusted({ url: origin + "/_next/static/w.js" }, origin)).toBe(true);
    expect(trusted({ url: origin + "/v2/notes", frame: inside }, origin)).toBe(false);
    for (const url of ["http://localhost:4001/", "http://127.0.0.1:4000/", "https://localhost:4000/", "http://localhost:4000.evil.example/", "nonsense"]) expect(trusted({ url, frame: page }, origin), url).toBe(false);
  });
  test("stays with its own address, and sends others to the browser", () => {
    expect(leadsTo(origin + "/c/1", origin)).toBe("inside");
    for (const url of ["https://example.com/", "http://example.com/", "mailto:a@example.com"]) expect(leadsTo(url, origin), url).toBe("browser");
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "smb://x/y", "vscode://x", "https://me:pw@example.com/", ""]) expect(leadsTo(url, origin), url).toBe("nowhere");
  });
  test("may use the microphone, not the camera, and nobody else may", () => {
    expect(permitted("media", origin + "/", origin, ["audio"])).toBe(true);
    expect(permitted("media", origin + "/", origin, ["audio", "video"])).toBe(false);
    expect(permitted("media", "http://127.0.0.1:4001/", origin, ["audio"])).toBe(false);
    for (const what of ["geolocation", "notifications", "hid", "clipboard-read"]) expect(permitted(what, origin + "/", origin), what).toBe(false);
  });
});

describe("keys", () => {
  /** Electron's safeStorage on Linux: "available" also without a keychain, as it really says. */
  const storage = (keychain: boolean, backend = "gnome_libsecret") => ({
    getSelectedStorageBackend: () => backend,
    isAsyncEncryptionAvailable: async () => true,
    setUsePlainTextEncryption: vi.fn(),
    encryptStringAsync: async (text: string) => Buffer.from((keychain ? "v11" : "v10") + Buffer.from(text).toString("base64")),
    decryptStringAsync: async (locked: Buffer) => {
      if (locked.subarray(0, 3).toString() === "v11" && !keychain) throw Error("no");
      return { result: Buffer.from(locked.subarray(3).toString(), "base64").toString(), shouldReEncrypt: false };
    },
  });
  const at = (s: ReturnType<typeof storage>, platform: NodeJS.Platform = "linux") => openKeys({ file: join(folder, "keys.json"), storage: s, platform });
  const file = () => readFileSync(join(folder, "keys.json"), "utf8");

  test("are locked, for this person alone, and come back", async () => {
    const keys = at(storage(true));
    expect(await keys.keychain()).toEqual({ secure: true, name: "GNOME Keyring" });
    await keys.keep({ a: "sk-1" }, false);
    expect(file()).not.toContain("sk-1");
    expect(statSync(join(folder, "keys.json")).mode & 0o777).toBe(0o600);
    expect(await at(storage(true)).read()).toEqual({ a: "sk-1" });
    await keys.keep({}, false);
    expect(existsSync(join(folder, "keys.json"))).toBe(false);
  });
  test("aren't stored weakly unless the person agreed, though Electron says it is fine", async () => {
    for (const s of [storage(false), storage(false, "basic_text")]) {
      const keys = at(s);
      expect((await keys.keychain()).secure).toBe(false);
      await expect(keys.keep({ a: "sk-1" }, false)).rejects.toThrow("no keychain");
      expect(existsSync(join(folder, "keys.json"))).toBe(false);
    }
    const keys = at(storage(false));
    await keys.keep({ a: "sk-1", b: "sk-2" }, true);
    expect(JSON.parse(file()).weak).toBe(true);
    // Removing one doesn't ask again.
    await keys.keep({ a: "sk-1" }, false);
    expect(await keys.read()).toEqual({ a: "sk-1" });
  });
  test("that can't be unlocked are none, and the app goes on", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await at(storage(true)).keep({ a: "sk-1" }, false);
    expect(await at(storage(false)).read()).toEqual({});
    expect(JSON.stringify(log.mock.calls)).not.toContain("sk-1");
    log.mockRestore();
  });
  test("go into the keychain of a Mac or Windows", async () => {
    expect(await at(storage(false, ""), "darwin").keychain()).toEqual({ secure: true, name: "Keychain" });
    expect((await at(storage(false, ""), "win32").keychain()).secure).toBe(true);
  });
});

describe("everything as one file", () => {
  test("goes out, can be read by others, and comes back as it was", async () => {
    vi.stubEnv("LEARNBETTER_DEV_DATA", folder);
    vi.stubEnv("PORT", "4000");
    const { setHost } = await import("../../lib/server/desktop/host");
    setHost({ folder, version: "1", keychain: { secure: true, name: "" }, keys: { k: "sk-secret" }, keep: async () => {} });
    const { fakeS3, fakeVectors, fakeSign } = await import("../../lib/server/fakes");
    const { sha256 } = await import("../../lib/server/auth");
    const [bucket, vectors, save] = [fakeS3(), fakeVectors(), vi.fn()];
    Object.assign(process.env, { VAULT_BUCKET: "b", VECTOR_BUCKET: "kettle-test-vectors", AWS_REGION: "x" });
    (globalThis as any).learnbetterDev = { bucket, vectors, save };
    const { useClients } = await import("../../lib/server/services");
    const services = useClients({ s3: bucket as any, vectors: vectors as any, sign: fakeSign("") as any, ai: {} as any, enqueue: async () => {} });
    const account = sha256("fillament-dev");
    await services.importSource(account, "Primes: a/b?.md", "# Primes\n\nThere are many.");
    const chat = await services.chats.create(account, "What is π?");
    await services.chats.append(account, chat.id, { role: "user", text: "Tell me" });
    vectors.indexes.set("i", { config: { dimension: 1 }, vectors: new Map([["v", { key: "v", data: { float32: [1] } }]]) });
    const { exported, imported } = await import("../../lib/server/desktop/archive");
    const file = await exported();
    const inside = unzipSync(file);
    expect(Object.keys(inside).filter((n) => n.endsWith(".md")).every((n) => /^(notes|chats)\/[^/]+\.md$/.test(n))).toBe(true);
    expect(strFromU8(inside["chats/What is π.md"])).toContain("Tell me");
    expect(Object.entries(inside).some(([n, b]) => n.startsWith("notes/") && strFromU8(b).includes("There are many."))).toBe(true);
    expect(Buffer.from(file).toString("latin1") + Object.values(inside).map((b) => strFromU8(b)).join()).not.toContain("sk-secret");

    const was = structuredClone([...bucket.objects].map(([k, v]) => [k, v.body.toString("base64"), v.etag]));
    bucket.objects.clear();
    vectors.indexes.clear();
    bucket.upload("v2/other", "new");
    imported(file);
    expect([...bucket.objects].map(([k, v]) => [k, v.body.toString("base64"), v.etag])).toEqual(was);
    expect(vectors.indexes.get("i")!.vectors.get("v")).toEqual({ key: "v", data: { float32: [1] } });
    expect((await services.chats.get(account, chat.id))!.messages[0].text).toBe("Tell me");
    expect(save).toHaveBeenLastCalledWith(true);

    // Whatever is wrong with a file, nothing is changed.
    const { ["data/0"]: _, ...short } = inside;
    const newer = { ...inside, "data/contents.json": Buffer.from(strFromU8(inside["data/contents.json"]).replace('"version":1', '"version":2')) };
    for (const [bad, said] of [[Buffer.from("no zip"), "isn’t a file"], [zipSync({ "a.txt": Buffer.from("a") }), "isn’t a file"], [zipSync(short), "missing"], [zipSync(newer), "newer version"]] as const) expect(() => imported(bad)).toThrow(said);
    expect(bucket.objects.size).toBe(was.length);
    delete (globalThis as any).learnbetterDev;
  });
});
