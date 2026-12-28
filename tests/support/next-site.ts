// The Next app as the browser tests see it: the built server on a free port,
// signed in through a stand-in for Neon Auth. One server serves every worker;
// the API behind it is mocked in the browser (account.ts), so it holds no data.
import { spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { EMBED_HTML, EMBED_PATH, embedHeaders } from "../../lib/server/interactive/embed";
import { LOADER_HTML, LOADER_PATH, loaderHeaders } from "../../lib/server/interactive/loader";
import { account } from "./account";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const root = join(import.meta.dirname, "../..");
const user = { id: "test-user", email: "ada@example.com" };

async function listen(server: http.Server) {
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return (server.address() as AddressInfo).port;
}
export async function freePort() {
  const server = http.createServer();
  const port = await listen(server);
  await new Promise((r) => server.close(r));
  return port;
}
/** Waits until a server that was just started answers. */
export async function whenReady(origin: string, server: ChildProcess, ms = 20_000) {
  const until = Date.now() + ms;
  while (!(await fetch(origin + "/health").then((r) => r.ok, () => false))) {
    if (server.exitCode !== null || Date.now() > until) throw Error("The Next server didn't start.");
    await new Promise((r) => setTimeout(r, 50));
  }
}
/** Knows one signed-in session, and that one with the token "over" has run out. */
function neonAuth() {
  const at = new Date().toISOString();
  const session = {
    user: { ...user, name: "Ada", emailVerified: true, createdAt: at, updatedAt: at },
    session: { id: "s", userId: user.id, token: "t", createdAt: at, updatedAt: at, expiresAt: "2099-01-01T00:00:00.000Z" },
  };
  return http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(!req.url!.includes("get-session") ? {} : /session_token=over/.test(req.headers.cookie ?? "") ? null : session));
  });
}

/** Next also reads .env.local, in a build as in the built server, and what is
    set already wins, even when it's empty: no test may reach a paid service. */
export const noServices = { ELEVENLABS_API_KEY: "", ELEVENLABS_SECRET_ARN: "", OPENROUTER_API_KEY: "", OPENROUTER_SECRET_ARN: "" };

export async function startNext() {
  const server = join(root, ".next/standalone/server.js");
  if (!existsSync(server)) throw Error("Build the app first: npm run build");
  const auth = neonAuth();
  const port = await freePort();
  const origin = "http://127.0.0.1:" + port;
  // Interactive pages open on another site than the app's.
  const pages = http.createServer((req, res) => {
    if (req.url === LOADER_PATH) res.writeHead(200, loaderHeaders(origin)).end(LOADER_HTML);
    else if (req.url === EMBED_PATH) res.writeHead(200, embedHeaders(origin)).end(EMBED_HTML);
    else res.writeHead(404).end();
  });
  const child = spawn(process.execPath, [server], {
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      APP_ORIGIN: origin,
      CHAT_URL: origin + "/chat",
      INTERACTIVE_URL: "http://localhost:" + (await listen(pages)) + LOADER_PATH,
      NEON_AUTH_URL: "http://127.0.0.1:" + (await listen(auth)) + "/neondb/auth",
      ALLOWED_ACCOUNTS: sha256(user.email) + ":" + account,
      AWS_REGION: "ap-southeast-2",
      AWS_EC2_METADATA_DISABLED: "true",
      // A request that comes as a page closes can miss the mock: it finds no keys here.
      AWS_SHARED_CREDENTIALS_FILE: "/dev/null",
      AWS_CONFIG_FILE: "/dev/null",
      ...noServices,
    },
  });
  await whenReady(origin, child);
  return {
    origin,
    close: () => {
      child.kill();
      auth.close();
      pages.close();
    },
  };
}
