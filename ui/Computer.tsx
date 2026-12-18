import { useState, useEffect, useRef } from "react";
import {
  Monitor,
  AppWindow,
  CheckCircle2,
  CircleAlert,
  LoaderCircle,
  SquareTerminal,
  Maximize2,
  Globe,
  X,
  Download,
  GitBranch,
  ChevronRight,
  KeyRound,
  Clock3,
  Notebook,
  ShieldCheck,
  History,
  Play,
  Pause,
} from "lucide-react";
import "./computer.css";
export const planComputer = (window as any).slate?.computer;
const hosted =
  !!planComputer || !!document.querySelector('meta[name="kettle-computer"]');
let access = planComputer ? "desktop" : "";
type Config = {
  app: boolean;
  resume: boolean;
  online: boolean;
  dev: boolean;
  ref: string;
  paths: string;
  suite: "node" | "python";
  vm: boolean;
  task: string;
  note: string;
  repo: string;
  model: string;
  interval: number;
  token: string;
};
type State = Config & {
  running: boolean;
  appAvailable: boolean;
  appRemaining: number;
  hasWorkspace: boolean;
  steps: string[];
  vmAvailable: boolean;
  remaining: number;
  rev: number;
  connected: boolean;
  next: number;
  history: {
    app?: boolean;
    preview?: string;
    steps?: string[];
    dev?: boolean;
    patch?: string;
    sha?: string;
    repo?: string;
    vm?: boolean;
    time: number;
    text: string;
    ok: boolean;
  }[];
};
function downloadPatch(diff: string, sha?: string) {
  saveFile(
    new Blob([diff], { type: "text/plain;charset=utf-8" }),
    "kettle-" + (sha?.match(/^[a-f0-9]{7,12}/i)?.[0] || "changes") + ".patch",
  );
}
function saveFile(file: Blob, filename: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function developmentError(c: Config, github: boolean) {
  if (!c.dev && !(c.app && github)) return "";
  if (!/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(c.repo))
    return "Enter the GitHub owner and repository.";
  if (!c.ref.trim() || /\s/.test(c.ref))
    return "Enter a branch or a commit SHA.";
  if (c.app) return "";
  const paths = c.paths.replace(/\n+$/, "").split("\n");
  if (!c.paths.trim())
    return "List the source files and tests needed for this task.";
  if (paths.length > 24) return "Include at most 24 files.";
  if (
    paths.some((path) =>
      path
        .split("/")
        .some((part) => !part || part.startsWith(".") || /\s|\\/.test(part)),
    )
  )
    return "Use relative paths without spaces, hidden files or empty lines.";
  if (new Set(paths).size !== paths.length) return "List each file only once.";
  return "";
}
async function post(
  id: string,
  op: string,
  rev?: number,
  config?: Config & { name: string },
  profileId?: string,
): Promise<Response> {
  if (planComputer) {
    const result = await planComputer({ id, op, rev, config, profileId });
    return op === "download" ? new Response(result) : Response.json(result);
  }
  const res = await fetch("/computer", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + access,
    },
    body: JSON.stringify({ id, op, rev, config }),
  });
  if (!res.ok)
    throw Error(
      res.status === 403
        ? "Check the connection key."
        : "Check the settings, refresh the computer or try again after the run limit resets.",
    );
  return res;
}
async function request(...args: Parameters<typeof post>): Promise<State> {
  return (await post(...args)).json();
}
function AppPreview({ png }: { png: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const src = "data:image/png;base64," + png;
  return (
    <>
      <button
        className="kc-snapshot"
        aria-label="Enlarge screenshot"
        onClick={() => dialog.current?.showModal()}
      >
        <img loading="lazy" alt="App in the test browser" src={src} />
        <Maximize2 />
      </button>
      <dialog aria-label="App screenshot" className="kc-zoom" ref={dialog}>
        <button
          aria-label="Close screenshot"
          onClick={() => dialog.current?.close()}
        >
          <X />
        </button>
        <img loading="lazy" alt="App in the test browser" src={src} />
      </dialog>
    </>
  );
}
function Steps({ steps, live = false }: { steps: string[]; live?: boolean }) {
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (live && list.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [live, steps.length]);
  return (
    <ol
      ref={list}
      className="kc-steps"
      aria-label="Build steps"
      aria-live={live ? "polite" : "off"}
    >
      {steps.map((step, i) => (
        <li key={i}>{step}</li>
      ))}
    </ol>
  );
}
export async function disconnectBot(id: string) {
  if (!hosted) return true;
  try {
    const profile = planComputer
      ? (await (window as any).slate.chatgpt.status()).profileId
      : undefined;
    await request(id, "revoke", undefined, undefined, profile);
    return true;
  } catch {
    alert(
      "Connect to the computer before deleting this bot so its schedule can be stopped.",
    );
    return false;
  }
}
export function Computer({
  id,
  name,
  planModel,
  profileId,
}: {
  id: string;
  name: string;
  planModel?: string;
  profileId?: string;
}) {
  const assignment = useRef<HTMLTextAreaElement>(null);
  const [open, toggle] = useState(false),
    [github, fromGitHub] = useState(false),
    [pin, setPin] = useState(""),
    [s, set] = useState<State>(),
    [c, change] = useState<Config>(),
    [busy, wait] = useState(false),
    [err, error] = useState(""),
    [dirty, mark] = useState(false);
  async function send(op: string) {
    wait(true);
    error("");
    try {
      if (pin) {
        access = pin.trim();
        setPin("");
      }
      if (op === "download") {
        const response = await post(id, op, s?.rev, undefined, profileId);
        saveFile(await response.blob(), "kettle-workspace.tar.gz");
        return;
      }
      const b = await request(
        id,
        op,
        s?.rev,
        c && op === "save"
          ? {
              ...c,
              interval: c.app ? 0 : c.interval,
              paths: c.paths.replace(/\n+$/, ""),
              name,
            }
          : undefined,
        profileId,
      );
      set(b);
      if (op !== "run" && op !== "poll") {
        fromGitHub(!!b.app && !!b.repo && !b.resume);
        change({
          app: !!b.app,
          online: !!b.app && !!b.online,
          resume: !!b.app && !!b.resume,
          vm: b.vm,
          dev: !!b.dev,
          paths: b.paths || "",
          ref: b.ref || "main",
          suite: b.suite || "node",
          task: b.task,
          note: b.note,
          repo: b.repo,
          model: planComputer ? planModel || "" : b.model,
          interval: b.interval,
          token: "",
        });
        mark(!!planComputer && !!b.task && b.model !== planModel);
      }
    } catch (e) {
      error((e as Error).message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    if (open && hosted && access && !s) void send("get");
  }, [open]);
  useEffect(() => {
    if (!open || !s || (!s.running && !s.next)) return;
    let alive = true;
    const t = setInterval(
      () => {
        if (!busy)
          request(id, "get", undefined, undefined, profileId)
            .then((v) => {
              if (alive) set({ ...v, rev: s.rev });
            })
            .catch(() => {
              if (alive) error("Disconnected. Refresh to reconnect.");
            });
      },
      s.running ? 1000 : 15000,
    );
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [open, s, busy, id]);
  function patch(x: Partial<Config>) {
    change((v) => ({ ...v!, ...x }));
    mark(true);
  }
  const devError = c ? developmentError(c, github) : "";
  const ready = c?.app ? s?.appAvailable : s?.vmAvailable;
  const recent = s?.history.find((h) => h.app);
  function chooseApp(source: "blank" | "git" | "saved") {
    fromGitHub(source === "git");
    patch({
      app: true,
      vm: true,
      dev: false,
      online: false,
      resume: source === "saved",
      interval: 0,
      repo: source === "git" ? c?.repo || "" : "",
      ref: source === "git" ? c?.ref || "main" : "main",
      token: "",
      paths: "",
    });
  }
  function continueProject() {
    chooseApp("saved");
    requestAnimationFrame(() => {
      assignment.current?.focus();
      assignment.current?.select();
    });
  }
  const branch = c && (
    <label>
      Branch or commit SHA
      <input
        autoCapitalize="none"
        spellCheck={false}
        value={c.ref}
        placeholder="main"
        onChange={(e) => patch({ ref: e.target.value })}
      />
    </label>
  );
  const repository = c && (
    <label>
      Repository
      <input
        value={c.repo}
        placeholder="owner/repository"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(e) => patch({ repo: e.target.value, token: "" })}
      />
    </label>
  );
  const status = s?.running
    ? "Running"
    : s?.next
      ? "Scheduled"
      : s
        ? "Idle"
        : "Offline";
  return (
    <div className="kc">
      <button
        className="kc-title"
        aria-expanded={open}
        aria-label="Bot computer"
        onClick={() => toggle(!open)}
      >
        <Monitor />
        Bot computer <small>{status}</small>
        <ChevronRight />
      </button>
      {open && (
        <section>
          {!hosted ? (
            <p>
              Start the private Kettle runner and open its address to manage
              this bot’s computer. This copy is offline.
            </p>
          ) : planComputer && (!s || !c) ? (
            <p>Connect your ChatGPT plan below, then reopen Bot computer.</p>
          ) : !s || !c ? (
            <>
              <p>
                Connect to your private runner. The connection key stays in this
                tab until you reload.
              </p>
              <input
                aria-label="Connection key"
                type="password"
                autoComplete="off"
                placeholder="Connection key"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
              />
              <button disabled={busy} onClick={() => send("get")}>
                Connect
              </button>
            </>
          ) : (
            <>
              <p>
                {name} ·{" "}
                {s.next
                  ? "Next run " + new Date(s.next).toLocaleString()
                  : "Manual runs only"}
              </p>
              {(s.hasWorkspace ||
                (s.app && s.running) ||
                (recent && c.app)) && (
                <div className="kc-project">
                  {s.app && s.running ? (
                    <>
                      <div className="kc-app-status" role="status">
                        <LoaderCircle className="kc-spin" />
                        Building app
                      </div>
                      <Steps
                        live
                        steps={
                          s.steps?.length ? s.steps : ["Starting computer…"]
                        }
                      />
                    </>
                  ) : (
                    <>
                      <div className="kc-app-status">
                        {recent ? (
                          recent.ok ? (
                            <>
                              <CheckCircle2 className="kc-ok" />
                              Checks passed
                            </>
                          ) : (
                            <>
                              <CircleAlert className="kc-warn" />
                              Needs attention
                            </>
                          )
                        ) : (
                          <>
                            <AppWindow />
                            Saved workspace
                          </>
                        )}
                        {recent && (
                          <small>
                            {new Date(recent.time).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </small>
                        )}
                      </div>
                      {recent?.preview && <AppPreview png={recent.preview} />}
                      {recent && <div className="kc-result">{recent.text}</div>}
                      {recent?.steps?.length ? (
                        <details>
                          <summary>
                            <SquareTerminal />
                            Build log <small>{recent.steps.length} steps</small>
                          </summary>
                          <Steps steps={recent.steps} />
                        </details>
                      ) : null}
                      {s.hasWorkspace && (
                        <div className="kc-actions">
                          <button
                            aria-label="Continue project"
                            className="kc-main"
                            disabled={busy || s.running || !s.appAvailable}
                            onClick={continueProject}
                          >
                            Continue project
                          </button>
                          <button
                            disabled={busy || s.running}
                            aria-label="Download workspace"
                            title="Download workspace (.tar.gz)"
                            onClick={() => send("download")}
                          >
                            <Download />
                            Download
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
              <label>
                Assignment
                {c.app ? (
                  <textarea
                    ref={assignment}
                    value={c.task}
                    maxLength={2000}
                    placeholder={
                      c.resume
                        ? "What should change in this app?"
                        : "Describe the app and how to test it…"
                    }
                    onChange={(e) => patch({ task: e.target.value })}
                  />
                ) : (
                  <input
                    placeholder={
                      c.dev
                        ? "Fix the failing tests"
                        : "Summarise outstanding tasks"
                    }
                    value={c.task}
                    maxLength={2000}
                    onChange={(e) => patch({ task: e.target.value })}
                  />
                )}
              </label>
              <div className="kc-rows">
                <details>
                  <summary>
                    <Monitor />
                    Execution{" "}
                    <small>
                      {c.app
                        ? "Build app"
                        : c.dev
                          ? "Development"
                          : c.vm
                            ? "Modal microVM"
                            : "Local"}
                    </small>
                  </summary>
                  <div className="kc-actions">
                    <button
                      aria-pressed={!c.vm}
                      onClick={() =>
                        patch({
                          vm: false,
                          dev: false,
                          app: false,
                          online: false,
                          resume: false,
                        })
                      }
                    >
                      Local
                    </button>
                    <button
                      aria-pressed={c.vm && !c.dev && !c.app}
                      disabled={!s.vmAvailable}
                      onClick={() =>
                        patch({
                          vm: true,
                          dev: false,
                          app: false,
                          online: false,
                          resume: false,
                        })
                      }
                    >
                      Modal microVM
                    </button>
                    <button
                      aria-pressed={c.dev}
                      disabled={!s.vmAvailable}
                      onClick={() =>
                        patch({
                          vm: true,
                          dev: true,
                          app: false,
                          online: false,
                          resume: false,
                        })
                      }
                    >
                      <GitBranch />
                      Remote development
                    </button>
                    <button
                      aria-pressed={c.app}
                      disabled={!s.appAvailable}
                      onClick={() => {
                        if (!c.app) chooseApp("blank");
                      }}
                    >
                      <AppWindow />
                      Build app
                    </button>
                  </div>
                  <p>
                    {!s.appAvailable && !c.dev && (!c.vm || c.app)
                      ? "App builds require Modal and KETTLE_ENABLE_APPS=1 on the host."
                      : !ready
                        ? "This mode is disabled on this host."
                        : c.app
                          ? Math.min(s.appRemaining, s.remaining) +
                            " of 2 app starts left across all bots today (UTC)."
                          : s.remaining +
                            " of 24 remote starts left across all bots today (UTC)."}
                  </p>
                  {c.app ? (
                    <>
                      <div
                        role="group"
                        aria-label="Project source"
                        className="kc-source-picker kc-actions"
                      >
                        <button
                          aria-pressed={!c.resume && !github}
                          onClick={() => chooseApp("blank")}
                        >
                          New app
                        </button>
                        <button
                          aria-pressed={github}
                          onClick={() => chooseApp("git")}
                        >
                          GitHub
                        </button>
                        {s.hasWorkspace && (
                          <button
                            aria-pressed={c.resume}
                            onClick={() => chooseApp("saved")}
                          >
                            Continue
                          </button>
                        )}
                      </div>
                      {github ? (
                        <>
                          {repository}
                          {branch}
                          <p>
                            Import the full project. For private code, add a
                            read-only Contents token under Secrets.
                          </p>
                          {devError && <p role="status">{devError}</p>}
                        </>
                      ) : (
                        <p>
                          {c.resume
                            ? "Continue from the latest saved workspace."
                            : "Start with an empty workspace."}
                        </p>
                      )}
                      {s.hasWorkspace && !c.resume && (
                        <p>
                          Download the current workspace before replacing it.
                        </p>
                      )}
                      <button
                        role="switch"
                        aria-label="Internet access"
                        aria-checked={c.online}
                        className="kc-internet"
                        onClick={() => patch({ online: !c.online })}
                      >
                        <Globe />
                        Internet access <span aria-hidden="true" />
                      </button>
                      <p className={c.online ? "kc-warn" : ""}>
                        {c.online
                          ? "Full outbound access. Code and dependencies could send project files to external sites."
                          : "Offline by default. Allow Internet access for npm installs."}
                      </p>
                      <p>
                        Modal runs the project for up to 15 minutes per build.
                        {planComputer ? "ChatGPT" : "Ollama"} receives the
                        assignment, source and command output. Cloud usage can
                        incur charges.
                      </p>
                    </>
                  ) : c.dev ? (
                    <>
                      <p>
                        {planComputer ? "ChatGPT" : "Ollama"} receives your
                        assignment, selected files and test output. Modal tests
                        the edited files in a fresh offline VM. Review the patch
                        in Run history. Nothing is pushed.
                      </p>
                      {repository}
                      {branch}
                      <label>
                        Repository files
                        <textarea
                          spellCheck={false}
                          autoCapitalize="none"
                          placeholder={
                            c.suite === "node"
                              ? "src/math.js\ntest/math.test.js"
                              : "maths.py\ntest_maths.py"
                          }
                          value={c.paths}
                          onChange={(e) => patch({ paths: e.target.value })}
                        />
                      </label>
                      <p>
                        List existing source files, tests and dependencies. One
                        path per line, up to 24 files and 96 KiB total. Omit
                        secrets.
                      </p>
                      {devError && <p role="status">{devError}</p>}
                      <div
                        className="kc-actions"
                        role="group"
                        aria-label="Test suite"
                      >
                        <button
                          aria-pressed={c.suite === "node"}
                          onClick={() => patch({ suite: "node" })}
                        >
                          Node.js
                        </button>
                        <button
                          aria-pressed={c.suite === "python"}
                          onClick={() => patch({ suite: "python" })}
                        >
                          Python
                        </button>
                      </div>
                      <code className="kc-command">
                        {c.suite === "node"
                          ? "node --test"
                          : "python -m unittest discover"}
                      </code>
                    </>
                  ) : (
                    c.vm && (
                      <p>
                        A fresh VM runs Python for each assignment. Modal
                        receives the assignment, working file, issue titles and
                        generated code. Usage can incur charges.
                      </p>
                    )
                  )}
                  {planComputer ? (
                    <p>
                      ChatGPT · {planModel} · Schedules run while this computer
                      is connected in Kettle. Assignment data goes to ChatGPT.
                    </p>
                  ) : (
                    c.vm && (
                      <label>
                        Ollama model
                        <input
                          value={c.model}
                          placeholder={
                            c.app
                              ? "Required to build the app"
                              : c.dev
                                ? "Required for editing"
                                : "Required for Python generation"
                          }
                          onChange={(e) => patch({ model: e.target.value })}
                        />
                      </label>
                    )
                  )}
                  {c.dev && (
                    <p>
                      Up to two attempts per run. Cloud usage can incur charges.
                      For private repositories, set a token under Secrets.
                    </p>
                  )}
                </details>
                {!c.app && (
                  <details>
                    <summary>
                      <Clock3 />
                      Schedule{" "}
                      <small>
                        {c.interval
                          ? c.interval === 24
                            ? "Daily"
                            : c.interval === 1
                              ? "Hourly"
                              : "Every 6 hours"
                          : "Manual"}
                      </small>
                    </summary>
                    <p>
                      Runs while the host is online, even with chat closed. Up
                      to 24 runs per UTC day.
                    </p>
                    <div className="kc-actions">
                      {[0, 1, 6, 24].map((n, i) => (
                        <button
                          key={n}
                          aria-pressed={c.interval === n}
                          onClick={() => patch({ interval: n })}
                        >
                          {["Manual", "1 hr", "6 hr", "Daily"][i]}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
                <details>
                  <summary>
                    <Notebook />
                    Bot vault <small>{c.note ? "1 file" : "Empty"}</small>
                  </summary>
                  <p>
                    {c.dev || c.app
                      ? "This working file stays out of remote development runs."
                      : "Private working file for this bot. Personal notes are never imported automatically."}
                  </p>
                  <textarea
                    aria-label="Working file"
                    placeholder="- [ ] Review open issues"
                    value={c.note}
                    maxLength={16000}
                    onChange={(e) => patch({ note: e.target.value })}
                  />
                </details>
                <details>
                  <summary>
                    <KeyRound />
                    Secrets{" "}
                    <small>
                      {s.connected && s.repo === c.repo
                        ? "GitHub linked"
                        : "None"}
                    </small>
                  </summary>
                  {c.app && !github ? (
                    <p>No GitHub credentials are needed for this project.</p>
                  ) : (
                    <>
                      {c.dev || c.app ? (
                        <p>
                          Use a fine-grained token with read-only Contents
                          access to {c.repo || "the selected repository"}.
                          Public files need no token. This mode does not fetch
                          issues.
                        </p>
                      ) : (
                        <>
                          <p>
                            Grant read access to open issues. Use a
                            fine-grained, read-only token for one repository.
                            Leave the token blank for public issues.
                          </p>
                          {repository}
                        </>
                      )}
                      <label>
                        GitHub token
                        <input
                          autoComplete="off"
                          type="password"
                          value={c.token}
                          placeholder={
                            s.connected && s.repo === c.repo
                              ? "Saved · enter to replace"
                              : "Optional"
                          }
                          onChange={(e) => patch({ token: e.target.value })}
                        />
                      </label>
                    </>
                  )}
                  {s.connected && (
                    <button onClick={() => send("revoke")}>
                      Remove access and pause
                    </button>
                  )}
                </details>
                <details>
                  <summary>
                    <ShieldCheck />
                    Permissions{" "}
                    <small>
                      {c.app && c.online
                        ? "Internet on"
                        : c.vm
                          ? "Offline VM"
                          : "Read only"}
                    </small>
                  </summary>
                  <p>
                    {c.app
                      ? "The bot can edit project files, run terminal commands and launch a browser in its VM. No personal notes, GitHub credentials or Factory approvals are sent to the VM."
                      : c.dev
                        ? (planComputer ? "ChatGPT" : "Ollama") +
                          " and Modal receive selected repository files. The VM gets no GitHub credentials, personal vault access or permission to push, merge or approve Factory work."
                        : c.vm
                          ? "Python runs in a disposable VM with outbound networking blocked. No GitHub credentials, personal vault mount or Factory approvals."
                          : "Can read the working file and configured issues, then save reports. No shell, purchases or Factory approvals."}
                  </p>
                  {!planComputer && !c.vm && (
                    <>
                      <label>
                        Ollama model
                        <input
                          placeholder="Built-in task digest"
                          value={c.model}
                          onChange={(e) => patch({ model: e.target.value })}
                        />
                      </label>
                      <p>
                        A configured model receives your assignment, working
                        file and issues. Leave blank for a task list without AI.
                      </p>
                    </>
                  )}
                </details>
                <details>
                  <summary>
                    <History />
                    Run history <small>{s.history.length}</small>
                  </summary>
                  {s.history.length ? (
                    s.history.map((h, i) => (
                      <article key={h.time}>
                        <small>
                          {h.app
                            ? "App · "
                            : h.dev
                              ? "Dev · "
                              : h.vm
                                ? "Modal · "
                                : ""}
                          {h.ok ? "Completed" : "Failed"} ·{" "}
                          {new Date(h.time).toLocaleString()}
                        </small>
                        {h.app && h.preview && <AppPreview png={h.preview} />}
                        {h.app && h.steps?.length ? (
                          <details>
                            <summary>
                              <SquareTerminal />
                              Build log <small>{h.steps.length} steps</small>
                            </summary>
                            <Steps steps={h.steps} />
                          </details>
                        ) : null}
                        {(h.dev || h.app) && h.repo && (
                          <div className="kc-source">
                            <GitBranch />
                            {h.repo}
                            {h.sha && (
                              <code title={h.sha}>{h.sha.slice(0, 10)}</code>
                            )}
                          </div>
                        )}
                        <div className="kc-report">
                          {h.text
                            .split("\n")
                            .map((line, j) =>
                              /^#{1,4} /.test(line) ? (
                                <strong key={j}>
                                  {line.replace(/^#+ /, "")}
                                </strong>
                              ) : line.trim() ? (
                                <div key={j}>
                                  {line
                                    .replace(/^- \[ \] /, "○  ")
                                    .replace(/^- /, "•  ")}
                                </div>
                              ) : null,
                            )}
                        </div>
                        {h.patch && (
                          <>
                            <details className="kc-review">
                              <summary>Review patch</summary>
                              <pre tabIndex={0}>
                                {h.patch
                                  .trimEnd()
                                  .split("\n")
                                  .map((line, j) => (
                                    <span
                                      key={j}
                                      className={
                                        line.startsWith("+") &&
                                        !line.startsWith("+++ ")
                                          ? "kc-added"
                                          : line.startsWith("-") &&
                                              !line.startsWith("--- ")
                                            ? "kc-deleted"
                                            : line.startsWith("@@")
                                              ? "kc-hunk"
                                              : ""
                                      }
                                    >
                                      {line}
                                    </span>
                                  ))}
                              </pre>
                            </details>
                            <button
                              onClick={() => downloadPatch(h.patch!, h.sha)}
                            >
                              <Download />
                              Download patch
                            </button>
                          </>
                        )}
                      </article>
                    ))
                  ) : (
                    <p>
                      No reports yet. Save an assignment and run it once to get
                      started.
                    </p>
                  )}
                </details>
              </div>
              {c.app && (
                <p className="kc-billing">
                  Manual build ·{" "}
                  {c.resume ? "Saved workspace" : github ? "GitHub" : "New app"}{" "}
                  · {c.online ? "Internet on" : "Offline"}
                </p>
              )}
              <div className="kc-actions">
                <button
                  disabled={
                    busy ||
                    s.running ||
                    !dirty ||
                    !c.task.trim() ||
                    !!devError ||
                    (c.vm &&
                      (!ready ||
                        !c.model.trim() ||
                        (c.resume && !s.hasWorkspace)))
                  }
                  onClick={() => send("save")}
                >
                  Save
                </button>
                <button
                  disabled={
                    busy ||
                    dirty ||
                    s.running ||
                    !s.rev ||
                    !!devError ||
                    (c.vm &&
                      (!ready ||
                        !s.remaining ||
                        (c.app && !s.appRemaining) ||
                        !c.model.trim() ||
                        (c.resume && !s.hasWorkspace)))
                  }
                  onClick={() => send("run")}
                >
                  <Play /> Run now
                </button>
                {(s.next > 0 || s.running) && (
                  <button onClick={() => send("pause")}>
                    <Pause />
                    Pause
                  </button>
                )}
              </div>
              <div className="kc-actions">
                <button disabled={busy} onClick={() => send("get")}>
                  Refresh
                </button>
                <button
                  onClick={() => {
                    if (
                      confirm(
                        "Pause all bots on this runner and cancel their active runs?",
                      )
                    )
                      send("pauseAll");
                  }}
                >
                  Pause all bots
                </button>
              </div>
            </>
          )}
          {err && <p role="alert">{err}</p>}
        </section>
      )}
    </div>
  );
}
