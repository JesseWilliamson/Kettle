#!/usr/bin/env node
// Single issue, two attempts, explicit local tools. Never writes to the source repo.
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  lstatSync,
  realpathSync,
  mkdirSync,
} from "node:fs";
import { join, isAbsolute } from "node:path";
import { tmpdir } from "node:os";
import { parseArgs } from "node:util";

const usage =
  "node pilot/run.mjs --issue issue.json --worker '[\"/absolute/worker\"]' --reviewer '[\"/absolute/reviewer\"]' [--out /path/to/reports]";
const check = (condition, message) => {
  if (!condition) throw new Error(message);
};
function command(raw) {
  const argv = JSON.parse(raw);
  check(
    Array.isArray(argv) &&
      argv.every((a) => typeof a === "string") &&
      argv[0] &&
      isAbsolute(argv[0]),
    "Commands must be JSON argument arrays with an absolute executable path",
  );
  return [realpathSync(argv[0]), ...argv.slice(1)];
}
const nonblank = (s) => typeof s === "string" && s.trim().length > 0;
function issueFrom(file) {
  const { title, acceptance, files } = JSON.parse(readFileSync(file, "utf8"));
  check(
    nonblank(title) &&
      Array.isArray(acceptance) &&
      acceptance.length &&
      acceptance.every(nonblank),
    "Provide a title and acceptance criteria",
  );
  check(
    Array.isArray(files) &&
      files.length &&
      files.every(
        (f) =>
          nonblank(f) &&
          (!f.includes("/") || /^(?:ui|ai|sync|themes)\//.test(f)) &&
          f !== "themes/check.cjs" &&
          (!f.endsWith(".md") ||
            /^(?:README|PARITY|RESEARCH|COVERAGE|AUDIT)\.md$/.test(f) ||
            f.includes("/")) &&
          /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*(?:\/[a-zA-Z0-9_][a-zA-Z0-9_.-]*)*\.(?:tsx?|jsx?|css|md|cjs|mjs)$/.test(
            f,
          ) &&
          !/(?:test|spec|fixture|snapshot|e2e|migration|billing|payment|factory|pilot|node_modules|^accounts\/|^hosted\/|^dist\/|\.config\.)/i.test(
            f,
          ),
      ),
    "Only explicit source or documentation paths are allowed. Tests, fixtures, infrastructure and billing are protected",
  );
  return { title, acceptance, files };
}
const env = Object.fromEntries(
  [
    "PATH",
    "HOME",
    "LANG",
    "TMPDIR",
    "DISPLAY",
    "XDG_RUNTIME_DIR",
    "XAUTHORITY",
    "CHROME",
  ]
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
);
Object.assign(env, {
  GIT_TERMINAL_PROMPT: "0",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  CI: "true",
});
const git = (cwd, ...args) =>
  execFileSync(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "user.name=Kettle Pilot",
      "-c",
      "user.email=pilot@localhost",
      ...args,
    ],
    {
      cwd,
      env,
      encoding: "utf8",
      maxBuffer: 4 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
const names = (s) => s.split("\0").filter(Boolean);
function assertScope(dir, base, issue) {
  check(
    git(dir, "rev-parse", "HEAD").trim() === base,
    "Worker cannot change HEAD",
  );
  const changed = new Set([
    ...names(git(dir, "diff", "--no-renames", "--name-only", "-z", base)),
    ...names(
      git(dir, "diff", "--cached", "--no-renames", "--name-only", "-z", base),
    ),
    ...names(git(dir, "ls-files", "--others", "-z")),
  ]);
  check(changed.size, "No changes to review");
  for (const f of changed) {
    check(issue.files.includes(f), "Outside issue scope: " + f);
    let cur = dir;
    for (const part of f.split("/")) {
      cur = join(cur, part);
      check(!lstatSync(cur).isSymbolicLink(), "Symlinks are disallowed");
    }
    check(
      lstatSync(cur).isFile() && lstatSync(cur).size <= 2 * 1024 * 1024,
      "Expected a small regular file",
    );
  }
  git(dir, "add", "--", ...changed);
  const staged = names(
    git(dir, "diff", "--cached", "--no-renames", "--name-only", "-z", base),
  );
  check(
    staged.length && staged.every((f) => issue.files.includes(f)),
    "Invalid candidate",
  );
  const patch = git(
    dir,
    "diff",
    "--no-color",
    "--no-renames",
    "--cached",
    "--binary",
    base,
  );
  check(
    Buffer.byteLength(patch) <= 512 * 1024 &&
      !/^GIT binary patch|^(old|new) mode |^new file mode (?!100644)/m.test(
        patch,
      ),
    "Oversized patch, binary data or permission change",
  );
  return patch;
}
let interrupted = false;
let stop;
for (const sig of ["SIGTERM", "SIGINT"])
  process.on(sig, () => {
    interrupted = true;
    stop?.();
  });
async function execute(cmd, cwd, input, stage, log, timeout = 10 * 60_000) {
  check(!interrupted, "Interrupted");
  const child = spawn(cmd[0], cmd.slice(1), {
    cwd,
    env,
    detached: true,
    stdio: ["pipe", "pipe", "pipe"],
  });
  let out = "",
    err = "",
    problem;
  const terminate = () => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
  };
  stop = terminate;
  const timer = setTimeout(() => {
    problem = "timeout";
    terminate();
  }, timeout);
  const capture = (data) => {
    if (out.length + err.length + data.length > 2_000_000) {
      problem = "output limit exceeded";
      terminate();
      return "";
    }
    return data;
  };
  child.stdout.setEncoding("utf8").on("data", (d) => {
    out += capture(d);
  });
  child.stderr.setEncoding("utf8").on("data", (d) => {
    err += capture(d);
  });
  child.stdin.on("error", () => {});
  child.stdin.end(input ? JSON.stringify(input) + "\n" : "");
  const start = Date.now();
  let code;
  try {
    code = await new Promise((resolve, reject) => {
      child.on("error", reject);
      child.on("close", resolve);
    });
  } finally {
    stop = undefined;
    clearTimeout(timer);
    terminate();
    log(stage + ".log", out + "\n" + err);
    log(stage + ".json", { code, durationMs: Date.now() - start, problem });
  }
  check(
    !interrupted && !problem && Number.isInteger(code),
    stage + " stopped: " + (problem || "interrupted"),
  );
  return { code, out, feedback: out.slice(-5000) + "\n" + err.slice(-3000) };
}

async function run() {
  const { values } = parseArgs({
    options: {
      issue: { type: "string" },
      worker: { type: "string" },
      reviewer: { type: "string" },
      out: { type: "string" },
      help: { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(usage);
    return;
  }
  check(values.issue && values.worker && values.reviewer, usage);
  const issue = issueFrom(values.issue),
    worker = command(values.worker),
    reviewer = command(values.reviewer);
  check(
    JSON.stringify(worker) !== JSON.stringify(reviewer),
    "Use an independent reviewer",
  );
  const src = git(process.cwd(), "rev-parse", "--show-toplevel").trim();
  const base = git(src, "rev-parse", "HEAD").trim();
  const outRoot = values.out || tmpdir();
  mkdirSync(outRoot, { recursive: true });
  const output = mkdtempSync(join(realpathSync(outRoot), "filament-issue-"));
  const scratch = mkdtempSync(join(tmpdir(), "filament-pilot-"));
  const repo = join(scratch, "repo");
  const log = (file, content) =>
    writeFileSync(
      join(output, file),
      typeof content === "string"
        ? content
        : JSON.stringify(content, null, 2) + "\n",
      { mode: 0o600 },
    );
  console.log("Evidence directory", output);
  const status = { base, issue, attempt: 0, state: "starting" };
  const snapshot = (state, extra = {}) =>
    log("result.json", Object.assign(status, { state }, extra));
  try {
    snapshot("copying");
    git(scratch, "clone", "-q", "--no-local", "--no-checkout", "--", src, repo);
    git(repo, "remote", "remove", "origin");
    let feedback = "";
    for (let i = 1; i <= 2; i++) {
      status.attempt = i;
      const work = join(scratch, "work" + i),
        trial = join(scratch, "trial" + i);
      git(repo, "worktree", "add", "--detach", "-q", work, base);
      snapshot("implementing");
      const tool = await execute(
        worker,
        work,
        { role: "worker", issue, base, attempt: i, feedback },
        i + "-worker",
        log,
      );
      check(tool.code === 0, "Worker failed");
      const patch = assertScope(work, base, issue);
      const sha256 = createHash("sha256").update(patch).digest("hex");
      log(i + ".patch", patch);
      const candidate = git(
        repo,
        "commit-tree",
        git(work, "write-tree").trim(),
        "-p",
        base,
        "-m",
        "Temporary verification candidate",
      ).trim();
      git(repo, "worktree", "add", "--detach", "-q", trial, candidate);
      snapshot("verifying", { sha256, candidate });
      const evidence = join(output, i + "-verification");
      const result = await execute(
        [
          process.execPath,
          "factory/verify.mjs",
          "--attempts",
          "1",
          "--out",
          evidence,
        ],
        trial,
        null,
        i + "-verify",
        log,
        45 * 60_000,
      );
      const manifest = JSON.parse(
        readFileSync(join(evidence, "manifest.json"), "utf8"),
      );
      check(
        manifest.revision === candidate && manifest.dirty === false,
        "Verification was not for the clean candidate",
      );
      if (result.code !== 0) {
        feedback = { failure: "verification", details: result.feedback, patch };
        continue;
      }
      check(
        manifest.status === "verified" &&
          manifest.mode === "locked" &&
          manifest.checks?.length > 0 &&
          manifest.checks.every((c) => c.status === "passed"),
        "Incomplete verification",
      );
      // Give review its own clean checkout of precisely the tested commit.
      const review = join(scratch, "review" + i);
      git(repo, "worktree", "add", "--detach", "-q", review, candidate);
      snapshot("reviewing");
      const verdict = await execute(
        reviewer,
        review,
        {
          role: "reviewer",
          issue,
          base,
          candidate,
          sha256,
          patch,
          verification: result.feedback,
          htmlSHA256: manifest.htmlSHA256,
        },
        i + "-review",
        log,
      );
      check(verdict.code === 0, "Reviewer failed");
      check(
        git(review, "rev-parse", "HEAD").trim() === candidate &&
          !git(review, "status", "--porcelain", "--ignored"),
        "Reviewer modified the checkout",
      );
      const decision = JSON.parse(verdict.out);
      check(
        nonblank(decision.reason) && decision.sha256 === sha256,
        "Review must explain its verdict and identify the exact patch",
      );
      if (decision.verdict === "request_changes") {
        feedback = { failure: "review", details: decision.reason, patch };
        continue;
      }
      check(decision.verdict === "approve", "Review declined or invalid");
      check(!interrupted, "Interrupted");
      log("candidate.patch", patch);
      snapshot("ready-for-human-review", { reason: decision.reason });
      console.log("Review the candidate manually. No changes were applied.");
      return;
    }
    throw new Error("Attempt limit reached after " + feedback.failure);
  } catch (error) {
    snapshot("blocked", { error: error.message });
    throw error;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
