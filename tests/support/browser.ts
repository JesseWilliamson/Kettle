// The Chromium every browser test uses: the one npm already installs, so no
// browser download. Unpacked once per version into the user's cache, by rename,
// so worktrees can start at the same time.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");

export function chromiumPath() {
  // Another Chromium, such as your own Chrome: TEST_BROWSER=/usr/bin/google-chrome
  if (process.env.TEST_BROWSER) return process.env.TEST_BROWSER;
  const { version } = JSON.parse(readFileSync(join(root, "node_modules/@sparticuz/chromium/package.json"), "utf8"));
  const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "learnbetter-tests");
  const home = join(cache, "chromium-" + version);
  if (!existsSync(home)) {
    mkdirSync(cache, { recursive: true });
    const temp = mkdtempSync(join(cache, "unpack-"));
    execFileSync(process.execPath, ["-e", 'import("@sparticuz/chromium").then((m) => m.default.executablePath())'], {
      cwd: root,
      env: { ...process.env, TMPDIR: temp },
    });
    try {
      renameSync(temp, home);
    } catch {
      rmSync(temp, { recursive: true, force: true }); // another run got there first
    }
  }
  return join(home, "chromium");
}
