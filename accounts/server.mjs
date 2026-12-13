import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { service, cognito } from "./service.mjs";
process.umask(0o077);
const {
  SLATE_ORIGIN: origin,
  COGNITO_ISSUER: issuer,
  COGNITO_CLIENT_ID: clientId,
  COGNITO_DOMAIN: domain,
  SLATE_DATABASE: file,
} = process.env;
if (!file?.startsWith("/") || !origin)
  throw Error("Set SLATE_ORIGIN and an absolute SLATE_DATABASE path");
const provider = await cognito({ issuer, domain, clientId, origin });
const app = service({
  origin,
  provider,
  file,
  html: readFileSync(new URL("../dist/index.html", import.meta.url), "utf8"),
});
let inflight = 0;
const server = createServer(
  { requestTimeout: 60000, headersTimeout: 12000 },
  async (req, res) => {
    if (inflight >= 8) {
      res.writeHead(503).end();
      return;
    }
    inflight++;
    try {
      const url = new URL(req.url, origin);
      if (url.origin !== origin || req.headers.host !== url.host) {
        res.writeHead(403).end();
        return;
      }
      const response = await app.handle(
        new Request(url, {
          method: req.method,
          headers: req.headers,
          ...(req.method === "PUT"
            ? { body: Readable.toWeb(req), duplex: "half" }
            : {}),
        }),
      );
      const headers = Object.fromEntries(response.headers);
      if (response.headers.has("set-cookie"))
        headers["set-cookie"] = response.headers.getSetCookie();
      res.writeHead(response.status, headers);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      if (!res.headersSent) res.writeHead(503, { "cache-control": "no-store" });
      res.end();
    } finally {
      inflight--;
    }
  },
);
server.listen(8787, "127.0.0.1");
process.on("SIGTERM", () => server.close(() => app.close()));
