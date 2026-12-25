// Fillament verification worker. No publish credentials, deployment or paid API calls.
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  closeSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const root = resolve(import.meta.dirname, "..");
const html = "dist/index.html";
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const hash = (file) =>
  createHash("sha256").update(readFileSync(file)).digest("hex");
const locks = ["package-lock.json", "accounts/package-lock.json"];
const git = (...args) => {
  const reply = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  return reply.status === 0 ? reply.stdout.trim() : null;
};
const integer = (v, max) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > max)
    throw Error("Expected an integer between 1 and " + max);
  return n;
};

function discover() {
  const script = json(join(root, "package.json")).scripts;
  const jobs = [];
  function register(spec, dir = "", desktop = false) {
    for (const part of spec.split("&&")) {
      const [binary, ...args] = part.trim().split(/\s+/);
      const file = args.find((x) => /\.[cm]?js$/.test(x));
      if (
        !["node", "electron"].includes(binary) ||
        !file ||
        args.some((x) => !/^[\w./-]+$/.test(x) || x.includes(".."))
      )
        throw Error("Unsupported test command " + part);
      const name =
        (dir ? dir + "-" : "") +
        file.replace(/\.[cm]?js$/, "").replaceAll("/", "-");
      if (jobs.some((job) => job.name === name))
        throw Error("Duplicate check " + name);
      jobs.push({ name, binary, args, dir, desktop });
    }
  }
  register(script.test);
  register(json(join(root, "accounts/package.json")).scripts.test, "accounts");
  register("node browser-test.mjs", "accounts");
  register(script["test:desktop"], "", true);
  return jobs;
}

function sourceSnapshot(dest) {
  // Include only Fillament source directories and code, never personal dotfiles.
  const dirs = new Set([
    "accounts",
    "ai",
    "factory",
    "computer",
    "kettlebot",
    "fixtures",
    "hosted",
    "pilot",
    "sync",
    "themes",
    "ui",
  ]);
  const docs = new Set([
    "README.md",
    "PARITY.md",
    "RESEARCH.md",
    "COVERAGE.md",
    "AUDIT.md",
    "THIRD-PARTY.txt",
  ]);
  const entries = [];
  function visit(src, rel = "") {
    for (const entry of readdirSync(src, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const n = entry.name,
        key = join(rel, n),
        path = join(src, n);
      if (n.startsWith(".") || ["dist", "node_modules", "runs"].includes(n))
        continue;
      if (entry.isDirectory() && (rel || dirs.has(n))) visit(path, key);
      else if (
        entry.isFile() &&
        (rel ||
          docs.has(n) ||
          n === "index.html" ||
          /\.(?:[mc]?[jt]sx?|json|css|sh)$/.test(n))
      ) {
        const target = join(dest, key);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(path, target);
        entries.push([key, hash(target)]);
      }
    }
  }
  visit(root);
  return createHash("sha256").update(JSON.stringify(entries)).digest("hex");
}

function linkModules(from, to) {
  for (const dir of ["", "accounts"]) {
    const modules = join(from, dir, "node_modules");
    if (existsSync(modules))
      symlinkSync(modules, join(to, dir, "node_modules"), "dir");
  }
}

const children = new Set();
let cancelled = false;
function terminate(proc) {
  const signal = (name) => {
    try {
      process.kill(-proc.pid, name);
    } catch {}
  };
  if (!proc.pid) return;
  signal("SIGTERM");
  setTimeout(() => signal("SIGKILL"), 1200).unref();
}

async function execute(argv, cwd, log, timeout, scratch, extra = {}) {
  if (cancelled) throw Error("Run cancelled");
  const start = Date.now();
  mkdirSync(scratch, { recursive: true });
  const env = {
    HOME: scratch,
    TMPDIR: scratch,
    TMP: scratch,
    TEMP: scratch,
    CI: "true",
    ...extra,
  };
  for (const key of [
    "PATH",
    "LANG",
    "TZ",
    "DISPLAY",
    "XAUTHORITY",
    "WAYLAND_DISPLAY",
    "XDG_RUNTIME_DIR",
    "CHROME",
    "NODE_EXTRA_CA_CERTS",
    "SSL_CERT_FILE",
    "HTTPS_PROXY",
    "HTTP_PROXY",
    "NO_PROXY",
    "npm_config_registry",
    "npm_config_cache",
    "ELECTRON_CACHE",
    "NODE_USE_ENV_PROXY",
    "ELECTRON_GET_USE_PROXY",
    "electron_config_cache",
  ]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const fd = openSync(log, "w", 0o600);
  let timedOut = false,
    error;
  const proc = spawn(argv[0], argv.slice(1), {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", fd, fd],
  });
  children.add(proc);
  const timer = setTimeout(() => {
    timedOut = true;
    terminate(proc);
  }, timeout);
  proc.once("error", (e) => {
    error = e.message;
  });
  const result = await new Promise((done) =>
    proc.once("close", (code, signal) => done({ code, signal })),
  );
  clearTimeout(timer);
  children.delete(proc);
  closeSync(fd);
  return {
    ...result,
    error,
    timedOut,
    elapsedMs: Date.now() - start,
    ok: result.code === 0 && !timedOut && !cancelled && !error,
  };
}

async function run() {
  const flags = Object.fromEntries(
    [
      "list",
      "help",
      "prebuilt",
      "reuse-deps",
      "desktop",
      "package",
      "diagnostics",
      "headless",
    ].map((k) => [k, { type: "boolean" }]),
  );
  for (const k of ["only", "workers", "attempts", "timeout", "out"])
    flags[k] = { type: "string" };
  const { values: o } = parseArgs({ options: flags });
  if (o.help)
    return console.log(
      "node factory/verify.mjs [--list | --only name,name] [--prebuilt | --reuse-deps] [--desktop | --package] [--diagnostics] [--headless] [--workers 1..2] [--attempts 1..2] [--timeout seconds] [--out new-directory]",
    );
  const all = discover();
  if (o.list)
    return console.log(
      all.map((j) => j.name + (j.desktop ? " (desktop)" : "")).join("\n"),
    );
  if (o.package && (o.only !== undefined || o.prebuilt || o["reuse-deps"]))
    throw Error("Packaging requires a complete locked verification");
  if (o.prebuilt && o["reuse-deps"]) throw Error("Select one build mode");
  const wanted = o.only?.split(",");
  for (const name of wanted || [])
    if (!all.some((job) => job.name === name))
      throw Error("Unknown check " + name);
  const jobs = all.filter((j) =>
    wanted ? wanted.includes(j.name) : !j.desktop || o.desktop || o.package,
  );
  const workers = integer(o.workers ?? 2, 2),
    attempts = integer(o.attempts ?? 2, 2),
    timeout = integer(o.timeout ?? 150, 1800) * 1000;
  const mode = o.prebuilt
    ? "prebuilt"
    : o["reuse-deps"]
      ? "reuse-deps"
      : "locked";
  const revision = git("rev-parse", "HEAD"),
    dirty = git("status", "--porcelain");
  const out = o.out
    ? resolve(o.out)
    : mkdtempSync(join(tmpdir(), "filament-review-"));
  if (o.out) mkdirSync(out, { mode: 0o700 });
  console.log("Evidence " + out);
  const scratch = mkdtempSync(join(tmpdir(), "filament-work-"));
  const source = join(scratch, "source"),
    build = join(scratch, "build");
  const report = {
    status: "running",
    started: new Date().toISOString(),
    mode,
    revision,
    dirty: dirty === null ? null : !!dirty,
    node: process.version,
    workers,
    attempts,
    timeoutMs: timeout,
    package: !!o.package,
    stages: [],
    artifacts: {},
    checks: jobs.map((j) => ({ ...j, status: "pending", runs: [] })),
  };
  function save() {
    writeFileSync(
      join(out, "manifest.tmp"),
      JSON.stringify(report, null, 2) + "\n",
    );
    renameSync(join(out, "manifest.tmp"), join(out, "manifest.json"));
  }
  const cancel = () => {
    cancelled = true;
    for (const c of children) terminate(c);
  };
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  async function stage(name, argv, cwd = build, env = {}) {
    const log = name + ".log";
    const res = await execute(
      argv,
      cwd,
      join(out, log),
      Math.max(timeout, 300000),
      join(scratch, "setup"),
      env,
    );
    report.stages.push({ name, argv, log, ...res });
    save();
    if (!res.ok) throw Error(name + " failed. See " + log);
  }
  function publishCandidate(path, name) {
    copyFileSync(path, join(out, name));
    report.artifacts[name] = hash(join(out, name));
  }
  try {
    report.sourceSHA256 = sourceSnapshot(source);
    report.locks = Object.fromEntries(
      locks.map((f) => [f, hash(join(source, f))]),
    );
    cpSync(source, build, { recursive: true });
    save();
    if (mode === "locked") {
      await stage("install", ["npm", "ci", "--no-audit", "--no-fund"]);
      await stage(
        "install-accounts",
        ["npm", "ci", "--no-audit", "--no-fund"],
        join(build, "accounts"),
      );
    } else linkModules(root, build);
    // Electron downloads on first resolution. Do this once before parallel workers run.
    if (
      jobs.some((j) => j.desktop) &&
      existsSync(join(build, "node_modules/electron/install.js"))
    ) {
      await stage("electron-runtime", [
        process.execPath,
        "-e",
        "require('electron')",
      ]);
    }
    if (o.prebuilt) {
      mkdirSync(join(build, "dist"));
      copyFileSync(join(root, html), join(build, html));
    } else await stage("build", ["npm", "run", "build"]);
    const artifact = join(build, html);
    if (!readFileSync(artifact).length) throw Error("Empty HTML build");
    chmodSync(artifact, 0o444);
    report.htmlSHA256 = hash(artifact);
    save();
    let index = 0;
    async function worker() {
      while (index < report.checks.length && !cancelled) {
        const job = report.checks[index++];
        job.status = "running";
        save();
        for (let n = 1; n <= attempts && !cancelled; n++) {
          const id = job.name + "-" + n,
            dir = join(scratch, id),
            log = id + ".log";
          const diagnostics = join(out, id + "-diagnostics");
          cpSync(source, dir, { recursive: true });
          linkModules(build, dir);
          mkdirSync(join(dir, "dist"));
          const page = join(dir, html);
          copyFileSync(artifact, page);
          chmodSync(page, 0o444);
          if (hash(page) !== report.htmlSHA256)
            throw Error("Build changed before " + id);
          const capture =
            o.diagnostics &&
            !job.desktop &&
            existsSync(join(dir, "node_modules/playwright-core"));
          const argv = [
            job.binary === "electron"
              ? join(dir, "node_modules/.bin/electron")
              : process.execPath,
          ];
          if (job.binary === "electron" && o.headless) {
            if (!job.args.some((arg) => arg.startsWith("--ozone-platform=")))
              argv.push("--ozone-platform=headless");
            if (!job.args.includes("--disable-gpu")) argv.push("--disable-gpu");
          }
          if (capture) argv.push("--require", join(dir, "factory/capture.cjs"));
          const res = await execute(
            [...argv, ...job.args],
            join(dir, job.dir),
            join(out, log),
            timeout,
            join(dir, ".tmp"),
            capture ? { FILAMENT_DIAGNOSTICS: diagnostics } : {},
          );
          const intact = existsSync(page) && hash(page) === report.htmlSHA256;
          job.runs.push({ ...res, log, intact, argv: [...argv, ...job.args] });
          if (res.ok && intact) {
            job.status = n === 1 ? "passed" : "flaky";
            rmSync(diagnostics, { recursive: true, force: true });
          } else job.status = "failed";
          rmSync(dir, { recursive: true, force: true });
          save();
          console.log(job.status, id, res.elapsedMs + "ms");
          if (job.status !== "failed" || !intact || res.error) break;
        }
      }
    }
    await Promise.all(
      Array.from({ length: workers }, async () => {
        try {
          await worker();
        } catch (e) {
          cancel();
          report.error ??= e.message;
        }
      }),
    );
    if (report.error) throw Error(report.error);
    if (cancelled) throw Error("Verification cancelled");
    if (
      hash(artifact) !== report.htmlSHA256 ||
      locks.some((k) => hash(join(build, k)) !== report.locks[k])
    )
      throw Error("Build or dependency locks changed");
    if (report.checks.some((j) => j.status !== "passed"))
      throw Error("Failed or flaky checks require review");
    if (o.package) {
      await stage("package-linux", ["bash", "package-linux.sh"]);
      const archives = readdirSync(build).filter((x) =>
        /^Fillament-.*-linux-x64\.tar\.gz$/.test(x),
      );
      if (archives.length !== 1) throw Error("Expected a single Linux archive");
      const archive = archives[0],
        dir = join(scratch, "extracted");
      mkdirSync(dir);
      await stage("extract", ["tar", "xzf", join(build, archive), "-C", dir]);
      const app = join(dir, "Fillament/resources/app");
      if (
        hash(join(app, html)) !== report.htmlSHA256 ||
        hash(artifact) !== report.htmlSHA256
      )
        throw Error("Linux build does not match tested HTML");
      await stage(
        "runtime",
        [
          "./fillament",
          "-e",
          'require("fs").accessSync("resources/app/electron.cjs"); console.log(process.versions.electron)',
        ],
        join(dir, "Fillament"),
        { ELECTRON_RUN_AS_NODE: "1" },
      );
      publishCandidate(join(build, archive), archive);
      publishCandidate(artifact, "Fillament.html");
      publishCandidate(artifact, "client.html");
      if (
        report.artifacts["Fillament.html"] !== report.htmlSHA256 ||
        report.artifacts["client.html"] !== report.htmlSHA256
      )
        throw Error("Client hash mismatch");
    }
    report.status = o.package
      ? "review-required"
      : wanted || mode !== "locked"
        ? "partial-pass"
        : "verified";
  } catch (error) {
    report.status = "blocked";
    report.error = error.message;
    process.exitCode = 1;
  } finally {
    report.finished = new Date().toISOString();
    report.elapsedMs = Date.parse(report.finished) - Date.parse(report.started);
    save();
    const lines = [
      "# Fillament verification",
      "",
      "**" + report.status + "**",
      "",
      report.error || "",
      "",
      "Revision " +
        (revision || "unavailable") +
        " · " +
        mode +
        " · " +
        report.elapsedMs +
        " ms",
      "",
      "HTML SHA-256 " + (report.htmlSHA256 || "unavailable"),
      "",
      "| Check | Result | Attempts |",
      "|---|---|---|",
      ...report.checks.map(
        (j) =>
          "| " +
          j.name +
          " | " +
          j.status +
          " | " +
          j.runs
            .map((r) => "[" + r.elapsedMs + " ms](" + r.log + ")")
            .join(", ") +
          " |",
      ),
      "",
      "## Reviewer handoff",
      "",
      "- [ ] Compare behaviour and changed tests with the issue and synthetic fixture.",
      "- [ ] Check privacy, process access, network calls, migrations and costs.",
      "- [ ] Review failing or flaky logs and available diagnostics. Partial runs cannot authorize a release.",
      "- [ ] Verify the manifest, record the rollback revision and obtain release approval before publishing.",
      "",
    ];
    writeFileSync(join(out, "REVIEW.md"), lines.join("\n"));
    rmSync(scratch, { recursive: true, force: true });
    console.log(report.status, report.error || "");
  }
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  run().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
