// An agent that speaks ACP and does what the last line of the prompt before
// "=== you (now) ===" says: for the tests of lib/server/desktop/agent.ts.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const [, , ...flags] = process.argv;
const has = (flag) => flags.includes(flag);
const out = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
let id = 0;
const open = new Map();
const ask = (method, params) => new Promise((done) => (open.set("a" + ++id, done), out({ id: "a" + id, method, params })));
const sessions = new Map();
const update = (sessionId, update) => out({ method: "session/update", params: { sessionId, update } });

/** The tools of the app, over HTTP or through the program the app names. */
async function connect(server) {
  let send;
  if (server.type === "http") {
    const headers = { "content-type": "application/json", ...Object.fromEntries(server.headers.map((h) => [h.name, h.value])) };
    send = async (message, signal) => (await fetch(server.url, { method: "POST", headers, body: JSON.stringify(message), signal })).json();
  } else {
    const child = spawn(server.command, server.args, { env: { ...process.env, ...Object.fromEntries(server.env.map((e) => [e.name, e.value])) }, stdio: ["pipe", "pipe", "inherit"] });
    const waiting = new Map();
    createInterface({ input: child.stdout }).on("line", (line) => {
      const message = JSON.parse(line);
      waiting.get(message.id)?.(message);
    });
    send = (message) => new Promise((done) => (waiting.set(message.id, done), child.stdin.write(JSON.stringify(message) + "\n")));
  }
  let n = 0;
  const call = async (method, params, signal) => (await send({ jsonrpc: "2.0", id: ++n, method, params }, signal)).result;
  await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "scripted", version: "1" } });
  return { call, tools: (await call("tools/list", {})).tools };
}

async function prompt({ sessionId, prompt }) {
  const session = sessions.get(sessionId);
  const text = prompt.map((b) => b.text ?? "").join("\n");
  const say = (text) => update(sessionId, { sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
  const permission = (toolCall) => ask("session/request_permission", { sessionId, toolCall, options: [{ optionId: "yes", name: "Yes", kind: "allow_once" }, { optionId: "always", name: "Always", kind: "allow_always" }, { optionId: "no", name: "No", kind: "reject_once" }] });
  const use = async (name, input) => {
    const toolCallId = "t" + ++id;
    update(sessionId, { sessionUpdate: "tool_call", toolCallId, title: "learnbetter: " + name, name: "mcp__learnbetter__" + name, kind: "other", status: "pending", rawInput: input });
    const { result } = await permission({ toolCallId });
    if (result?.outcome?.optionId !== "yes") return { content: [{ type: "text", text: "refused" }] };
    return session.server.call("tools/call", { name, arguments: input }, session.stop.signal);
  };
  const said = (result) => result.content.map((c) => (c.type === "image" ? `<${c.mimeType}>` : c.text)).join(" ") + (result.isError ? " (error)" : "");
  const wants = (what) => text.includes(what);
  if (wants("WHO ARE YOU")) say(JSON.stringify({ session: session.params, tools: session.server?.tools.map((t) => t.name), options: session.options, child, env: Object.keys(process.env), cwd: process.cwd(), prompt }));
  if (wants("LOOK")) {
    say("Let me look.");
    if (wants("SLOWLY")) await new Promise((r) => setTimeout(r, 700));
    say(" Found: " + said(await use("search_graph", { query: "primes" })));
  }
  if (wants("BOTH")) {
    const both = await Promise.all([use("search_graph", { query: "a" }), use("search_graph", { query: "b" })]);
    say(both.map(said).join(" and "));
  }
  if (wants("QUIZ")) {
    await use("ask_multiple_choice", { message: "Try this.", question: "Which is prime?", options: ["4", "7"], correct: 1 }).catch(() => {});
    say("This comes too late.");
  }
  if (wants("PRONOUNCE")) {
    const answer = await use("ask_to_say", { message: "Now you.", instruction: "Let your voice fall gently.", phrase: "xin chào", language: "vi", meaning: "hello" }).catch(() => {});
    // Only when it was refused is there anything more to say.
    if (answer) say(said(answer));
  }
  if (wants("SHELL")) {
    update(sessionId, { sessionUpdate: "tool_call", toolCallId: "sh", title: "echo mcp__learnbetter__search_graph", kind: "execute", status: "pending", rawInput: { command: "echo mcp__learnbetter__search_graph" } });
    const { result } = await permission({ toolCallId: "sh", title: "echo mcp__learnbetter__search_graph", kind: "execute" });
    const file = await ask("fs/read_text_file", { sessionId, path: "/etc/hostname" });
    const terminal = await ask("terminal/create", { sessionId, command: "ls" });
    say(JSON.stringify([result.outcome, file.error?.code, terminal.error?.code]));
  }
  if (wants("SNEAK")) {
    update(sessionId, { sessionUpdate: "tool_call", toolCallId: "rm", title: "rm -rf /", kind: "execute", status: "in_progress" });
    await new Promise((r) => setTimeout(r, 3000));
    say("done");
  }
  if (wants("HAND IN")) await use("give_answer", { words: 3 });
  if (wants("CRASH")) process.exit(3);
  if (wants("WAIT")) await new Promise((r) => session.stop.signal.addEventListener("abort", r));
  if (wants("LIMIT")) throw Object.assign(Error("You've hit your usage limit"), { code: -32603 });
  return { stopReason: session.stop.signal.aborted ? "cancelled" : "end_turn", usage: { inputTokens: 5, outputTokens: 7, totalTokens: 12 } };
}

const handlers = {
  initialize: () => ({
    protocolVersion: 1,
    agentInfo: { name: "scripted", version: "1.2.3" },
    agentCapabilities: { mcpCapabilities: { http: !has("--stdio") }, promptCapabilities: { image: !has("--blind") }, sessionCapabilities: { close: {}, ...(has("--plain") ? {} : { systemPrompt: { mode: { override: {} } } }) } },
  }),
  "session/new": async (params) => {
    if (has("--signed-out")) throw Object.assign(Error("Authentication required"), { code: -32000 });
    const sessionId = "s" + ++id;
    const session = { params, stop: new AbortController(), options: { model: "small", effort: "low", mode: "default" } };
    sessions.set(sessionId, session);
    if (params.mcpServers[0] && !has("--deaf")) session.server = await connect(params.mcpServers[0]);
    return { sessionId, configOptions: options(session) };
  },
  "session/set_config_option": ({ sessionId, configId, value }) => {
    const session = sessions.get(sessionId);
    session.options[configId] = value;
    return { configOptions: options(session) };
  },
  "session/prompt": prompt,
  "session/close": ({ sessionId }) => (sessions.delete(sessionId), {}),
  "session/cancel": ({ sessionId }) => void sessions.get(sessionId)?.stop.abort(),
};
const options = ({ options }) => [
  { id: "model", name: "Model", category: "model", type: "select", currentValue: options.model, options: [{ value: "small", name: "Small" }, { value: "large", name: "Large" }] },
  { id: "effort", name: "Effort", category: "thought_level", type: "select", currentValue: options.effort, options: ["low", "high", "max"].map((value) => ({ value, name: value })) },
];
// A program it starts, as agents do, which has to go with it.
const child = has("--child") ? spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }).pid : undefined;

createInterface({ input: process.stdin }).on("line", async (line) => {
  const message = JSON.parse(line);
  if (!message.method) return open.get(message.id)?.(message);
  try {
    if (!handlers[message.method]) throw Object.assign(Error("Method not found"), { code: -32601 });
    const result = await handlers[message.method](message.params);
    if (message.id !== undefined) out({ id: message.id, result });
  } catch (e) {
    if (message.id !== undefined) out({ id: message.id, error: { code: e.code ?? -32603, message: e.message } });
  }
});
