// In development cloud/sounds/sounds.py runs on this computer. It starts when it
// is first needed, through uv, which then fetches Python's packages (90 MB, once),
// and ends with the server. SPEECH_PYTHON is a Python to use instead, with a
// Pronunciada of one's own in it (cloud/SPEECH.md).
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import type { Clients } from "./clients";
import { Unavailable } from "./errors";
import type { SoundsAnswer, SoundsRequest } from "./sounds";

/** The page waits 20 s for an answer. Packages go on being fetched after that. */
const PATIENCE_MS = 15_000;
/** Languages with packages of their own, fetched when one of them is first used. */
const EXTRA = ["ja", "zh"];

type Program = { ask(request: SoundsRequest): Promise<SoundsAnswer> };

function start(extra: string, gone: () => void): Program {
  const own = process.env.SPEECH_PYTHON;
  const folder = resolve("cloud/sounds");
  // It starts in that folder, so a path from here has to be made whole.
  const command = own ? [own.includes("/") ? resolve(own) : own] : ["uv", "run", "--locked", ...(extra ? ["--extra", extra] : []), "python", "-W", "ignore::SyntaxWarning"];
  const child = spawn(command[0], [...command.slice(1), "sounds.py"], { cwd: folder, stdio: ["pipe", "pipe", "inherit"] });
  /** Answers come in the order of the questions. */
  const waiting: { resolve(answer: SoundsAnswer): void; reject(e: Error): void }[] = [];
  let ready = false;
  let over: Error | undefined;
  const end = (why: string) => {
    if (over) return;
    over = new Unavailable(why);
    gone();
    for (const { reject } of waiting.splice(0)) reject(over);
  };
  child.on("error", (e: NodeJS.ErrnoException) =>
    end(
      e.code !== "ENOENT"
        ? "Python couldn’t be started on this computer: " + e.code
        : own
          ? "There’s no Python at SPEECH_PYTHON. See cloud/SPEECH.md."
          : "Working out how a phrase sounds needs uv on this computer. Install it from docs.astral.sh/uv, then try again.",
    ),
  );
  child.on("exit", () => end(ready ? "Working out the sounds stopped. Try again." : "Working out how a phrase sounds couldn’t start. The terminal says why; see cloud/SPEECH.md."));
  // It may end before it has read everything.
  child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (line) => {
    if (ready) return waiting.shift()?.resolve(JSON.parse(line));
    ready = true;
    console.log(`Speech: working out sounds with pronunciada ${JSON.parse(line).ready}${own ? " from SPEECH_PYTHON" : ""}.`);
  });
  return {
    ask(request) {
      return new Promise((resolve, reject) => {
        if (over) return reject(over);
        waiting.push({ resolve, reject });
        child.stdin.write(JSON.stringify(request) + "\n");
        const late = "The program that works out sounds is still starting. The first time it fetches what it needs, which can take a few minutes. Try again soon.";
        setTimeout(() => reject(new Unavailable(ready ? "Working out the sounds took too long. Try again." : late)), PATIENCE_MS).unref();
      });
    },
  };
}

// Survives hot reloads.
const held = globalThis as { learnbetterSounds?: Map<string, Program> };
export const localSounds: NonNullable<Clients["sounds"]> = (request) => {
  const programs = (held.learnbetterSounds ??= new Map());
  const extra = !process.env.SPEECH_PYTHON && EXTRA.includes(request.lang) ? request.lang : "";
  let program = programs.get(extra);
  if (!program) {
    const mine: Program = start(extra, () => programs.get(extra) === mine && programs.delete(extra));
    programs.set(extra, (program = mine));
  }
  return program.ask(request);
};
