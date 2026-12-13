const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { constants } = require("node:fs");
const { pathToFileURL } = require("node:url");
const { AcpClient } = require("./acp.cjs");

const cancelled = () => ({ outcome: { outcome: "cancelled" } });
const clean = (s) =>
  String(s ?? "")
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, " ")
    .slice(0, 800);
// Pinned launch recipes from the ACP registry. Discovery only inspects files.
// Resolve again at selection, then show the real path before trusting any process.
const recipes = [
  { name: "Codex", id: "codex-acp", args: [] },
  { name: "Claude Agent", id: "claude-agent-acp", args: [] },
  { name: "Gemini CLI", id: "gemini", args: ["--acp"] },
  { name: "GitHub Copilot", id: "copilot", args: ["--acp"] },
  { name: "OpenCode", id: "opencode", args: ["acp"] },
];
function validateArgs(args) {
  if (
    !Array.isArray(args) ||
    args.length > 64 ||
    args.some(
      (a) =>
        typeof a !== "string" ||
        /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(a),
    ) ||
    JSON.stringify(args).length > 4096
  )
    throw Error("Use up to 64 plain arguments and 4096 characters.");
}
async function locate(id, search = process.env.PATH || "") {
  if (!recipes.some((r) => r.id === id)) throw Error("Unknown ACP agent.");
  for (const dir of search.split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(
      dir,
      id + (process.platform === "win32" ? ".exe" : ""),
    );
    try {
      const real = await fs.realpath(candidate);
      if (
        !/[^\s]/.test(real) ||
        /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(real) ||
        !(await fs.stat(real)).isFile()
      )
        continue;
      await fs.access(real, constants.X_OK);
      return real;
    } catch {
      /* Missing or inaccessible entry */
    }
  }
  return null;
}
async function profile(selected, extra = []) {
  let executable = selected,
    args = extra;
  validateArgs(args);
  if (path.extname(selected).toLowerCase() === ".json") {
    if (extra.length)
      throw Error("Use additional arguments with an executable only.");
    const st = await fs.stat(selected);
    if (!st.isFile() || st.size > 16384)
      throw Error("Choose a small ACP profile.");
    const config = JSON.parse(await fs.readFile(selected, "utf8"));
    executable = config.command;
    args = config.args ?? [];
    if (
      !Array.isArray(args) ||
      args.length > 64 ||
      args.some((a) => typeof a !== "string" || /[\x00-\x1f]/.test(a)) ||
      Object.keys(config).some((k) => !["command", "args"].includes(k))
    )
      throw Error(
        "ACP profiles accept only command and an array of string args.",
      );
  }
  if (
    typeof executable !== "string" ||
    !path.isAbsolute(executable) ||
    /[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(executable)
  )
    throw Error("Select an executable or use its absolute path in command.");
  validateArgs(args);
  executable = await fs.realpath(executable);
  if (/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(executable))
    throw Error("Invalid executable path.");
  if (!(await fs.stat(executable)).isFile())
    throw Error("Select an executable file.");
  await fs.access(executable, constants.X_OK);
  return { executable, args };
}
function install({ ipcMain, dialog, getWindow, getFolder, index }) {
  let current,
    generation = 0,
    choosing = false;
  const active = new Map();
  const trusted = (event) => {
    const w = getWindow();
    if (
      !w ||
      w.isDestroyed() ||
      event.sender !== w.webContents ||
      !event.senderFrame ||
      event.senderFrame !== w.webContents.mainFrame ||
      event.senderFrame.url.split("#")[0] !== pathToFileURL(index).href
    )
      throw Error("Invalid agent sender");
    return w;
  };
  function reset() {
    generation++;
    const last = current;
    current = undefined;
    for (const controller of active.values()) controller.abort();
    active.clear();
    last?.client.close();
    if (last?.temporary)
      void fs
        .rm(last.temporary, { recursive: true, force: true })
        .catch(() => {});
  }
  const status = () => (current ? { name: current.name } : null);
  ipcMain.handle("acp-status", (event) => {
    trusted(event);
    return status();
  });
  ipcMain.handle("acp-disconnect", (event) => {
    trusted(event);
    reset();
  });
  ipcMain.handle("acp-discover", async (event) => {
    trusted(event);
    return Promise.all(
      recipes.map(async ({ id, name, args }) => ({
        id,
        name,
        command: [id, ...args].join(" "),
        installed: !!(await locate(id)),
      })),
    );
  });
  ipcMain.handle("acp-choose", async (event, request) => {
    const win = trusted(event);
    if (choosing) throw Error("Agent selection already open.");
    choosing = true;
    const start = generation;
    let temporary;
    try {
      let name, executable, args;
      if (request?.id !== undefined) {
        const recipe = recipes.find((r) => r.id === request.id);
        if (!recipe) throw Error("Unknown ACP agent.");
        if (request.args !== undefined)
          throw Error("Built-in agent arguments cannot be changed.");
        executable = await locate(recipe.id);
        if (!executable)
          throw Error(
            "Agent not found. Refresh the list or select the executable.",
          );
        name = recipe.name;
        args = recipe.args;
      } else {
        const extra = request?.args ?? [];
        validateArgs(extra);
        const { filePaths } = await dialog.showOpenDialog(win, {
          title: "Choose an ACP executable or saved profile",
          properties: ["openFile"],
        });
        if (!filePaths?.[0] || generation !== start) return null;
        ({ executable, args } = await profile(filePaths[0], extra));
        name = path.basename(filePaths[0]);
      }
      if (generation !== start) return null;
      trusted(event);
      const folder = getFolder();
      const choice = await dialog.showMessageBox(win, {
        type: "warning",
        title: "Trust local agent?",
        message: "Run this agent with your operating system permissions?",
        detail: [
          executable,
          args.length ? "Arguments " + JSON.stringify(args) : "",
          "Working directory — " + (folder || "new temporary folder"),
          "This process can read or change files, use the network and incur provider charges. The working directory does not limit access. Run only software and arguments you trust.",
        ]
          .filter(Boolean)
          .join("\n\n"),
        buttons: ["Cancel", "Trust and connect"],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      });
      if (choice.response !== 1 || generation !== start) return null;
      const cwd =
        folder ||
        (temporary = await fs.mkdtemp(path.join(os.tmpdir(), "filament-acp-")));
      if (generation !== start || folder !== getFolder()) return null;
      trusted(event);
      reset();
      const owner = generation;

      const client = new AcpClient({
        executable,
        args,
        cwd,
        async onPermission(params, signal) {
          if (owner !== generation || signal?.aborted || win.isDestroyed())
            return cancelled();
          const allow = params.options?.find((x) => x.kind === "allow_once");
          if (!allow || typeof allow.optionId !== "string") return cancelled();
          const tool = params.toolCall || {};
          const info = [
            clean(tool.title),
            clean(tool.kind),
            ...(tool.locations || []).slice(0, 5).map((f) => clean(f.path)),
            clean(JSON.stringify(tool.rawInput)),
          ]
            .filter(Boolean)
            .join("\n");
          const { response } = await dialog.showMessageBox(win, {
            type: "warning",
            title: "Agent permission",
            message: "Allow this action once?",
            detail: clean(name) + "\n" + cwd + "\n\n" + info,
            buttons: ["Deny", "Allow once"],
            cancelId: 0,
            defaultId: 0,
            noLink: true,
            signal,
          });
          return response === 1 && owner === generation && !signal?.aborted
            ? { outcome: { outcome: "selected", optionId: allow.optionId } }
            : cancelled();
        },
      });
      current = { name, client, temporary };
      temporary = undefined;
      return status();
    } finally {
      choosing = false;
      if (temporary)
        await fs
          .rm(temporary, { recursive: true, force: true })
          .catch(() => {});
    }
  });
  ipcMain.handle("acp-cancel", (event, id) => {
    trusted(event);
    active.get(id)?.abort();
  });
  ipcMain.handle("acp-prompt", async (event, input) => {
    trusted(event);
    const selected = current;
    if (!selected) throw Error("Choose an ACP agent in Chat settings.");
    const { id, thread, prompt } = input ?? {};
    if (
      ![id, thread].every(
        (x) => typeof x === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(x),
      ) ||
      typeof prompt !== "string" ||
      !prompt.trim() ||
      prompt.length > 128000
    )
      throw Error("Invalid or oversized agent request.");
    if (active.has(id) || active.size >= 8)
      throw Error("Too many active requests.");
    const c = new AbortController();
    active.set(id, c);
    try {
      return await selected.client.prompt({
        thread,
        prompt,
        signal: c.signal,
        onText(text) {
          if (
            current === selected &&
            active.get(id) === c &&
            !c.signal.aborted &&
            !event.sender.isDestroyed()
          )
            event.sender.send("acp-update", id, text);
        },
      });
    } finally {
      if (active.get(id) === c) active.delete(id);
    }
  });
  return reset;
}
module.exports = { install, profile, locate };
