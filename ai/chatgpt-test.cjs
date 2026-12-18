const test = require("node:test");
const assert = require("node:assert/strict");
const { install, config, installed } = require("./chatgpt.cjs");
const fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path");
function setup(t, real = false) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kettle-oauth-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const calls = {},
    urls = [];
  const electron = {
    app: { isReady: () => true, getPath: () => dir },
    safeStorage: {
      isEncryptionAvailable: () => true,
      getSelectedStorageBackend: () => "gnome_libsecret",
    },
    shell: {
      openExternal: async (url) => {
        urls.push(new URL(url));
      },
    },
    ipcMain: { handle: (key, fn) => (calls[key] = fn) },
  };
  const frame = { url: "file:///app/index.html" },
    sender = { mainFrame: frame },
    win = { webContents: sender, isDestroyed: () => false };
  const session = {
    profileId: "one",
    sharing: true,
    status: "connected",
    accessToken: "sensitive",
  };
  const api = {
    getSession: async () => session,
    listProfiles: async () => [
      { id: "one", label: "Personal", token: "sensitive" },
    ],
    listModels: async () => [{ slug: "model", displayName: "Example" }],
    cancelSignIn() {},
    disconnect: async () => (session.status = "disconnected"),
    streamResponse: async (opts) => {
      assert.match(opts.instructions, /Kettle Notes/);
      return { text: "reply" };
    },
  };
  const reset = install({
    electron,
    getWindow: () => win,
    index: "/app/index.html",
    load: real ? undefined : async () => ({ createChatGPT: () => api }),
  });
  t.after(reset);
  return {
    electron,
    urls,
    api,
    reset,
    session,
    call: (name, data, f = frame) =>
      calls["chatgpt-" + name]({ sender, senderFrame: f }, data),
  };
}
const request = { id: "one", profileId: "one", model: "model", input: "hello" };
test("only the main frame can use the bridge and tokens stay in main", async (t) => {
  const { call, session } = setup(t);
  await assert.rejects(
    call("status", null, { url: "file:///app/index.html" }),
    /Untrusted/,
  );
  const state = await call("status");
  assert.ok(!JSON.stringify(state).includes("sensitive"));
  assert.equal(await call("prompt", request), "reply");
  await assert.rejects(
    call("prompt", { ...request, profileId: "two" }),
    /account/,
  );
  session.sharing = false;
  await assert.rejects(call("prompt", request), /plan usage/);
  assert.deepEqual((await call("status")).models, []);
  assert.equal((await call("signOut")).connected, false);
});
test("rejects weak keyrings and unexpected destinations", async (t) => {
  const { electron, call, urls } = setup(t);
  electron.safeStorage.isEncryptionAvailable = () => false;
  await assert.rejects(call("status"), /keyring/);
  electron.safeStorage.isEncryptionAvailable = () => true;
  electron.safeStorage.getSelectedStorageBackend = () => "basic_text";
  const c = config(electron, "linux");
  assert.throws(() => c.credentialEncryption.encrypt("unused"), /keyring/);
  assert.throws(() => c.openBrowser("https://example.com"), /destination/);
  await call("usage");
  assert.equal(urls[0].href, "https://chatgpt.com/settings/usage");
});
test("failed sign-in can resume a saved registration without losing the selected account", async (t) => {
  const { api, call, session } = setup(t);
  const identity = { email: "same@example.com" };
  api.listProfiles = async () => [
    { id: "one", label: "Connection 1", identity },
    { id: "two", label: "Connection 2", identity },
    { id: "three", label: "Connection 3", pending: true },
  ];
  api.signIn = async () => {
    throw Object.assign(Error("sensitive"), { code: "access_denied" });
  };
  const saved = await call("add");
  assert.match(saved.error, /declined/);
  assert.equal(saved.profileId, "one");
  assert.equal(await call("prompt", request), "reply");
  assert.notEqual(saved.profiles[0].label, saved.profiles[1].label);
  assert.equal(saved.profiles[2].pending, true);
  session.status = "disconnected";
  delete session.profileId;
  assert.equal((await call("status")).profileId, "three");
  api.signIn = async ({ profileId }) => {
    assert.equal(profileId, "three");
    return Object.assign(session, { status: "connected", profileId });
  };
  assert.equal((await call("signIn", "three")).sharing, true);
});
test("a revoked refresh during model discovery prompts sign-in", async (t) => {
  const { api, call, session } = setup(t);
  api.listModels = async () => {
    session.status = "reauth_required";
    throw Object.assign(Error("sensitive"), { code: "refresh_token_expired" });
  };
  const state = await call("status");
  assert.equal(state.connected, false);
  assert.equal(state.sharing, false);
  assert.match(state.error, /Reconnect/);
});
test("limit errors are redacted and cancellation aborts requests", async (t) => {
  const { api, call } = setup(t);
  await call("status");
  api.streamResponse = async () => {
    throw Object.assign(Error("sensitive"), { status: 429 });
  };
  await assert.rejects(
    call("prompt", request),
    (e) => /Manage usage/.test(e.message) && !e.message.includes("sensitive"),
  );
  api.streamResponse = ({ signal }) =>
    new Promise((resolve, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );
  const pending = call("prompt", request);
  await new Promise(setImmediate);
  await call("cancel", "one");
  await assert.rejects(pending, /cancelled/);
});
test(
  "installed SDK starts loopback OAuth and cancels without opening a browser",
  { skip: !installed, timeout: 10000 },
  async (t) => {
    const { call, reset, urls } = setup(t, true);
    const issuer = "https://auth.openai.com";
    t.mock.method(globalThis, "fetch", async (url) => {
      assert.equal(String(url), issuer + "/.well-known/openid-configuration");
      return Response.json({
        issuer,
        authorization_endpoint: issuer + "/authorize",
        token_endpoint: issuer + "/token",
        jwks_uri: issuer + "/keys",
      });
    });
    const end = assert.rejects(call("signIn"));
    try {
      for (let n = 0; n < 100 && !urls.length; n++)
        await new Promise((r) => setTimeout(r, 40));
      const [url] = urls;
      assert.equal(url?.origin, "https://auth.openai.com");
      const params = url.searchParams;
      assert.match(params.get("ext_agent_host_id"), /^urn:uuid:/);
      assert.equal(params.get("code_challenge_method"), "S256");
      assert.equal(new URL(params.get("redirect_uri")).hostname, "127.0.0.1");
      assert.equal(params.get("agent_name_hint"), "Kettle Notes");
    } finally {
      reset();
      await end;
    }
  },
);

test("desktop computer uses the selected plan, isolates profiles and pauses on quota", async (t) => {
  const { call, electron, api } = setup(t);
  electron.safeStorage.encryptString = (x) => Buffer.from(x);
  electron.safeStorage.decryptString = (x) => x.toString();
  const cmd = (op, extra = {}) =>
    call("computer", { id: "default", profileId: "one", op, ...extra });
  await assert.rejects(cmd("get"));
  await call("status");
  await assert.rejects(cmd("get", { profileId: "two" }));
  const config = {
    name: "Example",
    task: "report",
    repo: "",
    note: "example",
    model: "model",
    interval: 1,
    token: "",
  };
  await assert.rejects(
    cmd("save", { rev: 0, config: { ...config, model: "unknown" } }),
  );
  let state = await cmd("save", { rev: 0, config });
  api.streamResponse = async (opts) => {
    assert.match(opts.input, /example/);
    assert.match(opts.instructions, /Markdown/);
    assert.equal(opts.model, "model");
    return { text: "plan response" };
  };
  async function run() {
    state = await cmd("run", { rev: state.rev });
    for (let i = 0; i < 40 && state.running; i++) {
      await new Promise((r) => setTimeout(r, 5));
      state = await cmd("get");
    }
    assert.equal(state.running, false);
  }
  await run();
  assert.equal(state.history[0].text, "plan response");
  api.streamResponse = async () => {
    throw Object.assign(Error(), { status: 429 });
  };
  await run();
  assert.equal(state.interval, 0);
  await call("signOut");
  await assert.rejects(cmd("get"));
});
