// Asks Claude through the `claude` command (Claude Code) on this computer and
// the plan it is signed in with, never with billed API calls. Each question is one
// run without tools, whose answer has the shape of a schema. Everything that
// asks goes through `Ask`, so another way in needs only another function.
import { execFile, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { Unavailable } from "./errors";

export type Ask = <T extends z.ZodType>(question: { system: string; prompt: string; schema: T; signal?: AbortSignal }) => Promise<z.infer<T>>;

/** The command's environment, without anything that would bill API usage. */
export const planOnly = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !/^(ANTHROPIC_|AWS_|CLAUDE_CODE_USE_|CLAUDE_CODE_OAUTH_TOKEN$)/.test(name))) as NodeJS.ProcessEnv;

export type Ready = "ready" | "missing" | "signed-out";
let known: { ready: Promise<Ready>; at: number } | undefined;
/** Whether there is a `claude` that is signed in with a plan. Asked again after a while when it isn't. */
export function claudeReady(now = Date.now()): Promise<Ready> {
  if (!known || now - known.at > 20_000) known = { ready: check(), at: now };
  return known.ready;
}
async function check(): Promise<Ready> {
  try {
    const { stdout } = await promisify(execFile)("claude", ["auth", "status"], { env: planOnly(process.env), timeout: 15_000 });
    const status = JSON.parse(stdout);
    return status.loggedIn === true && status.authMethod === "claude.ai" ? "ready" : "signed-out";
  } catch (e: any) {
    return e?.code === "ENOENT" ? "missing" : "signed-out";
  }
}

const PATIENCE_MS = 120_000;
export const askClaude: Ask = async ({ system, prompt, schema, signal }) => {
  if ((await claudeReady()) !== "ready") throw new Unavailable("Claude isn’t signed in on this computer. Run “claude” in a terminal, sign in with your plan, and try again.");
  const folder = mkdtempSync(join(tmpdir(), "idiolect-"));
  const file = join(folder, "system.md");
  writeFileSync(file, system);
  try {
    const answer = await new Promise<unknown>((done, fail) => {
      const child = spawn(
        "claude",
        [
          "-p",
          ...["--model", process.env.IDIOLECT_MODEL || "sonnet"],
          ...["--effort", process.env.IDIOLECT_EFFORT || "low"],
          ...["--system-prompt-file", file],
          ...["--json-schema", JSON.stringify(z.toJSONSchema(schema))],
          // No tools, and no servers, settings or saved session of its own.
          ...["--tools", "", "--strict-mcp-config", "--setting-sources", ""],
          ...["--disable-slash-commands", "--no-session-persistence", "--output-format", "json"],
        ],
        { cwd: folder, env: planOnly(process.env), signal: AbortSignal.any([AbortSignal.timeout(PATIENCE_MS), ...(signal ? [signal] : [])]), stdio: ["pipe", "pipe", "pipe"] },
      );
      let out = "";
      let err = "";
      child.stdout.setEncoding("utf8").on("data", (d) => (out += d));
      child.stderr.setEncoding("utf8").on("data", (d) => (err += d));
      child.stdin.on("error", () => {});
      child.on("error", fail);
      child.on("close", (code) => {
        let result: any;
        try {
          const parsed = JSON.parse(out);
          result = Array.isArray(parsed) ? parsed.findLast((e) => e.type === "result") : parsed;
        } catch {}
        if (result && !result.is_error && result.structured_output) done(result.structured_output);
        else fail(Error((result?.subtype || err.trim().split("\n").at(-1) || "exit " + code).slice(0, 200)));
      });
      child.stdin.end(prompt);
    });
    return schema.parse(answer);
  } catch (e: any) {
    if (signal?.aborted) throw e;
    console.error("claude:", e instanceof z.ZodError ? "an answer of another shape" : e?.message);
    throw new Unavailable(e?.name === "TimeoutError" ? "Claude took too long. Try again." : "Claude couldn’t answer just now. Try again.");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};
