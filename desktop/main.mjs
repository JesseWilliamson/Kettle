// Learnbetter as a program of its own: starts the built app on this computer and
// shows it in a window. Only that window reaches it (window.mjs, proxy.ts).
//
// It shares nothing with the old desktop app (electron.cjs), whose data stays
// where it is, untouched.
import { app, BrowserWindow, dialog, Menu, safeStorage, session, shell, utilityProcess } from "electron";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { basename, join } from "node:path";
import { openKeys } from "./keys.mjs";
import { HEADER, leadsTo, nearby, permitted, TAKEN, trusted } from "./window.mjs";

// The live version (live.mjs) shows this checkout while it is being changed. It has
// data, keys, ports and a lock of its own, so that code that isn't finished never
// touches what the person wrote. A packed app never is one.
const live = !app.isPackaged && process.argv.includes("--live") ? join(import.meta.dirname, "..") : undefined;
app.setName(live ? "Learnbetter Dev" : "Learnbetter");
// Otherwise the system takes both for the same program, and opens the one that is open already.
if (live) app.setDesktopName("learnbetter-dev.desktop");
// One deeper than usual: the old app, started since it was renamed, would take
// "Learnbetter" itself. LEARNBETTER_FOLDER is for trials and tests.
const folder = process.env.LEARNBETTER_FOLDER || join(app.getPath("appData"), "Learnbetter", live ? "Dev" : "Desktop");
mkdirSync(folder, { recursive: true });
app.setPath("userData", folder);
// Another program on this computer could listen on the other address of that name.
app.commandLine.appendSwitch("host-resolver-rules", "MAP localhost 127.0.0.1");
app.enableSandbox();

const built = app.isPackaged ? join(process.resourcesPath, "server") : join(import.meta.dirname, "build/server");
// The one site whose accounts the app can sign in to. The tests have one of
// their own, which can only be on this computer, as can what stands in for AWS.
const site = nearby(process.env.LEARNBETTER_SITE) ?? "https://learnbetter.dev";
const storage = nearby(process.env.LEARNBETTER_STORAGE);
let window;
let server;
let quitting = false;
let origin;

/** Brings the window back, from wherever the person is. */
function front() {
  if (window?.isMinimized()) window.restore();
  window?.show();
  window?.focus();
}
const free = (port) =>
  new Promise((done) => {
    const probe = createServer().once("error", () => done(0));
    probe.listen(port, "127.0.0.1", () => {
      const at = probe.address().port;
      probe.close(() => done(at));
    });
  });
/** The page's settings belong to its address, so it keeps its port as long as nobody else has it. */
async function ports() {
  const file = join(folder, "ports.json");
  let last = [];
  try {
    last = JSON.parse(readFileSync(file, "utf8"));
  } catch {} // the first time
  const [port, pagesPort] = [(Number.isInteger(last[0]) && (await free(last[0]))) || (await free(0)), (Number.isInteger(last[1]) && (await free(last[1]))) || (await free(0))];
  writeFileSync(file, JSON.stringify([port, pagesPort]));
  return { port, pagesPort };
}

async function start() {
  const keys = openKeys({ file: join(folder, "keys.json"), storage: safeStorage });
  const { port, pagesPort } = await ports();
  const secret = randomBytes(32).toString("base64url");
  origin = "http://localhost:" + port;
  /** Next sends its updates to the live version over a WebSocket. */
  const updates = "ws://localhost:" + port;

  // The live version's server is replaced when code it began with has changed
  // (live.mjs), and when it ended by itself. What the page asks meanwhile waits for
  // the new one, and Next has the page load again when it finds another server.
  let up = Promise.withResolvers();
  let isUp = false;
  let outdated = false;
  const down = () => {
    if (!isUp) return false;
    up = Promise.withResolvers();
    isUp = false;
    return true;
  };
  let at = origin + "/";
  const again = async () => {
    const shown = window?.webContents.getURL() ?? "";
    if (leadsTo(shown, origin) === "inside") at = shown;
    try {
      await serve();
    } catch (e) {
      return tell(`The server can’t start with the code as it is.\n\n${e.message}\n\nIt tries again when the code changes.`);
    }
    if (leadsTo(window?.webContents.getURL(), origin) !== "inside") await window?.loadURL(at).catch(() => {});
  };
  const tell = (text) => window?.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(`<title>Learnbetter</title><pre style="margin:3rem;white-space:pre-wrap;color:#ddd;font:15px/1.5 system-ui">${text.replace(/[<&]/g, (c) => `&#${c.charCodeAt(0)};`)}`));

  /** Starts the server, and is done when it answers. */
  const serve = () =>
    new Promise((ready, failed) => {
      outdated = false;
      server = utilityProcess.fork(join(import.meta.dirname, "server.mjs"), [], { serviceName: "Learnbetter server", stdio: "inherit" });
      server.once("exit", (code) => {
        server = undefined;
        if (quitting) return;
        if (live) return down() || outdated ? void again() : failed(Error(`The server ended (${code}).`));
        dialog.showErrorBox("Learnbetter stopped", `Its server ended (${code}). What you wrote is saved. Open Learnbetter again.`);
        app.exit(1);
      });
      server.on("message", (message) => {
        if (message.type === "ready") ready((isUp = true), up.resolve());
        else if (message.type === "failed") failed(Error(message.message));
        else if (message.type === "keep")
          keys.keep(message.keys, message.weak).then(
            () => server?.postMessage({ type: "kept", id: message.id }),
            (e) => server?.postMessage({ type: "kept", id: message.id, error: e.message }),
          );
        // Signing in is in the browser, and the server may open nothing but the site there.
        else if (message.type === "open") {
          if (URL.canParse(message.url) && new URL(message.url).origin === site) void shell.openExternal(message.url);
        } else if (message.type === "front") front();
      });
      void (async () => {
        const [keychain, known] = [await keys.keychain(), await keys.read()];
        server?.postMessage({ type: "start", app: built, live, folder, port, pagesPort, secret, keys: known, keychain, version: app.getVersion(), person: userInfo().username, site, storage });
      })().catch(failed);
    });
  if (live)
    process.on("message", () => {
      outdated = true;
      down();
      if (server) stop();
      else void again();
    });

  const own = session.fromPartition("persist:learnbetter");
  own.webRequest.onBeforeSendHeaders((details, answer) => {
    const headers = Object.fromEntries(Object.entries(details.requestHeaders).filter(([name]) => name.toLowerCase() !== HEADER));
    const ours = trusted(details, origin) || (live && trusted(details, updates));
    answer({ requestHeaders: ours ? { ...headers, [HEADER]: secret } : headers });
  });
  if (live) own.webRequest.onBeforeRequest({ urls: [origin + "/*", updates + "/*"] }, (_, answer) => void up.promise.then(() => answer({})));
  own.setPermissionRequestHandler((_, permission, answer, details) => answer(details.isMainFrame !== false && permitted(permission, details.requestingUrl, origin, details.mediaTypes)));
  own.setPermissionCheckHandler((_, permission, asking, details) => details.isMainFrame !== false && permitted(permission, asking, origin, details.mediaType ? [details.mediaType] : []));

  window = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 420,
    minHeight: 480,
    show: false,
    backgroundColor: "#1c1c1c",
    title: "Learnbetter",
    icon: join(import.meta.dirname, "icon.png"),
    webPreferences: { session: own, contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true },
  });
  window.once("ready-to-show", () => window.show());
  window.on("closed", () => (window = undefined));
  if (live) {
    window.on("page-title-updated", (event, title) => (event.preventDefault(), window.setTitle(`Live (${basename(live)}): ${title}`)));
    // A page that was on its way when the server ended is asked for again.
    window.webContents.on("did-fail-load", (_, code, _why, url, itself) => {
      if (itself && code !== -3 && leadsTo(url, origin) === "inside") setTimeout(() => window?.loadURL(url).catch(() => {}), 200);
    });
    await tell("Starting…");
    return again();
  }
  await serve();
  await window.loadURL(origin + "/");
}

/** Has the server save what is new and end the agents, and then itself. */
function stop() {
  const its = server;
  const late = setTimeout(() => its.kill(), 6000);
  its.once("exit", () => clearTimeout(late));
  its.postMessage({ type: "stop" });
}

/** A page only moves within the app. What leads out opens in the browser. */
app.on("web-contents-created", (_, contents) => {
  const out = (url) => leadsTo(url, origin) === "browser" && void shell.openExternal(url);
  contents.setWindowOpenHandler(({ url }) => (out(url), { action: "deny" }));
  contents.on("will-navigate", (event) => {
    if (!event.isMainFrame || leadsTo(event.url, origin) === "inside") return;
    event.preventDefault();
    out(event.url);
  });
  contents.on("will-redirect", (event) => {
    if (event.isMainFrame && leadsTo(event.url, origin) !== "inside") event.preventDefault();
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("context-menu", (_, { isEditable, selectionText, editFlags, dictionarySuggestions, misspelledWord }) => {
    const items = [
      ...dictionarySuggestions.map((word) => ({ label: word, click: () => contents.replaceMisspelling(word) })),
      ...(misspelledWord ? [{ type: "separator" }] : []),
      ...(isEditable ? [{ role: "cut", enabled: editFlags.canCut }] : []),
      ...(isEditable || selectionText ? [{ role: "copy", enabled: editFlags.canCopy }] : []),
      ...(isEditable ? [{ role: "paste", enabled: editFlags.canPaste }] : []),
    ];
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
});

/** Which checkout the live version in this folder shows. */
const whose = join(folder, "live.txt");
if (!app.requestSingleInstanceLock({ live })) {
  if (live) {
    const theirs = existsSync(whose) ? readFileSync(whose, "utf8") : "";
    console.error(theirs === live ? `The live version of ${live} is open already.` : `Not opened: ${theirs ? `the live version of ${theirs}` : "another Learnbetter"} is open and has the data in ${folder}. Close it first, or set LEARNBETTER_FOLDER to a folder of its own for this one.`);
    app.exit(theirs === live ? 0 : TAKEN);
  } else app.quit();
} else {
  if (live) writeFileSync(whose, live);
  app.on("second-instance", (_, _args, _folder, theirs) => theirs?.live === live && front());
  app.on("window-all-closed", () => app.quit());
  // Without live.mjs nobody would tell it what changes.
  if (live) process.on("disconnect", () => app.quit());
  // The server saves what is new and ends the agents, and then the app ends.
  app.on("before-quit", (event) => {
    if (quitting && !server) return;
    quitting = true;
    if (!server) return;
    event.preventDefault();
    server.once("exit", () => {
      server = undefined;
      app.quit();
    });
    stop();
  });
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => app.quit());
  // Not an app menu of its own beyond what the system expects: the page has everything.
  Menu.setApplicationMenu(process.platform === "darwin" ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" }]) : null);
  app.whenReady().then(start).catch((e) => {
    quitting = true;
    console.error("Learnbetter couldn't start:", e.message);
    dialog.showErrorBox("Learnbetter couldn’t start", e.message);
    app.exit(1);
  });
}
