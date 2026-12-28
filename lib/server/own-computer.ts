// What signs everybody in (dev.ts) may only run on the person's own computer,
// for that computer alone, and as the only one that has its data.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:net";
import { join } from "node:path";

const loopback = (address: string) => /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/.test(address);

/** The addresses this process listens on. Node has no public way to ask. */
function listening() {
  const handles: unknown[] = (process as unknown as { _getActiveHandles(): unknown[] })._getActiveHandles();
  return handles.flatMap((handle) => {
    const at = typeof (handle as Server).address === "function" && typeof (handle as Server).listen === "function" ? (handle as Server).address() : null;
    return at && typeof at === "object" ? [at.address] : [];
  });
}

/** Throws unless this server can be reached from this computer only. */
export function onlyHere(addresses = listening()) {
  if (process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT) throw Error("The local site signs everybody in, so it never runs in a Lambda function.");
  if (!addresses.length || !addresses.every(loopback))
    throw Error(`The local site signs everybody in, so it only listens on 127.0.0.1, not on ${addresses.join(", ") || "an address it can't tell"}.`);
}

export type Holder = { pid: number; built: boolean };
const lockIn = (folder: string) => join(folder, "server.lock");

/** The running server that has this data, if there is one. */
export function holder(folder: string): Holder | undefined {
  try {
    const held: Holder = JSON.parse(readFileSync(lockIn(folder), "utf8"));
    if (held.pid === process.pid) return;
    // After a restart of the computer the number can be another program's.
    if (/next|node/.test(execFileSync("ps", ["-o", "args=", "-p", String(held.pid)], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))) return held;
  } catch {} // no lock, or nobody has that number
}

/** Takes the data for this process until it ends. It is held in memory and
    saved whole, so two servers would undo each other's changes. */
export function hold(folder: string, built: boolean) {
  mkdirSync(folder, { recursive: true });
  const file = lockIn(folder);
  for (let tries = 0; ; tries++) {
    try {
      writeFileSync(file, JSON.stringify({ pid: process.pid, built } satisfies Holder), { flag: "wx" });
      break;
    } catch (e: any) {
      const other = holder(folder);
      if (e.code !== "EEXIST" || other || tries) throw other ? Error(`Another server (process ${other.pid}) has the data in ${folder}. Stop it first, or set LEARNBETTER_DEV_DATA to another folder.`) : e;
      rmSync(file, { force: true });
    }
  }
  return () => rmSync(file, { force: true });
}
