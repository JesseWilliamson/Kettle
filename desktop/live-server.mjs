// The server of the live version (live.mjs): Next's own for development, in this
// process, because what the app gives it is here (learnbetterHost in server.mjs).
// It isn't in the packed app, which has no use for it.
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { join } from "node:path";

const hash = (text) => createHash("sha256").update(text).digest();

/** Serves the checkout in `root` to the window, which knows the secret, and gives a way to end it. */
export async function serveLive({ root, port, secret }) {
  process.chdir(root);
  const next = createRequire(join(root, "package.json"))("next");
  // Next answers for its updates and its error messages before proxy.ts is asked
  // who it is, so that is asked here, and Next only gets what comes through.
  const may = ({ headers }) => timingSafeEqual(hash(headers["x-learnbetter-window"] ?? ""), hash(secret));
  const inside = createServer();
  const app = next({ dev: true, dir: root, hostname: "localhost", port, httpServer: inside });
  let ready;
  const prepared = new Promise((r) => (ready = r));
  const server = createServer(async (request, response) => {
    if (!may(request)) return response.writeHead(403).end();
    await prepared;
    inside.emit("request", request, response);
  });
  server.on("upgrade", async (request, socket, head) => {
    if (!may(request)) return socket.end("HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n");
    await prepared;
    // Next listens for these from the first request on. Until then the page tries again.
    if (!inside.emit("upgrade", request, socket, head)) socket.destroy();
  });
  // Before Next runs instrumentation.ts, which looks who can reach this server.
  await new Promise((done, failed) => server.once("error", failed).listen(port, "127.0.0.1", done));
  await app.prepare();
  inside.on("request", app.getRequestHandler());
  ready();
  return () => app.close();
}
