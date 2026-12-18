const path = require("node:path");
const { pathToFileURL } = require("node:url");
const runtime = path.join(
  __dirname,
  "..",
  ".chatgpt-runtime",
  "dist",
  "index.js",
);
const installed = require("node:fs").existsSync(runtime);
class Notice extends Error {}
function failure(e) {
  if (e instanceof Notice) return e;
  if (
    e?.status === 429 ||
    e?.code === "subscription_sharing_usage_limit_exceeded"
  )
    return new Notice(
      "ChatGPT usage limit reached. Open Manage usage to review your limits.",
    );
  if (e?.code === "subscription_sharing_user_not_eligible")
    return new Notice(
      "This account or workspace is ineligible for ChatGPT plan usage.",
    );
  if (e?.code === "access_denied")
    return new Notice("Sign-in declined. You can try again when you’re ready.");
  if (e?.code === "account_mismatch")
    return new Notice(
      "Choose the original ChatGPT account or use Add account.",
    );
  if (e?.code === "model_not_found")
    return new Notice(
      "Refresh the model list and choose an available ChatGPT model.",
    );
  if (
    e?.status === 401 ||
    [
      "invalid_grant",
      "sign_in_required",
      "invalid_refresh_token",
      "refresh_token_expired",
      "refresh_token_invalidated",
      "refresh_token_reused",
    ].includes(e?.code)
  )
    return new Notice("Reconnect your ChatGPT account.");
  if (e?.name === "AbortError" || e?.code === "cancelled")
    return new Notice("ChatGPT request cancelled.");
  return new Notice(
    "ChatGPT could not complete the request. Check your connection and reconnect if needed.",
  );
}

function config({ app, shell, safeStorage }, platform = process.platform) {
  const available = () =>
    app.isReady() &&
    safeStorage.isEncryptionAvailable() &&
    (platform !== "linux" ||
      ["gnome_libsecret", "kwallet", "kwallet5", "kwallet6"].includes(
        safeStorage.getSelectedStorageBackend(),
      ));
  function check() {
    if (!available())
      throw new Notice(
        "Unlock your system keyring to use ChatGPT. On Linux use Secret Service or KWallet.",
      );
  }
  return {
    appName: "Kettle Notes",
    appId: "kettle-notes",
    sendHostId: true,
    redirectPort: 0,
    storageDir: path.join(app.getPath("userData"), "chatgpt"),
    credentialEncryption: {
      id: "kettle-safe-storage-v1",
      isAvailable: available,
      encrypt(value) {
        check();
        return safeStorage.encryptString(value);
      },
      decrypt(bytes) {
        check();
        return safeStorage.decryptString(Buffer.from(bytes));
      },
    },
    openBrowser(url) {
      const target = new URL(url);
      if (
        target.origin !== "https://auth.openai.com" ||
        target.username ||
        target.password
      )
        throw new Notice("Unexpected sign-in destination.");
      return shell.openExternal(target.href);
    },
  };
}

function install({
  electron,
  getWindow,
  index,
  load = () => import(pathToFileURL(runtime).href),
}) {
  let client,
    loading,
    changing = false,
    catalog,
    active = "";
  const inflight = new Map();
  const instructions = require("node:fs").readFileSync(
    path.join(__dirname, "Kettle.md"),
    "utf8",
  );
  const settings = config(electron);
  async function getClient() {
    if (!settings.credentialEncryption.isAvailable())
      throw new Notice(
        "Unlock your OS keyring to use ChatGPT. Linux requires Secret Service or KWallet.",
      );
    loading ??= load().then((m) => (client = m.createChatGPT(settings)));
    return loading;
  }
  let computer,
    owner,
    timer,
    modelsAllowed = new Set();
  function closeComputer() {
    clearInterval(timer);
    computer?.close();
    computer = undefined;
    owner = "";
  }
  function reset() {
    closeComputer();
    client?.cancelSignIn();
    for (const c of inflight.values()) c.abort();
    catalog?.abort();
    active = "";
  }
  function handle(name, fn) {
    electron.ipcMain.handle("chatgpt-" + name, async (e, arg) => {
      const w = getWindow();
      if (
        !w ||
        w.isDestroyed() ||
        e.sender !== w.webContents ||
        !e.senderFrame ||
        e.senderFrame !== w.webContents.mainFrame ||
        e.senderFrame.url.split("#")[0] !== pathToFileURL(index).href
      )
        throw Error("Untrusted ChatGPT request");
      try {
        return await fn(arg);
      } catch (err) {
        throw Error(failure(err).message);
      }
    });
  }
  const valid = (s) => typeof s === "string" && s.length > 0 && s.length <= 256;
  for (const action of ["status", "signIn", "add", "select", "signOut"]) {
    handle(action, async (id) => {
      if (changing) throw new Notice("Wait for the current account change.");
      if ((action === "select" || id !== undefined) && !valid(id))
        throw new Notice("Select a saved account.");
      changing = true;
      if (action !== "status") reset();
      try {
        const api = await getClient();
        if (action === "signOut") await api.disconnect();
        if (action === "select") await api.selectProfile(id);
        let error;
        if (action === "signIn" || action === "add") {
          try {
            const state = await api.signIn({
              ...(action === "add"
                ? { newProfile: true }
                : id
                  ? { profileId: id, reconsent: true }
                  : {}),
              signal: AbortSignal.timeout(180000),
            });
            if (state.status !== "connected") throw failure(state.error);
          } catch (e) {
            // The SDK can retain a registration even if the code exchange fails.
            // Keep it available for retry, along with any previous active account.
            if (e?.code === "cancelled" || e?.name === "AbortError") throw e;
            error = failure(e).message;
          }
        }
        let s = await api.getSession();
        const saved = await api.listProfiles();
        const profiles = saved.map((p) => {
          const email = p.identity?.email;
          const duplicate =
            email &&
            saved.some(
              (other) => other.id !== p.id && other.identity?.email === email,
            );
          return {
            id: p.id,
            label: p.pending
              ? p.label + " · Finish sign-in"
              : duplicate
                ? p.label + " · " + email
                : email || p.label,
            pending: !!p.pending,
          };
        });
        let models = [];
        active = "";
        if (s.status === "connected" && s.sharing) {
          catalog = new AbortController();
          try {
            models = (
              await api.listModels({
                signal: AbortSignal.any([
                  catalog.signal,
                  AbortSignal.timeout(20000),
                ]),
              })
            ).map((m) => ({ slug: m.slug, label: m.displayName || m.slug }));
            modelsAllowed = new Set(models.map((m) => m.slug));
            active = s.profileId;
          } catch (e) {
            // Refreshing credentials during discovery can require a new sign-in.
            s = await api.getSession();
            error ??= failure(e).message;
          } finally {
            catalog = undefined;
          }
        }
        return {
          connected: s.status === "connected",
          sharing: s.status === "connected" && s.sharing,
          profileId: s.profileId || profiles.find((p) => p.pending)?.id || "",
          profiles,
          models,
          error,
        };
      } finally {
        if (owner && owner !== active) closeComputer();
        changing = false;
      }
    });
  }
  handle("usage", () =>
    electron.shell.openExternal("https://chatgpt.com/settings/usage"),
  );
  handle("cancel", (id) => {
    if (valid(id)) inflight.get(id)?.abort();
  });
  handle("prompt", (req) => prompt(req));
  async function prompt(req, system = instructions, signal) {
    const { id, model, input, profileId } = req || {};
    if (
      !valid(id) ||
      !valid(model) ||
      !valid(profileId) ||
      typeof input !== "string" ||
      !input.trim() ||
      input.length > 120000 ||
      inflight.has(id)
    )
      throw new Notice("Invalid or oversized ChatGPT request.");
    if (changing || active !== profileId)
      throw new Notice("Refresh the selected ChatGPT account.");
    const controller = new AbortController();
    inflight.set(id, controller);
    try {
      const api = await getClient(),
        s = await api.getSession();
      if (
        controller.signal.aborted ||
        changing ||
        active !== profileId ||
        s.status !== "connected" ||
        !s.sharing ||
        s.profileId !== profileId
      )
        throw new Notice(
          "Check your selected account and enable ChatGPT plan usage.",
        );
      const { text } = await api.streamResponse({
        input,
        model,
        instructions: system,
        signal: AbortSignal.any([
          controller.signal,
          ...(signal ? [signal] : []),
          AbortSignal.timeout(120000),
        ]),
      });
      if (controller.signal.aborted || active !== profileId)
        throw new Notice("ChatGPT request cancelled.");
      if (!text?.trim()) throw new Notice("ChatGPT returned no text.");
      return text;
    } finally {
      inflight.delete(id);
    }
  }
  handle("computer", async (req) => {
    const { openComputer } = await import("../computer/desktop.mjs");
    if (
      !active ||
      changing ||
      req.profileId !== active ||
      !settings.credentialEncryption.isAvailable()
    )
      throw new Notice("Connect your ChatGPT account and unlock your keyring.");
    if (!computer) {
      const profile = active;
      computer = openComputer(
        settings,
        profile,
        async ({ model, input, system, signal }) => {
          if (!modelsAllowed.has(model)) throw Error("Model unavailable");
          try {
            return await prompt(
              {
                id: require("node:crypto").randomUUID(),
                profileId: profile,
                model,
                input,
              },
              system,
              signal,
            );
          } catch (e) {
            if (
              owner === profile &&
              (e?.status === 429 ||
                e?.code === "subscription_sharing_usage_limit_exceeded")
            ) {
              computer.command({ id: "default", op: "pauseAll" });
            }
            throw e;
          }
        },
      );
      owner = profile;
      timer = setInterval(() => {
        if (
          !changing &&
          active === owner &&
          settings.credentialEncryption.isAvailable()
        )
          void computer.tick().catch(() => {});
      }, 30000);
      timer.unref();
    }
    if (req.op === "save" && !modelsAllowed.has(req.config?.model))
      throw new Notice("Select an available ChatGPT model.");
    try {
      return computer.command(req);
    } catch {
      throw new Notice(
        "Refresh the computer and check settings and run limits.",
      );
    }
  });
  return reset;
}
module.exports = { install, installed, config };
