// Synthetic stdio agent. Deliberately requires no network or credentials.
const { createInterface } = require("node:readline");
const sessions = new Map(),
  prompts = new Map();
const send = (m) =>
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
function chunk(sessionId, text, sessionUpdate = "agent_message_chunk") {
  send({
    method: "session/update",
    params: {
      sessionId,
      update: { sessionUpdate, content: { type: "text", text } },
    },
  });
}
function finish(id, session, text) {
  chunk(session, text);
  send({ id, result: { stopReason: "end_turn" } });
}
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params, result, error } = JSON.parse(line);
  if (method === "initialize") {
    if (
      params.protocolVersion !== 1 ||
      Object.keys(params.clientCapabilities).length
    )
      process.exit(2);
    send({
      id,
      result: {
        protocolVersion: process.argv[2] === "bad" ? 2 : 1,
        agentCapabilities: {},
      },
    });
  } else if (method === "session/new") {
    if (params.cwd !== process.cwd() || params.mcpServers.length)
      process.exit(3);
    const sessionId = "agent-" + sessions.size;
    sessions.set(sessionId, 0);
    send({ id, result: { sessionId } });
  } else if (method === "session/prompt") {
    const s = params.sessionId;
    const q = params.prompt[0].text;
    if (!sessions.has(s) || params.prompt[0].type !== "text") process.exit(4);
    sessions.set(s, sessions.get(s) + 1);
    prompts.set(s, id);
    if (q === "broken") return process.stdout.write("invalid json\n");
    if (q === "large") return process.stdout.write(" ".repeat(2100000));
    if (q === "quit") return process.exit(0);
    if (q === "denied")
      return send({ id, error: { code: -32000, message: "private detail" } });
    if (q === "stall") return chunk(s, "working");
    if (q === "ask" || q === "unknown")
      return send({
        id: s,
        method:
          q === "ask" ? "session/request_permission" : "fs/read_text_file",
        params: {
          sessionId: s,
          toolCall: { toolCallId: "t", title: "Example" },
          options: [{ optionId: "once", name: "Allow", kind: "allow_once" }],
        },
      });
    if (q === "split") {
      const frame = Buffer.from(
        JSON.stringify({
          jsonrpc: "2.0",
          method: "session/update",
          params: {
            sessionId: s,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: "🙂" },
            },
          },
        }) + "\n",
      );
      const cut = frame.indexOf("🙂") + 1;
      process.stdout.write(frame.subarray(0, cut));
      return setTimeout(() => {
        process.stdout.write(frame.subarray(cut));
        send({ id, result: { stopReason: "end_turn" } });
      }, 10);
    }
    chunk(s, "private", "agent_thought_chunk");
    chunk(s, "reply ");
    finish(id, s, s + "/" + sessions.get(s) + "/" + q);
  } else if (method === "session/cancel") {
    chunk(params.sessionId, "late chunk");
    send({
      id: prompts.get(params.sessionId),
      result: { stopReason: "cancelled" },
    });
  } else if (!method) {
    finish(
      prompts.get(id),
      id,
      String(error?.code || result.outcome.optionId || result.outcome.outcome),
    );
  }
});
