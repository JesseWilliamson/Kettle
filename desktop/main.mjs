// Learnbetter as a program of its own: starts the built app on this computer and
// shows it in a window. Only that window reaches it (window.mjs, proxy.ts).
//
// It shares nothing with the old desktop app (electron.cjs), whose data stays
// where it is, untouched.
import { app, BrowserWindow, dialog, Menu, safeStorage, session, shell, utilityProcess } from "electron";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import { openKeys } from "./keys.mjs";
import { HEADER, leadsTo, nearby, permitted, trusted } from "./window.mjs";

app.setName("Learnbetter");
// One deeper than usual: the old app, started since it was renamed, would take
// "Learnbetter" itself. LEARNBETTER_FOLDER is for trials and tests.
const folder = process.env.LEARNBETTER_FOLDER || join(app.getPath("appData"), "Learnbetter", "Desktop");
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

  server = utilityProcess.fork(join(import.meta.dirname, "server.mjs"), [], { serviceName: "Learnbetter server", stdio: "inherit" });
  server.once("exit", (code) => {
    server = undefined;
    if (quitting) return;
    dialog.showErrorBox("Learnbetter stopped", `Its server ended (${code}). What you wrote is saved. Open Learnbetter again.`);
    app.exit(1);
  });
  await new Promise((ready, failed) => {
    server.on("message", (message) => {
      if (message.type === "ready") ready();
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
      server?.postMessage({ type: "start", app: built, folder, port, pagesPort, secret, keys: known, keychain, version: app.getVersion(), person: userInfo().username, site, storage });
    })().catch(failed);
  });

  const own = session.fromPartition("persist:learnbetter");
  own.webRequest.onBeforeSendHeaders((details, answer) => {
    const headers = Object.fromEntries(Object.entries(details.requestHeaders).filter(([name]) => name.toLowerCase() !== HEADER));
    answer({ requestHeaders: trusted(details, origin) ? { ...headers, [HEADER]: secret } : headers });
  });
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
  await window.loadURL(origin + "/");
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

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", front);
  app.on("window-all-closed", () => app.quit());
  // The server saves what is new and ends the agents, and then the app ends.
  app.on("before-quit", (event) => {
    if (quitting && !server) return;
    quitting = true;
    if (!server) return;
    event.preventDefault();
    const late = setTimeout(() => server?.kill(), 6000);
    server.once("exit", () => {
      clearTimeout(late);
      server = undefined;
      app.quit();
    });
    server.postMessage({ type: "stop" });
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
