const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const fs = require("node:fs/promises");
const constants = require("node:fs").constants;
const path = require("node:path");
const { createHash, randomUUID } = require("node:crypto");
const { pathToFileURL } = require("node:url");
const index = path.join(__dirname, "dist", "index.html");
// Keep the original Electron profile so the rename preserves local vaults and sessions.
if (app.getName?.().toLowerCase() === "fillament") {
  const root = app.getPath("appData");
  const previous = path.join(root, "slate-vault");
  if (
    app.getPath("userData") === path.join(root, app.getName()) &&
    require("node:fs").existsSync(previous)
  ) {
    app.setPath("userData", previous);
    app.setPath("sessionData", previous);
  }
}
let current, win;
const resetAgent = require("./ai/desktop-acp.cjs").install({
  ipcMain,
  dialog,
  getWindow: () => win,
  getFolder: () => current?.dir,
  index,
});
app.on("before-quit", resetAgent);
const chatgpt = require("./ai/chatgpt.cjs");
const resetChatGPT = chatgpt.installed
  ? chatgpt.install({
      electron: require("electron"),
      getWindow: () => win,
      index,
    })
  : () => {};
app.on("before-quit", resetChatGPT);
function createWindow() {
  win = new BrowserWindow({
    title: "Fillament",
    icon: path.join(__dirname, "hosted", "filament.png"),
    width: 1460,
    height: 930,
    backgroundColor: "#191919",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      additionalArguments: chatgpt.installed ? ["--kettle-chatgpt"] : [],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
    },
  });
  win.once("closed", () => {
    resetChatGPT();
    resetAgent();
    stopWatching(current);
    current = undefined;
  });
  const contents = win.webContents;
  contents.on("render-process-gone", resetAgent);
  contents.on("render-process-gone", resetChatGPT);
  contents.on("did-start-navigation", (_event, _url, inPlace, main) => {
    if (main && !inPlace) {
      resetAgent();
      resetChatGPT();
    }
  });
  const allowMicrophone = (sender, permission, details) =>
    sender === contents &&
    permission === "media" &&
    details.isMainFrame &&
    details.requestingUrl?.split("#")[0] === pathToFileURL(index).href;
  contents.session.setPermissionCheckHandler(
    (sender, permission, _origin, details) =>
      allowMicrophone(sender, permission, details) &&
      details.mediaType === "audio",
  );
  contents.session.setPermissionRequestHandler(
    (sender, permission, reply, details) =>
      reply(
        allowMicrophone(sender, permission, details) &&
          details.mediaTypes?.length === 1 &&
          details.mediaTypes[0] === "audio",
      ),
  );
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url))
      void shell.openExternal(url).catch(console.error);
    return { action: "deny" };
  });
  // The vault switcher reloads the same bundled page with a sample fragment.
  const appURL = pathToFileURL(index).href;
  contents.on("will-navigate", (event, target) => {
    if (target !== appURL && target !== appURL + "#harbour")
      event.preventDefault();
  });
  contents.on("will-prevent-unload", (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning",
      title: "Unsaved changes",
      message: "Leave this workspace with unsaved changes?",
      detail: "Wait for saving to finish or export a ZIP to keep your changes.",
      buttons: ["Stay", "Leave and discard changes"],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    // Electron's will-prevent-unload is inverted. Cancelling this event permits unload.
    if (choice === 1) event.preventDefault();
  });
  win.loadFile(index);
}
app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (!BrowserWindow.getAllWindows().length) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

const filePattern = /\.(md|canvas|base)$/i;
const {
  attachmentLimit,
  attachmentType,
  validateAttachment,
} = require("./attachment.mjs");
function valid(key, pattern) {
  if (
    typeof key !== "string" ||
    (pattern && !pattern.test(key)) ||
    key
      .split("/")
      .some((p) => !p.trim() || p.startsWith(".") || /[\\:\x00-\x1f]/.test(p))
  )
    throw Error("Invalid vault path");
}
const changed = () => Error("File changed outside Fillament");
function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}
async function directory(dir, create = false) {
  if (create) {
    try {
      await fs.mkdir(dir, { mode: 0o700 });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  }
  const s = await fs.lstat(dir);
  if (!s.isDirectory() || s.isSymbolicLink())
    throw Error("Unsafe vault directory");
  return s;
}
async function checkRoot(v) {
  if (!sameFile(v.stat, await directory(v.dir)))
    throw Error("Vault folder has changed. Reopen the vault.");
}
async function locate(v, key, create = false) {
  await checkRoot(v);
  const parts = key.split("/"),
    name = parts.pop();
  let parent = v.dir;
  for (const [i, part] of parts.entries()) {
    parent = path.join(parent, part);
    await directory(parent, create);
    if (create) observe(v, parts.slice(0, i + 1).join("/"));
  }
  return path.join(parent, name);
}
async function readSafe(target, binary = false) {
  const st = await fs.lstat(target);
  if (!st.isFile() || st.isSymbolicLink()) throw Error("Unsafe vault entry");
  if (binary && st.size > attachmentLimit)
    throw Error("Attachment exceeds 50 MB");
  const handle = await fs.open(
    target,
    constants.O_RDONLY |
      (constants.O_NOFOLLOW || 0) |
      (constants.O_NONBLOCK || 0),
  );
  try {
    const actual = await handle.stat();
    if (!sameFile(actual, st)) throw changed();
    const data = await handle.readFile();
    const after = await handle.stat();
    if (after.size !== actual.size || after.mtimeMs !== actual.mtimeMs)
      throw changed();
    if (binary) return { data, st };
    let content;
    try {
      content = new TextDecoder("utf-8", {
        fatal: true,
        ignoreBOM: true,
      }).decode(data);
    } catch {
      throw Error("Unable to decode " + path.basename(target) + " as UTF-8");
    }
    if (content.includes("\0"))
      throw Error("Binary content in " + path.basename(target));
    return { content, st };
  } finally {
    await handle.close();
  }
}
async function appearance(v) {
  const themes = [],
    snippets = [];
  const names = async (sub) => {
    try {
      const dir = await locate(v, sub);
      await directory(dir);
      return (await fs.readdir(dir, { withFileTypes: true }))
        .filter((x) => !x.isSymbolicLink() && !x.name.startsWith("."))
        .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
      return [];
    }
  };
  const read = async (sub) => {
    try {
      const target = await locate(v, sub);
      const info = await fs.lstat(target);
      if (info.size > 4_000_000 || !info.isFile()) return;
      return (await readSafe(target)).content.replace(/^\uFEFF/, "");
    } catch {
      return;
    }
  };
  for (const entry of await names(".obsidian/themes")) {
    if (!entry.isDirectory()) continue;
    const sub = ".obsidian/themes/" + entry.name + "/";
    const css = await read(sub + "theme.css");
    if (!css) continue;
    let m;
    try {
      m = JSON.parse(await read(sub + "manifest.json"));
    } catch {}
    themes.push({
      name: typeof m?.name === "string" ? m.name : entry.name,
      css,
      author: typeof m?.author === "string" ? m.author : undefined,
      version: typeof m?.version === "string" ? m.version : undefined,
    });
  }
  for (const entry of await names(".obsidian/snippets")) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".css")) continue;
    const css = await read(".obsidian/snippets/" + entry.name);
    if (css) snippets.push({ name: entry.name.slice(0, -4), css });
  }
  return { themes, snippets };
}
// Watch visible directories individually. Recursive native watchers can cross
// symlinks into unrelated trees. Notifications never update the edit baseline.
const digest = (text) => createHash("sha256").update(text).digest("hex");
const mediaStamp = (st) => [st.dev, st.ino, st.size, st.mtimeMs].join(":");
function stopWatching(v) {
  if (!v) return;
  clearTimeout(v.timer);
  for (const watcher of v.watchers.values()) watcher.close();
  v.watchers.clear();
}
function notify(v, key) {
  if (current !== v || !win || win.isDestroyed()) return;
  win.webContents.send("vault-changed", v.token, key);
}
async function checkChange(v, key) {
  const prior = v.baseline.get(key);
  try {
    valid(key);
    const target = await locate(v, key);
    const st = await fs.lstat(target);
    if (st.isDirectory()) return prior !== "dir";
    if (!st.isFile()) return prior !== undefined;
    if (filePattern.test(key))
      return prior !== digest((await readSafe(target)).content);
    if (attachmentType(key)) return prior !== mediaStamp(st);
    return prior !== undefined;
  } catch (e) {
    return prior !== undefined || e.code !== "ENOENT";
  }
}
function observe(v, folder) {
  if (folder) v.baseline.set(folder, "dir");
  if (!win || current !== v || v.watchers.has(folder)) return;
  try {
    const watcher = require("node:fs").watch(
      path.join(v.dir, folder),
      { persistent: false },
      (_, name) => {
        if (
          current !== v ||
          !name ||
          name.startsWith(".") ||
          name.includes("/") ||
          name.includes("\\")
        )
          return;
        const key = folder ? folder + "/" + name : name;
        v.dirty.add(key);
        // Drain each burst after any pending local write has committed.
        if (v.timer) return;
        v.timer = setTimeout(() => {
          v.timer = undefined;
          const batch = [...v.dirty];
          v.dirty.clear();
          pending = pending
            .then(async () => {
              for (const candidate of batch) {
                if (v !== current) return;
                if (await checkChange(v, candidate)) {
                  notify(v, candidate);
                  break;
                }
              }
            })
            .catch(() => {});
        }, 240);
      },
    );
    watcher.on("error", () => {
      watcher.close();
      v.watchers.delete(folder);
    });
    v.watchers.set(folder, watcher);
  } catch {
    /* Some network volumes cannot be watched. Content checks remain active. */
  }
}
async function scan(dir, inspectOnly = false) {
  const v = {
    dir,
    token: randomUUID(),
    stat: await directory(dir),
    watchers: new Map(),
    baseline: new Map(),
    dirty: new Set(),
  };
  const files = {},
    created = {},
    modified = {},
    attachments = [],
    folders = [];
  async function walk(p) {
    const here = path.join(dir, p);
    await directory(here);
    for (const e of await fs.readdir(here, { withFileTypes: true })) {
      if (e.name.startsWith(".") || e.isSymbolicLink()) continue;
      const key = p + e.name;
      if (e.isDirectory()) {
        valid(key);
        folders.push(key);
        await walk(key + "/");
      } else if (e.isFile() && attachmentType(key)) {
        valid(key);
        const st = await fs.lstat(await locate(v, key));
        if (st.isFile() && st.size <= attachmentLimit) {
          attachments.push(key);
          v.baseline.set(key, mediaStamp(st));
        }
      } else if (e.isFile() && filePattern.test(key)) {
        valid(key, filePattern);
        const { content, st } = await readSafe(await locate(v, key));
        files[key] = content;
        v.baseline.set(key, digest(content));
        created[key] = st.birthtimeMs > 0 ? st.birthtimeMs : st.mtimeMs;
        modified[key] = st.mtimeMs;
      }
    }
  }
  await walk("");
  const styles = await appearance(v);
  await checkRoot(v);
  const key = createHash("sha256").update(dir).digest("hex");
  if (inspectOnly) return { files, attachments };
  stopWatching(current);
  if (current?.dir !== v.dir) resetAgent();
  current = v;
  for (const folder of ["", ...folders]) observe(v, folder);
  return {
    ...styles,
    name: path.basename(dir),
    key,
    files,
    created,
    modified,
    folders,
    attachments: attachments.sort(),
    token: v.token,
  };
}
function active(token) {
  if (!current || token !== current.token)
    throw Error("Vault session changed. Reopen the vault.");
  return current;
}
// Keep opening, verifying and committing in order, even for overlapping renderer requests.
let pending = Promise.resolve();
function handle(name, fn) {
  ipcMain.handle(name, (event, ...args) => {
    if (
      win &&
      (event.sender !== win.webContents ||
        event.senderFrame !== win.webContents.mainFrame ||
        event.senderFrame.url.split("#")[0] !== pathToFileURL(index).href)
    )
      throw Error("Invalid sender");
    const task = pending.then(() => fn(...args));
    pending = task.catch(() => {});
    return task;
  });
}
handle("open", async () => {
  const {
    filePaths: [dir],
  } = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
  if (dir) return scan(await fs.realpath(dir));
});
handle("inspect-vault", async (token) => {
  const v = active(token);
  await checkRoot(v);
  return scan(v.dir, true);
});
handle("reread", async (token) => {
  const v = active(token);
  await checkRoot(v);
  return scan(v.dir);
});
handle("check-folder", async (token, key, destination, expected) => {
  const v = active(token);
  valid(key);
  valid(destination);
  try {
    await fs.lstat(await locate(v, destination));
    throw Error("Destination already exists.");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  const entries = new Set(expected);
  const walk = async (name) => {
    const here = await locate(v, name);
    await directory(here);
    for (const entry of await fs.readdir(here, { withFileTypes: true })) {
      const k = name + "/" + entry.name;
      if (
        !(entry.isDirectory() || entry.isFile()) ||
        !entries.delete(k + (entry.isDirectory() ? "/" : ""))
      )
        throw Error(
          "Folder has hidden, unsupported or changed entries. Move it in your file manager.",
        );
      if (entry.isDirectory()) await walk(k);
    }
  };
  await walk(key);
  if (entries.size) throw changed();
});
handle("remove-empty", async (token, key) => {
  const v = active(token);
  valid(key);
  if (v.baseline.get(key) !== "dir") throw changed();
  const here = await locate(v, key);
  await directory(here);
  await fs.rmdir(here);
  v.watchers.get(key)?.close();
  v.watchers.delete(key);
  v.baseline.delete(key);
});
handle("mkdir", async (token, key) => {
  const v = active(token);
  valid(key);
  await directory(await locate(v, key, true), true);
  observe(v, key);
});
async function verify(v, key, expected) {
  valid(key, filePattern);
  let entry;
  try {
    entry = await readSafe(await locate(v, key));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  if (entry?.content !== expected) throw changed();
  if (entry?.st.nlink > 1) throw Error("File has multiple hard links");
  return entry?.st;
}
handle("preflight", async (token, entries) => {
  const v = active(token);
  for (const [key, expected] of entries) await verify(v, key, expected);
});
handle("write", async (token, key, content, expected) => {
  const v = active(token);
  if (
    content !== null &&
    (typeof content !== "string" ||
      content.includes("\0") ||
      !content.isWellFormed())
  )
    throw Error("Invalid text");
  const before = await verify(v, key, expected);
  if (content === null) {
    if (!before) throw changed();
    await shell.trashItem(await locate(v, key));
    v.baseline.delete(key);
    return;
  }
  await publish(v, key, content, expected, before);
  v.baseline.set(key, digest(content));
});
async function publish(v, key, content, expected, before, binary = false) {
  const target = await locate(v, key, true);
  const tmp = path.join(path.dirname(target), ".slate-" + randomUUID());
  const handle = await fs.open(tmp, "wx", before ? before.mode & 0o777 : 0o600);
  try {
    try {
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      await handle.close();
    }
    // The file may have been edited externally during the write to the temp file.
    const latest = binary
      ? await locate(v, key)
      : await verify(v, key, expected);
    if (before) {
      if (!latest || !sameFile(before, latest)) throw changed();
      await fs.rename(tmp, target);
    } else {
      // link() publishes an already complete file without replacing a competing creation.
      try {
        await fs.link(tmp, target);
      } catch (e) {
        if (!["ENOTSUP", "EOPNOTSUPP", "EPERM", "ENOSYS"].includes(e.code))
          throw e;
        await fs.copyFile(tmp, target, constants.COPYFILE_EXCL);
      }
    }
  } finally {
    await fs.unlink(tmp).catch((e) => {
      if (e.code !== "ENOENT") throw e;
    });
  }
}
handle("saveAttachment", async (token, key, bytes) => {
  const v = active(token);
  valid(key);
  if (!(bytes instanceof ArrayBuffer)) throw Error("Invalid attachment");
  const data = new Uint8Array(bytes);
  validateAttachment(key, data);
  await publish(v, key, data, undefined, undefined, true);
  v.baseline.set(key, mediaStamp(await fs.lstat(await locate(v, key))));
});
handle("readAttachment", async (token, key) => {
  const v = active(token);
  valid(key);
  if (!attachmentType(key)) throw Error("Unsupported attachment type");
  const { data } = await readSafe(await locate(v, key), true);
  validateAttachment(key, data);
  return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
});
handle("web-viewer", (input) => {
  require("./web-viewer.cjs").openViewer(win, input);
  return true;
});

handle("sync-info", () => require("./hosted/desktop.cjs").info());
handle("sync-signin", () => require("./hosted/desktop.cjs").signIn(win));
handle("sync-signout", () => require("./hosted/desktop.cjs").signOut());
handle("sync-transfer", (data) =>
  require("./hosted/desktop.cjs").transfer(data),
);
