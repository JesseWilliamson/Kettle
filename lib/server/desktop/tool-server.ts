// The app's tools as an MCP server, for agents that are connected through ACP
// (agent.ts). Each session gets an address and a password of its own, and sees
// only the tools of its request. A call stays open while the app does the work.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** The name agents know the server by. */
export const SERVER = "learnbetter";
export type McpContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
export type McpResult = { content: McpContent[]; isError?: boolean };
export type McpTool = { name: string; description?: string; inputSchema: unknown };
type Session = {
  password: string;
  tools: McpTool[];
  listed: () => void;
  call: (name: string, input: Record<string, unknown>) => Promise<McpResult>;
};

const VERSION = "2025-06-18";
const MOST = 8 * 1024 * 1024;

export function createToolServer() {
  const sessions = new Map<string, Session>();
  let server: Promise<Server> | undefined;

  const allowed = (session: Session, header: string | undefined) => {
    const [given, wanted] = [Buffer.from(header ?? ""), Buffer.from("Bearer " + session.password)];
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  };
  async function answer(session: Session, message: any): Promise<object | undefined> {
    const reply = (result: object) => ({ jsonrpc: "2.0", id: message.id, result });
    const fail = (code: number, text: string) => ({ jsonrpc: "2.0", id: message.id ?? null, error: { code, message: text } });
    if (message?.jsonrpc !== "2.0" || typeof message.method !== "string") return fail(-32600, "Invalid request");
    if (message.id === undefined) return;
    switch (message.method) {
      case "initialize":
        return reply({
          protocolVersion: typeof message.params?.protocolVersion === "string" ? message.params.protocolVersion : VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: SERVER, version: "1" },
        });
      case "ping":
        return reply({});
      case "tools/list":
        session.listed();
        // They change nothing on the computer; some agents ask about others each time.
        return reply({ tools: session.tools.map((t) => ({ ...t, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } })) });
      case "tools/call": {
        const { name, arguments: input } = message.params ?? {};
        if (!session.tools.some((t) => t.name === name)) return fail(-32602, "There is no tool called " + String(name));
        return reply(await session.call(name, input && typeof input === "object" && !Array.isArray(input) ? input : {}));
      }
      default:
        return fail(-32601, "Method not found");
    }
  }
  const listen = () =>
    (server ??= new Promise((ready, fail) => {
      const made = createServer(async (request, response) => {
        const refuse = (status: number) => response.writeHead(status).end();
        try {
          const session = sessions.get((request.url ?? "").slice(1));
          // Browsers say where a page is from. No page has any business here.
          if (!session || request.headers.origin || !allowed(session, request.headers.authorization)) return refuse(401);
          if (request.method !== "POST") return refuse(405);
          let body = "";
          for await (const part of request.setEncoding("utf8")) if ((body += part).length > MOST) return refuse(413);
          const said = await answer(session, JSON.parse(body));
          if (response.destroyed) return;
          if (!said) return refuse(202);
          response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(said));
        } catch (e) {
          if (!response.headersSent) refuse(e instanceof SyntaxError ? 400 : 500);
        }
      });
      // A tool can take minutes.
      made.requestTimeout = 0;
      made.once("error", fail).listen(0, "127.0.0.1", () => (made.unref(), ready(made)));
    }));

  return {
    /** Opens an address for one session. */
    async open(session: Omit<Session, "password">) {
      const at = await listen();
      const [id, password] = [randomBytes(18).toString("base64url"), randomBytes(24).toString("base64url")];
      sessions.set(id, { ...session, password });
      return {
        url: `http://127.0.0.1:${(at.address() as AddressInfo).port}/${id}`,
        password,
        close: () => void sessions.delete(id),
      };
    },
    async close() {
      sessions.clear();
      const at = await server;
      server = undefined;
      at?.closeAllConnections();
      await new Promise<void>((done) => (at ? at.close(() => done()) : done()));
    },
  };
}
export type ToolServer = ReturnType<typeof createToolServer>;
