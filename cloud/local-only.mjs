// Keeps the local site, which signs everybody in, out of what is deployed. A
// normal build drops its code (LOCAL_SITE in next.config.ts); this looks
// whether it really did, and is asked by everything that packs a build.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Words that stay as they are in a build, each from another part of that code:
    first of the local site, then of the desktop app, which is one too. */
export const marks = [
  ...["fillament-dev", "dev@localhost", "kettle-dev", "learnbetterDev", "learnbetterSounds", "Claude isn't connected in local dev", "The local site signs everybody in"],
  ...["x-learnbetter-window", "learnbetterDesk", "learnbetterHost", "connections.json", "CLAUDE_CODE_EXECUTABLE", "TOOLS_PASSWORD", "state-before-import.bin"],
  ...["learnbetterLink", "account.json", "Go on without the account"],
];

/** What esbuild has to know to drop that code from the worker, as next.config.ts has Next do for the rest. */
export const deployed = { "process.env.NODE_ENV": '"production"', "process.env.LOCAL_SITE": '""', "process.env.DESKTOP_SITE": '""' };

/** The files in a folder with any of it, without the packages they came with. */
export function localCode(folder) {
  if (!existsSync(folder)) throw Error(`There is no ${folder} to look through.`);
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && /\.([cm]?js|json|html|rsc|map|ts)$/.test(f.name))
    .map((f) => join(f.parentPath, f.name))
    .filter((file) => !file.slice(folder.length).includes("node_modules"))
    .filter((file) => {
      const text = readFileSync(file, "utf8");
      return marks.some((mark) => text.includes(mark));
    });
}

export function refuseLocal(folder) {
  if (process.env.LEARNBETTER_LOCAL) throw Error("LEARNBETTER_LOCAL is set: that is for the site on your own computer (npm run local), which is never packed.");
  const found = localCode(folder);
  if (found.length) throw Error("The build has the code of the local site, which signs everybody in:\n" + found.join("\n"));
}
