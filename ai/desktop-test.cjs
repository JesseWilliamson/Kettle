const { test } = require("node:test"),
  assert = require("node:assert/strict");
const fs = require("node:fs/promises"),
  os = require("node:os"),
  path = require("node:path");
const { pathToFileURL } = require("node:url");
const { install, profile } = require("./desktop-acp.cjs");
test("ACP main validates the sender, native selection, temporary folder and permission choices", async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), "filament-profile-"));
  const selected = path.join(folder, "Example.json");
  const index = path.join(folder, "index.html");
  const methods = {},
    output = [];
  const frame = { url: pathToFileURL(index).href };
  const win = {
    isDestroyed: () => false,
    webContents: {
      mainFrame: frame,
      isDestroyed: () => false,
      send: (...args) => output.push(args),
    },
  };
  const event = { sender: win.webContents, senderFrame: frame };
  let approve = false;
  const reset = install({
    index,
    getWindow: () => win,
    getFolder: () => undefined,
    ipcMain: { handle: (name, cb) => (methods[name] = cb) },
    dialog: {
      showOpenDialog: async () => ({ filePaths: [selected] }),
      showMessageBox: async (w, opt) => {
        assert.equal(opt.defaultId, 0);
        assert.equal(opt.cancelId, 0);
        return { response: approve ? 1 : 0 };
      },
    },
  });
  t.after(async () => {
    reset();
    await fs.rm(folder, { recursive: true, force: true });
  });
  assert.throws(
    () => methods["acp-status"]({ ...event, senderFrame: { ...frame } }),
    /Invalid/,
  );
  for (const invalid of [
    { command: "./foo" },
    { command: process.execPath, env: {} },
    { command: process.execPath, args: ["a\n"] },
  ]) {
    await fs.writeFile(selected, JSON.stringify(invalid));
    await assert.rejects(profile(selected));
  }
  await fs.writeFile(
    selected,
    JSON.stringify({
      command: process.execPath,
      args: [path.join(__dirname, "acp-fixture.cjs")],
    }),
  );
  assert.equal(await methods["acp-choose"](event), null);
  approve = true;
  assert.deepEqual(await methods["acp-choose"](event), {
    name: "Example.json",
  });
  const send = (id, prompt) =>
    methods["acp-prompt"](event, { id, thread: "one", prompt });
  assert.equal(await send("first", "hi"), "reply agent-0/1/hi");
  assert.deepEqual(output[0], ["acp-update", "first", "reply "]);
  approve = false;
  assert.equal(await send("second", "ask"), "cancelled");
  approve = true;
  assert.equal(await send("third", "ask"), "once");
  methods["acp-disconnect"](event);
  await assert.rejects(send("fourth", "hi"), /Choose/);
});
