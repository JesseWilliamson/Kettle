// The login WebContents gets an isolated, in-memory partition and no preload.
// Only a verified main Kettle Notes renderer can ask the broker to transfer ciphertext.
const { BrowserWindow, session } = require("electron");
const { randomUUID } = require("node:crypto");
const origin = require("./origin.cjs");
const root = new URL(origin);
if (root.protocol !== "https:" || root.origin !== origin)
  throw Error("Invalid hosted Kettle Notes origin");
const sessionURL = origin + "/v1/session";
const max = 17 * 1024 * 1024;
let account,
  login,
  authorized = false;
const validID = (x) => typeof x === "string" && /^[a-zA-Z0-9_-]{43}$/.test(x);
function isSyncPath(raw) {
  try {
    const url = new URL(raw);
    return (
      url.origin === origin &&
      !url.search &&
      !url.hash &&
      /^\/v1\/vaults\/[a-zA-Z0-9_-]{43}$/.test(url.pathname)
    );
  } catch {
    return false;
  }
}
function allowedLogin(raw) {
  try {
    const url = new URL(raw);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.port &&
      (url.origin === origin ||
        /(^|\.)(chatgpt\.com|openai\.com)$/.test(url.hostname) ||
        [
          "accounts.google.com",
          "appleid.apple.com",
          "login.live.com",
          "login.microsoftonline.com",
        ].includes(url.hostname))
    );
  } catch {
    return false;
  }
}
function createSession() {
  const auth = session.fromPartition("slate-login-" + randomUUID(), {
    cache: false,
  });
  auth.setPermissionRequestHandler((_w, _p, reply) => reply(false));
  auth.setPermissionCheckHandler(() => false);
  auth.on("will-download", (e) => e.preventDefault());
  auth.webRequest.onBeforeRequest((details, done) =>
    done({ cancel: !details.url.startsWith("https:") }),
  );
  auth.webRequest.onBeforeSendHeaders(({ requestHeaders, url }, done) => {
    const sensitive = Object.keys(requestHeaders).some(
      (k) => k.toLowerCase() === "x-slate-token",
    );
    done({ cancel: sensitive && !isSyncPath(url), requestHeaders });
  });
  return auth;
}
async function readBody(response, budget) {
  if (Number(response.headers.get("content-length")) > budget) {
    await response.body?.cancel();
    throw Error("Sync response exceeds allowed size");
  }
  if (!response.body) return "";
  const reader = response.body.getReader(),
    decoder = new TextDecoder("utf8", { fatal: true });
  let body = "",
    size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > budget) {
      await reader.cancel();
      throw Error("Sync response exceeds allowed size");
    }
    body += decoder.decode(value, { stream: true });
  }
  return body + decoder.decode();
}
async function signedIn(auth) {
  try {
    const res = await auth.fetch(sessionURL, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      credentials: "include",
      signal: AbortSignal.timeout(12000),
    });
    if (
      !res.ok ||
      res.redirected ||
      (res.url && res.url !== sessionURL) ||
      res.headers.get("x-slate-sync") !== "1"
    ) {
      await res.body?.cancel();
      return false;
    }
    const status = JSON.parse(await readBody(res, 4096));
    return status?.signedIn === true;
  } catch {
    return false;
  }
}
function info() {
  return { endpoint: origin, signedIn: authorized };
}
async function signIn(parent) {
  if (login && !login.isDestroyed()) {
    login.focus();
    return info();
  }
  const auth = (account ??= createSession());
  if (await signedIn(auth)) {
    authorized = true;
    return info();
  }
  authorized = false;
  const popup = (login = new BrowserWindow({
    parent,
    modal: true,
    width: 580,
    height: 760,
    autoHideMenuBar: true,
    title: "Sign in to Kettle Notes",
    webPreferences: {
      session: auth,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  }));
  popup.removeMenu();
  const contents = popup.webContents;
  const guard = (e, raw) => {
    if (!allowedLogin(raw)) e.preventDefault();
  };
  contents.on("will-navigate", guard);
  contents.on("will-redirect", guard);
  contents.on("page-title-updated", (e) => e.preventDefault());
  contents.on("did-navigate", (_e, raw) => {
    if (!popup.isDestroyed())
      popup.setTitle("Sign in · " + new URL(raw).origin);
  });
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      if (!popup.isDestroyed()) popup.destroy();
    }, 180000);
    popup.once("closed", () => {
      clearTimeout(timeout);
      if (login === popup) login = undefined;
      resolve(info());
    });
    contents.on("did-finish-load", async () => {
      if (!contents.getURL().startsWith(origin + "/")) return;
      if ((await signedIn(auth)) && account === auth && !popup.isDestroyed()) {
        authorized = true;
        popup.destroy();
      }
    });
    popup.loadURL(sessionURL).catch(() => {
      if (!popup.isDestroyed())
        popup.setTitle("Sign-in unavailable · close to return to Kettle Notes");
    });
  });
}
async function signOut() {
  authorized = false;
  if (login && !login.isDestroyed()) login.destroy();
  const old = account;
  account = undefined;
  if (old) await old.clearStorageData();
  return info();
}
async function transfer(data) {
  if (!authorized || !account) throw Error("Sign in to Kettle Notes before syncing");
  const { method, id, token, body } = data || {};
  if (!validID(id) || !validID(token) || !["GET", "PUT"].includes(method))
    throw Error("Invalid sync request");
  if (method === "PUT") {
    if (typeof body !== "string" || body.length > max + 128)
      throw Error("Invalid sync upload size");
    let parsed;
    try {
      parsed = JSON.parse(body);
    } catch {
      throw Error("Invalid sync upload");
    }
    if (
      !Number.isSafeInteger(parsed?.revision) ||
      parsed.revision < 0 ||
      typeof parsed.payload !== "string" ||
      parsed.payload.length < 60 ||
      parsed.payload.length > max ||
      !/^[A-Za-z0-9_-]+$/.test(parsed.payload) ||
      JSON.stringify({ revision: parsed.revision, payload: parsed.payload }) !==
        body
    )
      throw Error("Invalid encrypted upload");
  } else if (body !== undefined) throw Error("Unexpected sync request body");
  const url = origin + "/v1/vaults/" + id;
  try {
    const res = await account.fetch(url, {
      method,
      headers: {
        "X-Slate-Token": token,
        ...(method === "PUT"
          ? { "Content-Type": "application/json", Origin: origin }
          : {}),
      },
      body,
      redirect: "error",
      cache: "no-store",
      credentials: "include",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(75000),
    });
    if (
      res.redirected ||
      (res.url && res.url !== url) ||
      res.headers.get("x-slate-sync") !== "1"
    ) {
      await res.body?.cancel();
      authorized = false;
      throw Error("Unexpected sync destination");
    }
    if (res.status === 401) authorized = false;
    return {
      status: res.status,
      body: await readBody(res, method === "GET" ? max + 4096 : 4096),
    };
  } catch {
    throw Error(
      "Unable to contact the verified sync service. Check sign-in and connectivity.",
    );
  }
}
module.exports = { info, signIn, signOut, transfer };
