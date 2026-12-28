// The Next app behind the interface of the Lambda handler it replaces, so the
// server tests in cloud/ run against it unchanged: `npm run test:server` runs
// them twice, on the old server and on this one. A call goes through proxy.ts
// and the matching route file, as in the real server. When the old server is
// deleted, move those tests here and let them call fetch() below directly.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { NextRequest } from "next/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { proxy } from "../../proxy";
import { chatResponse } from "../../lib/server/chat-stream";
import { agentResponse } from "../../lib/server/mcp";
import { services } from "../../lib/server/services";
import * as vaults from "../../lib/server/vault";

export { useClients } from "../../lib/server/services";
export { chatToken, verifyChatToken } from "../../lib/server/chat-token";
export { accountKey } from "../../lib/server/vault";
export { worker } from "../../lib/server/worker";

const routes = import.meta.glob("../../app/**/route.ts");
/** The route file for a path, with what its folder names in brackets stand for. */
function routeFor(path: string) {
  for (const file of Object.keys(routes)) {
    const names: string[] = [];
    const folder = file.slice("../../app".length, -"/route.ts".length).replace(/\[(\.\.\.)?(\w+)\]/g, (_, rest, name) => (names.push(rest ? "..." + name : name), rest ? "(.+)" : "([^/]+)"));
    const found = new RegExp("^" + folder + "$").exec(path);
    // A folder that has the very name comes first.
    if (found && !(names.length && routes["../../app" + path + "/route.ts"]))
      return { load: routes[file], params: Object.fromEntries(names.map((name, i) => (name.startsWith("...") ? [name.slice(3), found[i + 1].split("/")] : [name, found[i + 1]]))) };
  }
}

/** A request to the app, without a network or a running server. */
export async function fetchApp(request: Request): Promise<Response> {
  const early = proxy(new NextRequest(request.clone(), { duplex: "half" } as any));
  const elsewhere = early.headers.get("x-middleware-rewrite");
  if (early.headers.get("x-middleware-next") !== "1" && !elsewhere) return early;
  const path = new URL(elsewhere ?? request.url).pathname;
  const found = routeFor(path);
  if (found) {
    const route = ((await found.load()) as any)[request.method];
    return route ? route(request, { params: Promise.resolve(found.params) }) : new Response("{}", { status: 405 });
  }
  if (!existsSync(join(import.meta.dirname, "../../app", path === "/" ? "(app)" : path)))
    return new Response("{}", { status: 404 });
  return page(path, request, early);
}
async function page(path: string, request: Request, early: Response) {
  const { SignIn } = await import("../../components/auth/sign-in");
  const { authenticate } = await import("../../lib/server/auth");
  const headers = new Headers({ "content-type": "text/html" });
  const policy = early.headers.get("content-security-policy");
  if (policy) headers.set("content-security-policy", policy);
  if (path === "/") {
    const who = await authenticate(request.headers);
    // The app itself is covered by the browser tests.
    if ("account" in who) return new Response("", { headers });
    if (who.refused === 503) return new Response("{}", { status: 503 });
  }
  return new Response(renderToStaticMarkup(createElement(SignIn)), { headers });
}

type Reply = { statusCode: number; headers: Record<string, string>; cookies?: string[]; body: string; isBase64Encoded?: boolean };
async function reply(response: Response): Promise<Reply> {
  // The old handler always listed the cookies of a redirect.
  const { "set-cookie": _, ...headers } = Object.fromEntries(response.headers) as Record<string, string>;
  const cookies = response.headers.getSetCookie();
  const text = await response.text();
  const page = headers["content-type"]?.startsWith("text/html");
  return {
    statusCode: response.status,
    headers,
    ...(cookies.length || response.status === 303 ? { cookies } : {}),
    body: page ? gzipSync(text).toString("base64") : text,
  };
}
const requestOf = (event: any) => {
  const host = event.requestContext.domainName || new URL(process.env.APP_ORIGIN!).host;
  const headers = new Headers();
  for (const [name, value] of Object.entries(event.headers || {})) if (value !== undefined) headers.set(name, String(value));
  headers.set("host", host);
  if (event.cookies?.length) headers.set("cookie", event.cookies.join("; "));
  const { method } = event.requestContext.http;
  return new Request("https://" + host + event.rawPath + (event.rawQueryString ? "?" + event.rawQueryString : ""), {
    method,
    headers,
    body: method === "GET" ? undefined : event.isBase64Encoded ? Buffer.from(event.body, "base64") : event.body || "",
  });
};
export const handler = async (event: any) => reply(await fetchApp(requestOf(event)));

/** An API route for an account, past the sign-in. */
export async function notesRequest(path: string, account: string, input: unknown) {
  const auth = await import("../../lib/server/auth");
  const { vi } = await import("vitest");
  const signedIn = vi.spyOn(auth, "authenticate").mockResolvedValue({ account, email: "a@b.test", cookies: [] });
  try {
    const load = routes["../../app" + path + "/route.ts"];
    if (!load) return { statusCode: 404, headers: {}, body: "{}" };
    const { POST } = (await load()) as any;
    return await reply(
      await POST(
        new Request("https://test.invalid" + path, {
          method: "POST",
          headers: { "x-slate-account": account },
          body: JSON.stringify(input),
        }),
      ),
    );
  } finally {
    signedIn.mockRestore();
  }
}
export const agentRequest = async (method: string, headers: Record<string, string>, body: string) =>
  method === "POST"
    ? reply(await agentResponse(new Request("https://test.invalid/mcp", { method, headers, body })))
    : { statusCode: 405, headers: { allow: "POST" }, body: "" };
export async function chatStream(event: any, out: unknown, open: (out: unknown, meta: any) => any) {
  if (event.requestContext?.http?.method !== "POST") return open(out, { statusCode: 405 }).end();
  const response = await chatResponse(
    new Request("https://test.invalid/chat", { method: "POST", headers: event.headers, body: event.body || "" }),
  );
  const stream = open(out, { statusCode: response.status, headers: Object.fromEntries(response.headers) });
  for await (const chunk of response.body!) stream.write(new TextDecoder().decode(chunk));
  stream.end();
}
export const vault = async (event: any, account: string, input: any, client?: any, sign?: any) =>
  reply(await vaults.vault(event.headers["x-slate-token"] ?? null, account, input, client, sign));
export { services };
