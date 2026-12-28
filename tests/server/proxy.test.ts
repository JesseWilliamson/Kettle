import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { beforeAll, expect, test, vi } from "vitest";
import { proxy } from "../../proxy";

const root = join(import.meta.dirname, "../..");
const origin = "https://notes.test";
const ask = (path: string, init: { method?: string; headers?: Record<string, string> } = {}) =>
  proxy(new NextRequest(origin + path, { ...init, headers: { host: "notes.test", ...init.headers } }));
const policy = (path: string) => ask(path).headers.get("content-security-policy") ?? "";

beforeAll(() => {
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("NEON_AUTH_URL", "https://auth.test");
});

test("whatever could be answered with a page carries the page's policy", () => {
  for (const path of ["/", "/graph", "/c/x.js", "/anything.html", "/graph/a.png", "/icon.svg/x.html", "/images/x.html", "/notes-sw.js.html", "/auth/login", "/auth/desktop", "/auth/desktop/token", "/_next/x.js", "/_next/image", "/v2/nothing.json", "/v2/nothing", "/auth/x.html", "/s3/x.css"]) {
    expect(policy(path), path).toContain("default-src 'none'");
    expect(policy(path), path).toContain("frame-ancestors 'none'");
    expect(policy(path), path).toMatch(/'nonce-[^']+'/);
    expect(ask(path).headers.get("x-frame-options"), path).toBe("DENY");
  }
  expect(policy("/")).not.toBe(policy("/"));
});

test("static files are the ones that exist, and can't be framed either", () => {
  const names = readdirSync(join(root, "public"), { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(join(root, "public").length));
  for (const path of [...names, "/icon.svg", "/_next/static/chunks/a.js"]) {
    expect(policy(path), path).not.toContain("default-src");
    expect(policy(path), path).toContain("frame-ancestors 'none'");
    expect(ask(path).headers.has("cache-control"), path).toBe(false);
  }
});

test("a file-like address is no way around the password, the host or the origin", () => {
  vi.stubEnv("SITE_PASSWORD_HASH", "0".repeat(64));
  for (const path of ["/x.js", "/icon.svg", "/_next/static/a.js"]) expect(ask(path).status, path).toBe(401);
  vi.stubEnv("SITE_PASSWORD_HASH", "");
  expect(ask("/x.js", { headers: { host: "evil.test" } }).status).toBe(403);
  expect(ask("/x.js", { method: "POST" }).status).toBe(403);
  expect(ask("/x.js", { headers: { origin: "https://evil.test" } }).status).toBe(403);
});

test("without sign-in configured, a file-like address is closed like any other", () => {
  vi.stubEnv("NEON_AUTH_URL", "");
  expect(ask("/x.js").status).toBe(503);
  for (const path of ["/v2/x.js", "/auth/desktop/token"]) expect(ask(path).headers.get("content-type"), path).toContain("json");
  for (const path of ["/auth/login", "/auth/desktop"]) expect(ask(path).headers.get("content-type"), path).toContain("html");
  vi.stubEnv("NEON_AUTH_URL", "https://auth.test");
});

test("the page may reach the speech service only where one is set up", () => {
  expect(policy("/")).toContain("connect-src 'self';");
  for (const name of ["ELEVENLABS_API_KEY", "ELEVENLABS_SECRET_ARN"]) {
    vi.stubEnv(name, "test-only");
    expect(policy("/")).toContain("connect-src 'self' wss://api.elevenlabs.io;");
    expect(policy("/"), "not even its name").not.toContain("test-only");
    vi.stubEnv(name, "");
  }
});

test("only a worker may run WebAssembly and fetch what judges speech, never the page", () => {
  for (const path of ["/", "/graph", "/v2/nothing", "/icon.svg", "/notes-sw.js"]) {
    expect(policy(path), path).not.toContain("wasm");
    expect(policy(path), path).not.toMatch(/huggingface|hf\.co/);
  }
  const chunk = policy("/_next/static/chunks/turbopack-worker-a.js");
  expect(chunk).toContain("script-src 'self' 'wasm-unsafe-eval';");
  expect(chunk).toContain("connect-src 'self' https://huggingface.co https://*.hf.co");
  expect(chunk).not.toMatch(/'unsafe-eval'|'unsafe-inline'|\*(?!\.hf\.co)/);
});

test("the interactive pages' domain serves their one page and nothing else, and the app never serves it", async () => {
  const loader = "/interactive.html";
  expect(ask(loader).status).toBe(404);
  expect(policy("/")).not.toContain("frame-src");
  vi.stubEnv("INTERACTIVE_URL", "https://pages.test" + loader);
  vi.stubEnv("SITE_DOMAIN", "site.test");
  vi.stubEnv("SITE_PASSWORD_HASH", "0".repeat(64));
  const on = (path: string, host = "pages.test", method = "GET") => ask(path, { method, headers: { host } });
  const page = on(loader);
  expect(page.status).toBe(200);
  expect(await page.text()).toContain("addEventListener");
  expect(page.headers.get("content-security-policy")).toContain("frame-ancestors https://site.test");
  expect(page.headers.get("content-security-policy")).toContain("sandbox allow-scripts");
  expect(page.headers.get("origin-agent-cluster")).toBe("?1");
  expect(page.headers.has("x-frame-options")).toBe(false);
  const embed = on("/embed.html");
  expect(embed.status).toBe(200);
  expect(embed.headers.get("content-security-policy")).toContain("frame-ancestors https://site.test");
  expect(embed.headers.get("content-security-policy")).not.toContain("unsafe");
  expect(ask("/embed.html").status).toBe(404);
  for (const path of ["/", "/health", "/graph", "/chat", "/mcp", "/v2/chats", "/auth/login", "/auth/registration", "/icon.svg", "/_next/static/chunks/a.js", loader + "/", "/interactive.html.js"]) {
    expect(on(path).status, path).toBe(404);
    expect(on(path).headers.has("set-cookie"), path).toBe(false);
  }
  expect(on(loader, "pages.test", "POST").status).toBe(404);
  for (const host of ["site.test", "www.site.test", "notes.test"]) expect(on(loader, host).status, host).toBe(404);
  vi.stubEnv("SITE_PASSWORD_HASH", "");
  expect(on("/", "site.test").headers.get("content-security-policy")).toContain("frame-src https://pages.test" + loader + " https://pages.test/embed.html;");
  vi.stubEnv("CHAT_ONLY", "1");
  expect(on(loader).status).toBe(404);
  vi.unstubAllEnvs();
});

test("messages are sent to the address that the chat function answers at", () => {
  const [, path] = /^ +CHAT_URL: !Sub '\$\{ChatUrl\.FunctionUrl\}(.*)'$/m.exec(readFileSync(join(root, "cloud/stack.yaml"), "utf8"))!;
  vi.stubEnv("CHAT_ONLY", "1");
  // A function's URL ends in a slash.
  expect(ask("/" + path, { method: "POST" }).status).toBe(200);
  expect(ask("/", { method: "POST" }).status).toBe(404);
  vi.unstubAllEnvs();
});
