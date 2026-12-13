// A separate, temporary session for user-requested pages. No renderer bridge is installed.
const { BrowserWindow, Menu, clipboard, session } = require("electron");
const { randomUUID } = require("node:crypto");
function address(input) {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password)
    throw Error("Enter an HTTPS address without credentials.");
  return url;
}
function openViewer(parent, input) {
  const url = address(input);
  const partition = "viewer-" + randomUUID();
  const guest = session.fromPartition(partition, { cache: false });
  guest.setPermissionCheckHandler(() => false);
  guest.setPermissionRequestHandler((_sender, _permission, reply) =>
    reply(false),
  );
  guest.on("will-download", (e) => e.preventDefault());
  guest.webRequest.onBeforeRequest((details, done) =>
    done({ cancel: !/^https:/.test(details.url) }),
  );
  const viewer = new BrowserWindow({
    parent,
    width: 1040,
    height: 820,
    backgroundColor: "#242424",
    title: url.origin,
    webPreferences: {
      partition,
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  });
  const page = viewer.webContents,
    history = page.navigationHistory;
  const guard = (e, href) => {
    try {
      address(href);
    } catch {
      e.preventDefault();
    }
  };
  page.on("will-navigate", guard);
  page.on("will-redirect", guard);
  page.setWindowOpenHandler(() => ({ action: "deny" }));
  page.on("page-title-updated", (e) => e.preventDefault());
  page.on("did-navigate", (_e, href) => {
    if (!viewer.isDestroyed()) viewer.setTitle(href + " • Kettle Notes");
  });
  const copy = () => {
    try {
      const link = address(page.getURL());
      clipboard.writeText(
        "[" +
          (page.getTitle() || link.hostname).replace(/[\[\]\r\n]/g, " ") +
          "](<" +
          link.href +
          ">)",
      );
    } catch {}
  };
  viewer.setMenu(
    Menu.buildFromTemplate([
      {
        label: "Back",
        accelerator: "Alt+Left",
        click: () => history.canGoBack() && history.goBack(),
      },
      {
        label: "Forward",
        accelerator: "Alt+Right",
        click: () => history.canGoForward() && history.goForward(),
      },
      {
        label: "Reload",
        accelerator: "CmdOrCtrl+R",
        click: () => page.reload(),
      },
      {
        label: "Copy Markdown link",
        accelerator: "CmdOrCtrl+Shift+C",
        click: copy,
      },
      {
        label: "Close",
        accelerator: "CmdOrCtrl+W",
        click: () => viewer.close(),
      },
    ]),
  );
  page.on("context-menu", (_, params) =>
    Menu.buildFromTemplate([
      { role: "copy", enabled: !!params.selectionText },
      { label: "Copy Markdown link", click: copy },
    ]).popup({ window: viewer }),
  );
  viewer.on("closed", () => {
    void guest.clearStorageData().catch(() => {});
  });
  void viewer.loadURL(url.href).catch(() => {
    if (!viewer.isDestroyed()) viewer.setTitle("Unable to load " + url.origin);
  });
  return viewer;
}
module.exports = { openViewer };
