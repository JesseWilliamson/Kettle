// The page under test. The browser suite describes what a signed-in person sees
// and which requests the page makes, so it runs against any build of the app:
// a target only has to serve the page for `account` at `origin`.
import { readFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { account } from "./account";

export type Site = {
  origin: string;
  /** The address of a view, such as "/graph". */
  path(view: string): string;
  close(): Promise<void>;
};

/** The Next app, started once for all workers by global-setup.ts. */
export const nextSite = (): Site => ({
  origin: process.env.TEST_ORIGIN!,
  path: (view) => view,
  close: async () => {},
});

/** The app being replaced (TEST_APP=old): one built HTML file, with the metas the server injects. */
export async function builtPage(): Promise<Site> {
  const html = readFileSync(join(import.meta.dirname, "../../dist/index.html"), "utf8")
    .replace(
      "<head>",
      `<head><meta name="slate-site" content="accounts"><meta name="learnbetter-ai" content="1"><meta name="slate-account" content="${account}">`,
    )
    .replace(/connect-src blob:[^;]*;/, "connect-src 'self' blob:;")
    .replace("worker-src blob:", "worker-src 'self' blob:");
  // The sign-in page, as cloud/build.mjs puts it together.
  const login = readFileSync(join(import.meta.dirname, "../../cloud/bundle/login.html"));
  const server = http.createServer((req, res) => {
    const { pathname } = new URL(req.url!, "http://x");
    if (pathname === "/auth/login") return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(login);
    if (pathname === "/")
      return res
        .writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        })
        .end(html);
    res.writeHead(404, { "Content-Type": "application/json" }).end('{"error":"Not mocked."}');
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  return {
    origin: "http://127.0.0.1:" + (server.address() as AddressInfo).port,
    path: (view) => "/#" + view,
    close: () => new Promise((r) => (server.closeAllConnections(), server.close(() => r()))),
  };
}
