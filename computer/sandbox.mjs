import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
export function available() {
  return (
    process.env.KETTLE_ENABLE_MODAL === "1" &&
    !!process.env.MODAL_TOKEN_ID &&
    !!process.env.MODAL_TOKEN_SECRET
  );
}
export function sandbox(job, signal) {
  if (!available() || signal.aborted) throw Error("Modal unavailable");
  const child = spawn(
    process.env.KETTLE_PYTHON || "python3",
    ["-I", fileURLToPath(new URL("./modal_runner.py", import.meta.url))],
    {
      stdio: ["pipe", "pipe", "ignore"],
      env: {
        PATH: process.env.PATH,
        MODAL_TOKEN_ID: process.env.MODAL_TOKEN_ID,
        MODAL_TOKEN_SECRET: process.env.MODAL_TOKEN_SECRET,
      },
    },
  );
  return new Promise((resolve, reject) => {
    let out = "",
      kill;
    function abort() {
      if (kill) return;
      child.kill("SIGTERM");
      kill = setTimeout(() => child.kill("SIGKILL"), 4000);
    }
    const timeout = setTimeout(abort, 52000);
    signal.addEventListener("abort", abort, { once: true });
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      if (out.length + chunk.length > 200000) abort();
      else out += chunk;
    });
    child.on("error", reject);
    child.once("close", (code) => {
      clearTimeout(timeout);
      clearTimeout(kill);
      signal.removeEventListener("abort", abort);
      try {
        if (code !== 0 || kill || signal.aborted) throw Error();
        const { report } = JSON.parse(out);
        if (typeof report !== "string" || !report.trim()) throw Error();
        resolve(job.suite ? report : report.slice(0, 16000));
      } catch {
        reject(Error("MicroVM job failed"));
      }
    });
    child.stdin.on("error", abort);
    child.stdin.end(JSON.stringify(job));
  });
}
