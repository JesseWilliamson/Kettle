// The parts put together as the app will: the chat's own loop, chats and usage
// from cloud/, with only S3 and the model's replies standing in.
import { AsyncLocalStorage } from "node:async_hooks";
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { extname, join } from "node:path";
import { fakeS3 } from "../../cloud/fakes.mjs";
import { createAi, SYSTEM } from "../../cloud/ai.mjs";
import { createChats } from "../../cloud/chats.mjs";
import { cost, createUsage, limitsFromEnv, ratesFor } from "../../cloud/usage.mjs";
import { Invalid as ChatInvalid } from "../../cloud/store.mjs";
import { createBuilder } from "../build.ts";
import { createInteractives } from "../chat.ts";
import { Invalid } from "../invalid.ts";
import { LOADER_HTML, loaderHeaders } from "../loader.ts";
import { s3Files } from "../s3.ts";
import { createStore } from "../store.ts";
import { verify } from "../verify/verify.ts";
import { executablePath } from "./browser.mjs";

const commands = createRequire(new URL("../../cloud/package.json", import.meta.url))("@aws-sdk/client-s3");
export const ACCOUNT = "a".repeat(64);

export function parts({ client, check = (html, checks, signal) => verify(html, checks, { executablePath, signal }), builder = {}, limits = {} }) {
  const s3 = fakeS3();
  const chats = createChats({ s3, bucket: "test" });
  const usage = createUsage({ s3, bucket: "test", limits: { ...limitsFromEnv({}), ...limits } });
  const store = createStore(s3Files({ s3, bucket: "test", commands }));
  const build = createBuilder({ client, model: "claude-opus-5-6", verify: check, usage: { recordModel: usage.recordModel, cost, outputRate: (m) => ratesFor(m).output }, ...builder });
  const interactives = createInteractives({ store, build, chats, beatMs: 1000 });
  // cloud/ai.mjs has its own Invalid; the shared class goes away on merging.
  const tools = interactives.feature.tools.map((t) => ({
    ...t,
    run: (input, ctx) => t.run(input, ctx).catch((e) => Promise.reject(e instanceof Invalid ? new ChatInvalid(e.message) : e)),
  }));
  // The rewritten app's loop calls feature.begin(); cloud/ai.mjs has no such
  // step, so its context is added here as the message is stored.
  const turn = new AsyncLocalStorage();
  const withBegin = {
    ...chats,
    async append(account, chatId, message, check) {
      if (message.role === "user") {
        const added = await interactives.feature.begin({ chat: await chats.get(account, chatId), input: turn.getStore() });
        if (added) message = { ...message, context: [message.context, added.context].filter(Boolean).join("\n\n") };
      }
      return chats.append(account, chatId, message, check);
    },
  };
  const loop = createAi({ client, model: "claude-opus-5-6", chats: withBegin, graph: { read: async () => ({ nodes: {} }) }, tools, usage, system: SYSTEM + "\n\n" + interactives.feature.prompt });
  const ai = { ...loop, run: (account, input, ...rest) => turn.run(input, () => loop.run(account, input, ...rest)) };
  return { s3, chats, usage, store, interactives, ai };
}

const listen = (server, host, port) => new Promise((r) => server.listen(port, host, () => r(server.address().port)));
/** The stand-in app on localhost and the loader on 127.0.0.1: two sites. */
export async function serve({ dir, app, ports = [0, 0], csp = true }) {
  let origin = "";
  const loader = createServer((req, res) => {
    if (req.url.split("?")[0] !== "/interactive.html") return res.writeHead(404).end();
    res.writeHead(200, loaderHeaders(origin)).end(LOADER_HTML);
  });
  const loaderPort = await listen(loader, "127.0.0.1", ports[1]);
  const loaderUrl = `http://127.0.0.1:${loaderPort}/interactive.html`;
  const policy = `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self' data:; img-src data:; frame-src ${loaderUrl}`;
  const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2" };
  const site = createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (req.method === "POST") {
      let body = "";
      for await (const part of req) body += part;
      const input = JSON.parse(body || "{}");
      const route = app.interactives.routes[path];
      try {
        if (route) return res.end(JSON.stringify(await route.run(ACCOUNT, input)));
        if (path === "/v2/chats/get") return res.end(JSON.stringify(await app.chats.get(ACCOUNT, input.chatId)));
        if (path === "/chat") {
          app.interactives.feature.check(input);
          await app.ai.run(ACCOUNT, input, (e) => res.write(JSON.stringify(e) + "\n"), AbortSignal.timeout(300_000));
          return res.end();
        }
      } catch (e) {
        return res.writeHead(400).end(JSON.stringify({ error: e.message }));
      }
      return res.writeHead(404).end();
    }
    try {
      const file = path === "/" ? "index.html" : path;
      const body = readFileSync(join(dir, file));
      res.writeHead(200, { "content-type": types[extname(file)], ...(csp ? { "content-security-policy": policy } : {}) }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  origin = `http://localhost:${await listen(site, "localhost", ports[0])}`;
  return { origin, loaderUrl, close: () => (site.closeAllConnections(), loader.closeAllConnections(), site.close(), loader.close()) };
}
