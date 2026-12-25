import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { available } from "./sandbox.mjs";
import { validateSource } from "./repository.mjs";
import { buildApp } from "./app_agent.mjs";
export const appsEnabled = () =>
  available() && process.env.KETTLE_ENABLE_APPS === "1";
export const maxArchive = 6 * 1024 * 1024;
export function validateApp({
  repo,
  ref,
  online,
  resume,
  model,
  vm,
  dev,
  interval,
}) {
  if (
    !vm ||
    dev ||
    interval !== 0 ||
    typeof online !== "boolean" ||
    typeof resume !== "boolean" ||
    (resume && repo) ||
    typeof model !== "string" ||
    !/^[\w][\w.-]*(?:\/[\w][\w.-]*)?(?::[\w][\w.-]*)?$/.test(model) ||
    /[-:]cloud$/i.test(model)
  )
    throw Error("Bad app settings");
  if (repo) validateSource({ repo, ref, paths: "index.js", suite: "node" });
}
async function bounded(res, limit) {
  if (!res.ok || res.redirected || !res.body) throw Error();
  let size = 0;
  const parts = [];
  for await (const b of res.body) {
    size += b.length;
    if (size > limit) throw Error();
    parts.push(b);
  }
  return Buffer.concat(parts);
}
export async function project({ repo, ref, signal, token }, request = fetch) {
  validateSource({ repo, ref, paths: "index.js", suite: "node" });
  const base = "https://api.github.com/repos/" + repo;
  const options = {
    signal,
    redirect: "manual",
    headers: {
      "User-Agent": "Fillament-Apps",
      Accept: "application/vnd.github+json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
  };
  const sha = JSON.parse(
    (
      await bounded(
        await request(base + "/commits/" + encodeURIComponent(ref), options),
        4_000_000,
      )
    ).toString(),
  ).sha;
  if (!/^[0-9a-f]{40}$/.test(sha)) throw Error();
  const redirect = await request(base + "/tarball/" + sha, options);
  if (redirect.status !== 302) throw Error();
  const dest = new URL(redirect.headers.get("location"));
  if (
    dest.origin !== "https://codeload.github.com" ||
    dest.username ||
    dest.password ||
    !dest.pathname.toLowerCase().startsWith("/" + repo.toLowerCase() + "/")
  )
    throw Error();
  const bytes = await bounded(
    await request(dest.href, {
      redirect: "error",
      signal,
      credentials: "omit",
    }),
    maxArchive,
  );
  if (bytes[0] !== 31 || bytes[1] !== 139) throw Error();
  return { archive: bytes.toString("base64"), sha };
}
export function connect({ online, signal }) {
  if (!appsEnabled() || signal.aborted) throw Error();
  const child = spawn(
    process.env.KETTLE_PYTHON || "python3",
    ["-I", fileURLToPath(new URL("./app_modal.py", import.meta.url))],
    {
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        PATH: process.env.PATH,
        MODAL_TOKEN_ID: process.env.MODAL_TOKEN_ID,
        MODAL_TOKEN_SECRET: process.env.MODAL_TOKEN_SECRET,
      },
    },
  );
  let pending,
    buffer = "",
    dead = false;
  const finished = new Promise((resolve) => child.once("close", resolve));
  const abort = () => {
    if (dead) return;
    dead = true;
    pending?.reject(Error("VM disconnected"));
    child.kill("SIGTERM");
    const t = setTimeout(() => child.kill("SIGKILL"), 5000);
    finished.then(() => clearTimeout(t));
  };
  child.on("error", abort);
  child.stdin.on("error", abort);
  child.once("close", () => {
    dead = true;
    pending?.reject(Error("VM stopped"));
  });
  child.stdout.setEncoding("utf8").on("data", (s) => {
    buffer += s;
    if (!pending || buffer.length > 9200000) return abort();
    if (!buffer.includes("\n")) return;
    try {
      const value = JSON.parse(buffer);
      buffer = "";
      pending.resolve(value);
      pending = null;
    } catch {
      abort();
    }
  });
  signal.addEventListener("abort", abort, { once: true });
  const call = (payload) =>
    new Promise((resolve, reject) => {
      if (dead || pending) return reject(Error());
      pending = { resolve, reject };
      child.stdin.write(JSON.stringify(payload) + "\n");
    });
  return {
    ready: call({ online }),
    call,
    async close() {
      if (!dead) child.stdin.end('{"op":"close"}\n');
      const timer = setTimeout(abort, 10000);
      const code = await finished;
      signal.removeEventListener("abort", abort);
      clearTimeout(timer);
      return code === 0;
    },
  };
}
export async function runApp(
  job,
  open = connect,
  build = buildApp,
  fetchRepo = project,
) {
  validateApp(job);
  const { signal, step, task, token, model, online } = job;
  let seed = job.archive || "",
    sha = "";
  if (job.repo) {
    step("Fetching selected GitHub revision");
    const r = await fetchRepo(job);
    seed = r.archive;
    sha = r.sha;
    step("Fetched " + sha.slice(0, 12));
  }
  signal.throwIfAborted();
  step("Starting isolated computer");
  const vm = open({ online, signal });
  let answer, archive;
  try {
    await vm.ready;
    const init = await vm.call({
      op: "init",
      archive: seed,
      strip: !!job.repo,
    });
    if (!init.ok) throw Error();
    step(
      job.resume
        ? "Workspace restored"
        : job.repo
          ? "Project imported"
          : "Empty project ready",
    );
    const action = async (msg) => {
      signal.throwIfAborted();
      if (
        !["list", "read", "write", "shell", "preview"].includes(msg.op) ||
        (token && JSON.stringify(msg).includes(token))
      )
        throw Error();
      return vm.call(msg);
    };
    try {
      answer = await build({
        task,
        model,
        signal,
        online,
        step,
        action,
        token,
      });
    } catch {
      answer = {
        ok: false,
        text: "The model or computer stopped before verification completed.",
      };
    }
    signal.throwIfAborted();
    step("Saving source files");
    const saved = await vm.call({ op: "export" });
    if (!saved.ok || !saved.archive) throw Error();
    archive = Buffer.from(saved.archive, "base64");
    if (archive.length > maxArchive || archive[0] !== 31 || archive[1] !== 139)
      throw Error();
  } finally {
    step(
      (await vm.close())
        ? "Computer stopped"
        : "Stop unconfirmed. Check Modal.",
    );
  }
  const { ok, text, preview } = answer;
  if (token && text.includes(token)) throw Error();
  return {
    ok: ok === true,
    text: text.slice(0, 16000),
    preview:
      typeof preview === "string" &&
      preview.length < 600000 &&
      preview.startsWith("iVBORw0KGgo")
        ? preview
        : undefined,
    sha,
    archive,
  };
}
