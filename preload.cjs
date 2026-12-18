const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("slate", {
  computer: process.argv.includes("--kettle-chatgpt")
    ? (data) => ipcRenderer.invoke("chatgpt-computer", data)
    : undefined,
  chatgpt: process.argv.includes("--kettle-chatgpt")
    ? {
        status: () => ipcRenderer.invoke("chatgpt-status"),
        signIn: (id) => ipcRenderer.invoke("chatgpt-signIn", id),
        add: () => ipcRenderer.invoke("chatgpt-add"),
        select: (id) => ipcRenderer.invoke("chatgpt-select", id),
        signOut: () => ipcRenderer.invoke("chatgpt-signOut"),
        usage: () => ipcRenderer.invoke("chatgpt-usage"),
        prompt: (data) => ipcRenderer.invoke("chatgpt-prompt", data),
        cancel: (id) => ipcRenderer.invoke("chatgpt-cancel", id),
      }
    : undefined,
  acp: {
    status: () => ipcRenderer.invoke("acp-status"),
    discover: () => ipcRenderer.invoke("acp-discover"),
    choose: (request) => ipcRenderer.invoke("acp-choose", request),
    disconnect: () => ipcRenderer.invoke("acp-disconnect"),
    prompt: (data) => ipcRenderer.invoke("acp-prompt", data),
    cancel: (id) => ipcRenderer.invoke("acp-cancel", id),
    onUpdate: (listener) => {
      const receive = (_event, id, text) => listener(id, text);
      ipcRenderer.on("acp-update", receive);
      return () => ipcRenderer.removeListener("acp-update", receive);
    },
  },
  onExternalChange: (listener) => {
    const onChange = (_e, token, key) => listener(token, key);
    ipcRenderer.on("vault-changed", onChange);
    return () => ipcRenderer.removeListener("vault-changed", onChange);
  },
  syncInfo: () => ipcRenderer.invoke("sync-info"),
  syncSignIn: () => ipcRenderer.invoke("sync-signin"),
  syncSignOut: () => ipcRenderer.invoke("sync-signout"),
  syncTransfer: (data) => ipcRenderer.invoke("sync-transfer", data),
  openWeb: (url) => ipcRenderer.invoke("web-viewer", url),
  open: () => ipcRenderer.invoke("open"),
  inspectVault: (token) => ipcRenderer.invoke("inspect-vault", token),
  reread: (token) => ipcRenderer.invoke("reread", token),
  write: (token, key, value, expected) =>
    ipcRenderer.invoke("write", token, key, value, expected),
  readAttachment: (token, key) =>
    ipcRenderer.invoke("readAttachment", token, key),
  saveAttachment: (token, key, data) =>
    ipcRenderer.invoke("saveAttachment", token, key, data),
  checkFolder: (token, key, destination, expected) =>
    ipcRenderer.invoke("check-folder", token, key, destination, expected),
  removeEmpty: (token, key) => ipcRenderer.invoke("remove-empty", token, key),
  mkdir: (token, key) => ipcRenderer.invoke("mkdir", token, key),
  preflight: (token, entries) =>
    ipcRenderer.invoke("preflight", token, entries),
});
