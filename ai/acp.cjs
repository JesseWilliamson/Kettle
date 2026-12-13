// ACP v1 stdio client. Only text prompts and explicit permission decisions
// cross this boundary. Agent stderr and protocol payloads never go to disk.
const { spawn } = require("node:child_process");
const { isAbsolute } = require("node:path");
const { TextDecoder } = require("node:util");

const MAX_BYTES = 2 * 1024 * 1024;
const cancelled = { outcome: { outcome: "cancelled" } };
const aborted = () =>
  Object.assign(new Error("ACP request cancelled."), { name: "AbortError" });
function rpcError(error) {
  if (error?.code === -32000)
    return new Error(
      "Sign in using your agent’s CLI, then reconnect it in Kettle Notes.",
    );
  const detail =
    typeof error?.message === "string"
      ? error.message.slice(0, 400)
      : "Request failed.";
  return new Error("ACP agent: " + detail);
}

// Each connection owns its pending calls and session IDs. A crashed agent can
// be relaunched on the next explicit send, never by replaying an earlier prompt.
class Connection {
  constructor({ executable, args, cwd, onPermission, timeoutMs }) {
    this.cwd = cwd;
    this.onPermission = onPermission;
    this.timeoutMs = timeoutMs;
    this.nextId = 1;
    this.calls = new Map();
    this.sessions = new Map();
    this.turns = new Map();
    this.decisions = new Map();
    this.closed = false;
    const child = (this.child = spawn(executable, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    }));
    const failed = () =>
      this.close(
        new Error(
          "ACP process failed. Check the executable, arguments and working folder.",
        ),
      );
    child.on("error", failed);
    child.stdin.on("error", failed);
    child.stdout.on("error", failed);
    child.stdout.on("end", () =>
      this.close(new Error("ACP agent disconnected.")),
    );
    child.on("close", () => this.close(new Error("ACP agent exited.")));
    this.read(child.stdout);
    this.ready = this.request("initialize", {
      protocolVersion: 1,
      clientCapabilities: {},
      clientInfo: {
        name: "filament",
        title: "Kettle Notes",
        version: require("../package.json").version,
      },
    })
      .then((result) => {
        if (result?.protocolVersion !== 1)
          throw new Error("This agent does not support ACP v1.");
      })
      .catch((error) => {
        this.close(error);
        throw error;
      });
  }

  read(stdout) {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let bytes = 0,
      pieces = [];
    stdout.on("data", (chunk) => {
      try {
        for (let start = 0; start < chunk.length && !this.closed;) {
          const end = chunk.indexOf(10, start);
          const part = chunk.subarray(start, end < 0 ? chunk.length : end);
          bytes += part.length;
          if (bytes > MAX_BYTES) throw new Error();
          pieces.push(part);
          if (end < 0) break;
          const line = decoder.decode(Buffer.concat(pieces, bytes));
          pieces = [];
          bytes = 0;
          start = end + 1;
          if (line.trim()) this.receive(JSON.parse(line));
        }
      } catch {
        this.close(
          new Error(
            "Invalid or oversized ACP message. Check that this program speaks ACP over stdio.",
          ),
        );
      }
    });
  }

  send(message) {
    if (this.closed) return;
    const frame = JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n";
    if (
      Buffer.byteLength(frame) > MAX_BYTES ||
      this.child.stdin.writableLength > MAX_BYTES
    ) {
      this.close(new Error("ACP message limit exceeded."));
      return;
    }
    this.child.stdin.write(frame);
  }

  request(method, params, turn) {
    if (this.closed)
      return Promise.reject(new Error("ACP agent disconnected."));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          if (turn) this.cancel(turn);
          this.close(new Error("ACP agent timed out during " + method + "."));
        },
        turn ? this.timeoutMs : 30000,
      );
      this.calls.set(id, { resolve, reject, timer });
      this.send({ method, id, params });
    });
  }

  receive(message) {
    if (message?.jsonrpc !== "2.0") throw new Error();
    const { id, method, params } = message;
    if (method === undefined) {
      const call = this.calls.get(id);
      if (!call) return;
      clearTimeout(call.timer);
      this.calls.delete(id);
      if ("error" in message) call.reject(rpcError(message.error));
      else if ("result" in message) call.resolve(message.result);
      else call.reject(new Error("Malformed ACP response."));
      return;
    }
    const turn = this.turns.get(params?.sessionId);
    if (id !== undefined) {
      if (method === "session/request_permission")
        this.permission(id, params, turn);
      else
        this.send({
          id,
          error: { code: -32601, message: "Method not supported" },
        });
      return;
    }
    if (!turn || turn.signal.aborted || method !== "session/update") return;
    const update = params.update;
    if (
      update?.sessionUpdate !== "agent_message_chunk" ||
      update.content?.type !== "text"
    )
      return;
    const delta = update.content.text;
    if (typeof delta !== "string" || !delta) return;
    turn.bytes += Buffer.byteLength(delta);
    if (turn.bytes > MAX_BYTES) {
      this.close(new Error("ACP response exceeded 2 MiB."));
      return;
    }
    turn.text += delta;
    turn.onText?.(delta);
  }

  async permission(id, params, turn) {
    const options = params?.options;
    if (
      !turn ||
      turn.signal.aborted ||
      !this.onPermission ||
      !Array.isArray(options) ||
      !options.length ||
      options.length > 32 ||
      !options.every(
        (o) =>
          typeof o?.optionId === "string" &&
          typeof o.name === "string" &&
          [
            "allow_once",
            "allow_always",
            "reject_once",
            "reject_always",
          ].includes(o.kind),
      ) ||
      new Set(options.map((o) => o.optionId)).size !== options.length ||
      this.decisions.size >= 8
    ) {
      this.send({ id, result: cancelled });
      return;
    }
    if (this.decisions.has(id)) {
      this.close(new Error("Duplicate ACP permission request."));
      return;
    }
    const decide = (result) => {
      if (this.decisions.get(id) !== decide) return;
      this.decisions.delete(id);
      turn.signal.removeEventListener("abort", deny);
      this.send({ id, result });
    };
    const deny = () => decide(cancelled);
    this.decisions.set(id, decide);
    turn.signal.addEventListener("abort", deny, { once: true });
    try {
      const { outcome } = await this.onPermission(params, turn.signal);
      if (
        outcome?.outcome === "selected" &&
        options.some((o) => o.optionId === outcome.optionId)
      ) {
        decide({
          outcome: { outcome: "selected", optionId: outcome.optionId },
        });
      } else deny();
    } catch {
      deny();
    }
  }

  cancel(turn) {
    if (turn.cancelled || this.closed) return;
    turn.cancelled = true;
    this.send({
      method: "session/cancel",
      params: { sessionId: turn.sessionId },
    });
    // Wait for the terminal response before reusing the session. An agent
    // ignoring cancellation must not send stale output into the next turn.
    turn.grace = setTimeout(
      () => this.close(new Error("ACP cancellation timed out.")),
      3000,
    );
  }

  async prompt({ thread, prompt, signal, onText }) {
    await this.ready;
    if (signal.aborted) throw aborted();
    let sessionId = this.sessions.get(thread);
    if (!sessionId) {
      const result = await this.request("session/new", {
        cwd: this.cwd,
        mcpServers: [],
      });
      sessionId = result?.sessionId;
      if (
        typeof sessionId !== "string" ||
        !sessionId ||
        [...this.sessions.values()].includes(sessionId)
      )
        throw new Error("Invalid or duplicate ACP session.");
      this.sessions.set(thread, sessionId);
    }
    if (signal.aborted) throw aborted();
    const controller = new AbortController();
    const turn = {
      sessionId,
      signal: controller.signal,
      text: "",
      bytes: 0,
      onText,
    };
    const interrupt = () => {
      this.cancel(turn);
      controller.abort();
    };
    signal.addEventListener("abort", interrupt, { once: true });
    this.turns.set(sessionId, turn);
    try {
      const result = await this.request(
        "session/prompt",
        {
          sessionId,
          prompt: [{ type: "text", text: prompt }],
        },
        turn,
      );
      if (signal.aborted || result?.stopReason === "cancelled") throw aborted();
      if (!turn.text.trim())
        throw new Error(
          "ACP returned no text (" +
            String(result?.stopReason || "unknown").slice(0, 80) +
            ").",
        );
      return turn.text;
    } finally {
      signal.removeEventListener("abort", interrupt);
      this.turns.delete(sessionId);
      clearTimeout(turn.grace);
      controller.abort();
    }
  }

  close(error = new Error("ACP agent closed.")) {
    if (this.closed) return;
    this.closed = true;
    for (const { timer, reject } of this.calls.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.calls.clear();
    this.decisions.clear();
    this.child.stdin.end();
    if (this.child.exitCode == null && !this.child.signalCode) {
      this.child.kill();
      const forced = setTimeout(() => {
        if (this.child.exitCode == null && !this.child.signalCode)
          this.child.kill("SIGKILL");
      }, 1500);
      forced.unref();
      this.child.once("exit", () => clearTimeout(forced));
    }
  }
}

class AcpClient {
  constructor({
    executable,
    args = [],
    cwd,
    onPermission,
    timeoutMs = 300000,
  }) {
    if (
      !isAbsolute(executable) ||
      !isAbsolute(cwd) ||
      !Array.isArray(args) ||
      !args.every((a) => typeof a === "string")
    )
      throw new Error(
        "Use absolute paths for your ACP agent and working folder.",
      );
    this.options = {
      executable,
      args: [...args],
      cwd,
      onPermission,
      timeoutMs,
    };
    this.busy = new Set();
    this.closed = false;
  }
  async prompt({
    thread,
    prompt,
    signal = new AbortController().signal,
    onText,
  }) {
    if (this.closed) throw new Error("ACP client is closed.");
    if (signal.aborted) throw aborted();
    if (
      typeof thread !== "string" ||
      !thread ||
      typeof prompt !== "string" ||
      !prompt.trim() ||
      Buffer.byteLength(prompt) > MAX_BYTES / 2
    )
      throw new Error("Invalid or oversized ACP prompt.");
    if (this.busy.has(thread))
      throw new Error("Wait for the previous ACP turn to finish.");
    if (this.busy.size >= 16) throw new Error("Too many open ACP turns.");
    if (!this.connection || this.connection.closed)
      this.connection = new Connection(this.options);
    this.busy.add(thread);
    const running = this.connection
      .prompt({ thread, prompt, signal, onText })
      .finally(() => this.busy.delete(thread));
    let interrupt;
    try {
      return await Promise.race([
        running,
        new Promise((_, reject) => {
          interrupt = () => reject(aborted());
          signal.addEventListener("abort", interrupt, { once: true });
        }),
      ]);
    } finally {
      signal.removeEventListener("abort", interrupt);
    }
  }
  close() {
    this.closed = true;
    this.connection?.close();
  }
}
module.exports = { AcpClient };
