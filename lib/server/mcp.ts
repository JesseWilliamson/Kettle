// The MCP endpoint for other AI agents. They authenticate with a token made in
// Settings; the tools themselves are in graph-tools.ts.
import { isMember } from "./auth";
import { services } from "./services";
import { securityHeaders } from "./site";

const reply = (status: number, value?: unknown, extra = {}) =>
  new Response(value === undefined ? null : JSON.stringify(value), {
    status,
    headers: { ...securityHeaders, "content-type": "application/json", ...extra },
  });

export async function agentResponse(request: Request) {
  const challenge = { "www-authenticate": 'Bearer realm="learnbetter"' };
  const token = /^Bearer (\S+)$/i.exec(request.headers.get("authorization") || "")?.[1];
  if (!token) return reply(401, { error: "missing_token" }, challenge);
  const body = await request.text();
  if (body.length > 1048576) return reply(413, { error: "too_large" });
  const { agents, mcp } = services();
  const who = await agents.authenticate(token);
  if (!who || !isMember(who.account)) return reply(401, { error: "invalid_token" }, challenge);
  let message: unknown;
  try {
    message = JSON.parse(body);
  } catch {
    return reply(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
  }
  const response = await mcp.handle(message, who);
  return response ? reply(200, response) : reply(202);
}
