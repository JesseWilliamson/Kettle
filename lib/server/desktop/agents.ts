// The agents that can answer through ACP (agent.ts): how each is started, how
// its own tools are taken from it, and what can't be ruled out. Checked on 28
// December 2026 with Claude Code 2.1.358 (whole turns), Codex 0.180.0 and
// OpenCode 2.6.7 (only until a session was open); Gemini CLI by its
// documentation alone.
import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import type { AgentKind, AgentOffer } from "@/lib/schema/desktop";
import { SERVER } from "./tool-server";

type Env = Record<string, string | undefined>;
export type Launch = {
  command: string;
  args: string[];
  env: Env;
  /** Goes along with session/new. */
  meta?: Record<string, unknown>;
  /** Settings of a session, by their id, that must be so before anything is asked. */
  set?: Record<string, string>;
};
type Preset = Pick<AgentOffer, "name" | "reach" | "plan"> & {
  program: string;
  adapter?: { package: string; version: string; script: string; size: string };
  /** Environment variables that would have somebody pay by the request, unseen. */
  never: RegExp;
  launch: (paths: { program: string; adapter?: string; folder: string }) => Omit<Launch, "command" | "args"> & { args: string[] };
};

const PRESETS: Record<Exclude<AgentKind, "custom">, Preset> = {
  claude: {
    name: "Claude Code",
    program: "claude",
    adapter: { package: "@agentclientprotocol/claude-agent-acp", version: "0.120.1", script: "dist/index.js", size: "83 MB" },
    never: /^(ANTHROPIC_|AWS_|CLAUDE(?!_CONFIG_DIR$))/,
    launch: ({ program }) => ({
      args: [],
      env: { CLAUDE_CODE_EXECUTABLE: program },
      // No tools of its own, and none of the person's settings, hooks, plugins or servers.
      meta: { claudeCode: { options: { tools: [], settingSources: [], strictMcpConfig: true, persistSession: false } } },
      // Not "auto", where it decides by itself what it may.
      set: { mode: "default" },
    }),
    reach: "Its own tools are off, so it can’t read files or run commands. Learnbetter checked this with Claude Code 2.1.358.",
    plan: {
      says: "Anthropic says apps by others should use an API key, and that it doesn’t let them offer Claude’s sign-in or plan limits as part of the app without its approval. It also says that use through the Agent SDK and other apps counts towards your plan’s limits.",
      url: "https://code.claude.com/docs/en/legal-and-compliance",
    },
  },
  codex: {
    name: "Codex",
    program: "codex",
    adapter: { package: "@agentclientprotocol/codex-acp", version: "2.18.0", script: "dist/index.js", size: "19 MB" },
    never: /^(OPENAI_|CODEX_(?!HOME$))/,
    launch: ({ program }) => ({
      args: [],
      env: {
        CODEX_PATH: program,
        NO_BROWSER: "1",
        INITIAL_AGENT_MODE: "read-only",
        CODEX_CONFIG: JSON.stringify({
          web_search: "disabled",
          features: Object.fromEntries(
            ["shell_tool", "unified_exec", "view_image", "apps", "plugins", "hooks", "browser_use", "browser_use_external", "in_app_browser", "computer_use", "image_generation", "multi_agent", "goals", "memories"].map((name) => [name, false]),
          ),
        }),
      },
      set: { mode: "read-only" },
    }),
    reach: "Its shell and other tools are switched off and its sandbox only lets it read. Learnbetter hasn’t checked with a real reply that this holds, and tool servers you added to Codex yourself stay connected to it. Learnbetter refuses what it asks to do with them.",
    plan: {
      says: "OpenAI says programs on your own computer that use Codex’s sign-in may go on doing so, but not commercial or hosted services. It recommends its newer “Sign in with ChatGPT” for apps.",
      url: "https://learn.chatgpt.com/docs/app-server",
    },
  },
  opencode: {
    name: "OpenCode",
    program: "opencode",
    never: /^$/,
    launch: () => ({
      args: ["acp"],
      env: {
        OPENCODE_CONFIG_CONTENT: JSON.stringify({
          share: "disabled",
          permissions: [
            { action: "*", resource: "*", effect: "deny" },
            { action: SERVER + "_*", resource: "*", effect: "allow" },
          ],
        }),
      },
    }),
    reach: "Every tool except Learnbetter’s is denied in its settings. Learnbetter hasn’t checked with a real reply that this holds.",
    plan: { says: "It depends on the service you signed in to with OpenCode: each has its own rules.", url: "https://opencode.ai/docs/providers" },
  },
  gemini: {
    name: "Gemini CLI",
    program: "gemini",
    never: /^$/,
    launch: ({ folder }) => {
      // Its settings have no variable of their own, only a file for the whole computer, which wins over the person's.
      const settings = join(folder, "gemini-settings.json");
      writeFileSync(settings, JSON.stringify({ tools: { core: ["none"] }, mcp: { allowed: [SERVER] }, hooksConfig: { enabled: false }, skills: { enabled: false } }));
      return { args: ["--acp"], env: { GEMINI_CLI_SYSTEM_SETTINGS_PATH: settings } };
    },
    reach: "Its settings allow it no tools of its own. Learnbetter hasn’t been tried with it yet, so don’t count on that.",
    plan: {
      says: "Google forbids other programs to use Gemini CLI’s sign-in with a Google account and may close accounts over it. Set Gemini CLI up with an API key instead.",
      url: "https://github.com/google-gemini/gemini-cli/blob/main/docs/resources/tos-privacy.md",
    },
  },
};
export const KINDS = Object.keys(PRESETS) as (keyof typeof PRESETS)[];
export const agentName = (kind: AgentKind) => (kind === "custom" ? "Your agent" : PRESETS[kind].name);

let path: Promise<string[]> | undefined;
/** Where programs are looked for. A window opened from the desktop doesn't have
    the folders that a terminal has, so the person's shell is asked. */
function folders(): Promise<string[]> {
  return (path ??= (async () => {
    const usual = process.platform === "win32" ? [] : [".local/bin", ".npm-global/bin", ".bun/bin", ".opencode/bin"].map((f) => join(homedir(), f)).concat("/usr/local/bin", "/opt/homebrew/bin", "/usr/bin", "/bin");
    let shell = "";
    if (process.platform !== "win32" && process.env.SHELL)
      shell = await promisify(execFile)(process.env.SHELL, ["-lc", 'printf "\\n%s" "$PATH"'], { timeout: 4000, env: cleanEnv(/^$/) as NodeJS.ProcessEnv }).then(
        ({ stdout }) => stdout.split("\n").at(-1)!,
        () => "",
      );
    return [...new Set([...(process.env.PATH ?? "").split(delimiter), ...shell.split(delimiter), ...usual])].filter(Boolean);
  })());
}
/** A program by its name, or undefined. */
export async function find(program: string): Promise<string | undefined> {
  const names = process.platform === "win32" ? [".exe", ".cmd", ".bat"].map((e) => program + e) : [program];
  for (const folder of await folders())
    for (const name of names) {
      const file = join(folder, name);
      try {
        accessSync(file, constants.X_OK);
        if (statSync(file).isFile()) return file;
      } catch {} // not here
    }
}

/** The environment without what is Learnbetter's own, and without what `never` names. */
export function cleanEnv(never: RegExp, env: Env = process.env): Env {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !/^(LEARNBETTER_|AWS_|AI_|ELEVENLABS_|OPENROUTER_|NEON_|ELECTRON_|NEXT_|__NEXT|NODE_(?!EXTRA_CA)|VAULT_|VECTOR_|ALLOWED_|APP_ORIGIN$|CHAT_URL$|INTERACTIVE_|PORT$|HOSTNAME$|DEPLOYMENT_ID$)/.test(name) && !never.test(name)));
}

const adapterFolder = (data: string, kind: AgentKind) => join(data, "agents", kind);
const adapterScript = (data: string, kind: AgentKind) => {
  const adapter = kind === "custom" ? undefined : PRESETS[kind].adapter;
  const file = adapter && join(adapterFolder(data, kind), "node_modules", adapter.package, adapter.script);
  return file && existsSync(file) ? file : undefined;
};
/** Runs a script with the Node that is part of this program. */
export const asNode = (): { command: string; env: Env } => ({ command: process.execPath, env: process.versions.electron ? { ELECTRON_RUN_AS_NODE: "1" } : {} });

export const offers = (data: string): Promise<AgentOffer[]> =>
  Promise.all(
    KINDS.map(async (agent) => {
      const { name, program, adapter, reach, plan } = PRESETS[agent];
      return { agent, name, reach, plan, installed: !!(await find(program)), ...(adapter ? { adapter: { ready: !!adapterScript(data, agent), size: adapter.size, package: adapter.package } } : {}) };
    }),
  );

/** Splits a command as a shell would, without running one: "a 'b c'" is a, b c. */
export function words(command: string): string[] {
  const out = [...command.matchAll(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g)].map(([word]) => word.replace(/"([^"]*)"|'([^']*)'/g, "$1$2"));
  return out;
}

/** How an agent is started, or why it can't be, as an Error for the person. */
export async function launchOf(data: string, agent: AgentKind, command?: string): Promise<Launch> {
  if (agent === "custom") {
    const [program, ...args] = words(command ?? "");
    if (!program) throw Error("Give the command that starts the agent, such as “opencode acp”.");
    const file = /[/\\]/.test(program) ? (existsSync(program) ? program : undefined) : await find(program);
    if (!file) throw Error(`There is no program called “${program}” on this computer.`);
    return { command: file, args, env: cleanEnv(/^$/) };
  }
  const { name, program, adapter, never, launch } = PRESETS[agent];
  const file = await find(program);
  if (!file) throw Error(`${name} isn’t on this computer. Install it and sign in there first.`);
  const folder = join(data, "agents");
  mkdirSync(folder, { recursive: true });
  const { args, env, ...rest } = launch({ program: file, folder });
  const given = { ...cleanEnv(never), PATH: (await folders()).join(delimiter), ...env };
  if (!adapter) return { command: file, args, env: given, ...rest };
  const script = adapterScript(data, agent);
  if (!script) throw Error(`${name} needs its ACP adapter first. Get it in Settings, under Models.`);
  const node = asNode();
  return { command: node.command, args: [script, ...args], env: { ...given, ...node.env }, ...rest };
}

/** Fetches an agent's adapter from npm, at the version this was made with. Its
    copy of the agent, hundreds of MB, is left out: the installed one is used. */
export async function fetchAdapter(data: string, agent: AgentKind) {
  const adapter = agent === "custom" ? undefined : PRESETS[agent].adapter;
  if (!adapter) return;
  const npm = await find("npm");
  if (!npm) throw Error("npm is needed to get the adapter. It comes with Node.js, from nodejs.org.");
  const folder = adapterFolder(data, agent);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ private: true }));
  try {
    await promisify(execFile)(npm, ["install", "--omit=optional", "--ignore-scripts", "--no-audit", "--no-fund", "--save-exact", `${adapter.package}@${adapter.version}`], {
      cwd: folder,
      timeout: 170_000,
      shell: process.platform === "win32",
      env: { ...cleanEnv(/^npm_/i), PATH: (await folders()).join(delimiter) } as unknown as NodeJS.ProcessEnv,
    });
  } catch (e: any) {
    console.error("adapter", agent, e?.code, String(e?.stderr ?? "").slice(0, 500));
    throw Error("The adapter couldn’t be fetched from npm. Check your connection and try again.");
  }
}
