// Runs part of the tests:
//
//   npm test                  everything
//   npm run test:changed      what your uncommitted changes can affect
//   npm run test:changed main the same, for everything since a branch or commit
//   npm run test:area graph   one area (or several)
//
// An area is the files a feature lives in and the browser tests that cover it.
// Server and unit tests need no list: Vitest follows the imports.
import { execFileSync, spawnSync } from "node:child_process";

const areas = {
  chat: {
    files: /^(components\/chat|lib\/(sessions|attachments|server\/(attachment|jpeg)|chat-stream|markdown|schema\/(chat|lookup)|server\/lookup))/,
    tests: ["chat", "attachments", "chat-history", "knowledge", "at-work", "lookups"],
    pictures: ["start", "chat", "reply on its way", "attaching propositions", "attached files", "looking something up"],
  },
  graph: {
    files: /^(components\/graph|lib\/(graph|groups|schema\/(graph|groups|knowledge)))/,
    tests: ["graph-controls", "graph-groups", "graph-look", "graph-motion", "graph-page", "graph-touch-and-keys", "knowledge"],
    pictures: ["small graph", "groups", "200 propositions", "empty graph", "knowledge"],
  },
  questions: {
    files: /^(components\/(questions|voice)|lib\/voice)/,
    tests: ["question-card", "questions-in-chat", "write", "voice", "conversation", "read-aloud"],
    pictures: ["questions", "answered questions", "dictation", "conversation", "reading aloud", "voice in trouble"],
  },
  speech: {
    files: /^(components\/speech|lib\/(speech|morph|voice\/(mic|hearing)|server\/(say|speak|speech|sounds|lesson|writing|word|compare|fsrs)|schema\/(speech|writing|words))|(public|cloud)\/sounds)/,
    tests: ["speech", "speech-sounds", "write"],
    pictures: ["saying a phrase", "the sounds of a word", "phrases in a reply"],
  },
  language: {
    files: /^(components\/(questions\/(write-question|written|by-hand|letters)|speech\/new-words|settings\/(language-settings|lesson-settings|word-list|add-words))|components\/chat\/language-news|lib\/(composing|speech\/(words|word-lines|word-check|letters|text|by-itself|learning|forgotten|lesson|hush|unsent)|schema\/words|server\/(words|word-check|word-evidence|writing|compare|lesson-feature|lesson-notes)))/,
    tests: ["write", "words"],
    pictures: ["writing in a language", "new words", "the words of a language"],
  },
  draw: {
    files: /^(components\/draw|lib\/(draw|maths|timeline)|vendor\/excalidraw|lib\/server\/(draw|whiteboard|timeline|handwriting|moments)|public\/excalidraw)/,
    tests: ["draw", "draw-maths", "draw-moments", "draw-teacher", "draw-timeline"],
    pictures: ["drawing"],
  },
  plot: { files: /^(components\/(plot|draw\/(panel|picture))|lib\/(plot|draw\/(palette|panel|pads))|lib\/server\/(draw|calculator))/, tests: ["plot", "plot-send", "plot-teacher"], pictures: ["plot"] },
  pathway: { files: /^(components\/pathway|lib\/(pathway|schema\/pathway))/, tests: ["pathway"], pictures: ["pathway"] },
  interactive: {
    files: /^(components\/interactive|lib\/(interactive|server\/interactive|schema\/interactive))/,
    tests: ["interactive", "interactive-sandbox", "dev-server"],
    pictures: ["interactive page"],
  },
  diagram: {
    files: /^(components\/(diagram|interactive\/enlarge)|lib\/(diagram|figures|server\/diagram|schema\/diagram))/,
    tests: ["diagram"],
    pictures: ["diagram"],
  },
  sketch: {
    files: /^(components\/(sketch|interactive\/enlarge)|lib\/(sketch|figures|maths|draw\/palette|server\/(sketch|mermaid)|schema\/sketch)|vendor\/excalidraw)/,
    tests: ["sketch"],
    pictures: ["sketch"],
  },
  review: {
    files: /^(components\/review|lib\/(review|practice|schema\/review|server\/(review|fsrs)))/,
    tests: ["review"],
    pictures: ["review", "start"],
  },
  library: {
    files: /^(components\/library|lib\/(imports|library|pdf))/,
    tests: ["library", "pdf", "sidebar"],
    pictures: ["library", "PDF", "sidebar"],
  },
  databases: { files: /^(components\/database|lib\/(databases?|schema\/database))/, tests: ["databases"], pictures: ["databases"] },
  notes: { files: /^(components\/notes|lib\/(notes|editor|schema\/notes))/, tests: ["notes", "note-editor", "databases", "pdf", "sidebar", "knowledge"], pictures: ["notes", "PDF", "knowledge"] },
  "at-work": { files: /^(components\/shell\/at-work|lib\/at-work)/, tests: ["at-work"], pictures: ["agents at work"] },
  settings: { files: /^(components\/settings|components\/shell\/account|lib\/(appearance|usage|voice\/sample|speech\/(languages|learning)))/, tests: ["settings", "account-menu"], pictures: ["settings", "account and usage"] },
  "sign-in": { files: /^(components|app)\/(auth|home)\//, tests: ["addresses", "sign-in", "home", "connect"], pictures: ["sign-in", "connect", "home"] },
  // Beside the server's tests it has its own: npm run desktop:test.
  desktop: { files: /^(desktop|components\/desktop|app\/v2\/desktop|lib\/(desktop|schema\/desktop|server\/desktop))/, tests: ["connect"], pictures: [] },
  dev: { files: /^(components\/lab|app\/(v2\/)?lab|lib\/(lab|figures|schema\/lab|server\/(dev|fakes|lab))|instrumentation)/, tests: ["dev-server"], pictures: [] },
};
// Anything else the page is made of can affect every area.
const shared = /^(components|hooks|lib\/(?!server)|app\/(\(app\)|[^/]+$)|proxy|next\.config|public|tests\/support)/;
const isTest = /^tests\/browser\/(.+)\.spec\.ts$/;

const run = (command, args) => spawnSync("npx", ["--no", command, ...args], { stdio: "inherit" }).status === 0;
const build = () => spawnSync("npm", ["run", "--silent", "build"], { encoding: "utf8" });
let ok = true;

function browser(names, extra = []) {
  const chosen = names.map((name) => areas[name]);
  const specs = [...new Set([...chosen.flatMap((a) => a.tests), ...extra])];
  const pictures = chosen.flatMap((a) => a.pictures);
  if (!specs.length && !pictures.length) return;
  const { status, stdout, stderr } = build();
  if (status) {
    console.error(stdout + stderr);
    process.exit(1);
  }
  const args = [];
  // "(^|/)chat.spec" and not "question-chat.spec".
  if (specs.length) args.push(["--project=behaviour", ...specs.map((s) => "/" + s + "\\.spec\\.ts")]);
  if (pictures.length) args.push(["--project=visual", "-g", "(^| )(" + pictures.join("|") + "), (desktop|phone)-"]);
  for (const a of args) ok = run("playwright", ["test", "--pass-with-no-tests", ...a]) && ok;
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === "area") {
  const unknown = rest.filter((name) => !areas[name] && name !== "server");
  if (!rest.length || unknown.length) {
    console.error("Areas: server, " + Object.keys(areas).join(", "));
    process.exit(1);
  }
  if (rest.includes("server")) ok = run("vitest", ["run", "--project", "server", "--project", "unit"]);
  browser(rest.filter((name) => name !== "server"));
} else if (mode === "changed") {
  const base = rest[0] || "HEAD";
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).split("\n").filter(Boolean);
  const files = [...git("diff", "--name-only", "--diff-filter=d", base), ...git("ls-files", "--others", "--exclude-standard")];
  const owned = (file) => Object.keys(areas).filter((name) => areas[name].files.test(file));
  const all = files.some((file) => shared.test(file) && !owned(file).length);
  ok = run("vitest", ["run", "--project", "server", "--project", "unit", "--passWithNoTests", "--changed", base]);
  const specs = files.flatMap((file) => isTest.exec(file)?.[1] ?? []).filter((name) => name !== "visual");
  browser(all ? Object.keys(areas) : [...new Set(files.flatMap(owned))], specs);
}
process.exit(ok ? 0 : 1);
