// The program for sounds on this computer: a stand-in that answers in its place,
// and what is said when it can't start.
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { localSounds } from "../../lib/server/sounds-local";

let folder: string;
const say = (text: string, lang = "vi") => localSounds({ text, lang, accent: "" });
/** Starts instead of Python, with what `answer` gives for each line. */
function program(answer: string) {
  const path = join(folder, "python");
  writeFileSync(path, `#!${process.execPath}\nconsole.log('{"ready":"1.6.0"}');\nrequire("readline").createInterface({ input: process.stdin }).on("line", (line) => { const { text } = JSON.parse(line); ${answer} });\n`);
  chmodSync(path, 0o755);
  vi.stubEnv("SPEECH_PYTHON", path);
}
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "sounds-"));
  delete (globalThis as any).learnbetterSounds;
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  rmSync(folder, { recursive: true });
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

test("one program answers all, in order, and is started again when it has ended", async () => {
  program(`if (text === "end") process.exit(1); console.log(JSON.stringify({ target: { words: [{ text: text + " " + process.pid }] } }));`);
  const answers = await Promise.all(["a", "b", "c"].map((t) => say(t)));
  const said = answers.map((a: any) => a.target.words[0].text.split(" "));
  expect(said.map(([t]) => t)).toEqual(["a", "b", "c"]);
  expect(new Set(said.map(([, pid]) => pid)).size).toBe(1);
  await expect(Promise.all([say("end"), say("d")])).rejects.toThrow("Working out the sounds stopped. Try again.");
  expect(((await say("e")) as any).target.words[0].text).toMatch(/^e /);
  // A path from the app's folder works too.
  delete (globalThis as any).learnbetterSounds;
  vi.stubEnv("SPEECH_PYTHON", relative(process.cwd(), join(folder, "python")));
  expect(((await say("f")) as any).target.words[0].text).toMatch(/^f /);
});

test("without uv, or without the Python that was named, it says what to do", async () => {
  vi.stubEnv("SPEECH_PYTHON", "");
  vi.stubEnv("PATH", folder);
  await expect(say("a")).rejects.toThrow("needs uv on this computer. Install it from docs.astral.sh/uv");
  vi.stubEnv("SPEECH_PYTHON", join(folder, "none"));
  await expect(say("a")).rejects.toThrow("There’s no Python at SPEECH_PYTHON. See cloud/SPEECH.md.");
});

test("while packages are still being fetched it asks for patience", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout"] });
  const path = join(folder, "python");
  writeFileSync(path, `#!${process.execPath}\nrequire("fs").writeFileSync(${JSON.stringify(join(folder, "on"))}, "");\nprocess.stdin.resume();\n`);
  chmodSync(path, 0o755);
  vi.stubEnv("SPEECH_PYTHON", path);
  const asked = expect(say("a")).rejects.toThrow("is still starting");
  await vi.advanceTimersByTimeAsync(15_000);
  await asked;
  // The folder goes with the test, and the program has to have started by then.
  vi.useRealTimers();
  await vi.waitFor(() => expect(existsSync(join(folder, "on"))).toBe(true), 10_000);
});
