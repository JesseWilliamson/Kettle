const { app, session, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const os = require("node:os"),
  fs = require("node:fs"),
  path = require("node:path");
app.setPath("userData", fs.mkdtempSync(path.join(os.tmpdir(), "slate-view-")));
app.whenReady().then(async () => {
  try {
    const { openViewer } = require("./web-viewer.cjs");
    const main = new BrowserWindow({ show: false });
    for (const s of [
      "file:///",
      "http://test.invalid",
      "https://user:password@test.invalid",
    ])
      assert.throws(() => openViewer(main, s));
    app.on("session-created", (s) => {
      if (s !== session.defaultSession)
        s.protocol.handle(
          "https",
          () =>
            new Response(
              "<html><title>Fixture</title><body>Private fixture</body></html>",
              { headers: { "content-type": "text/html" } },
            ),
        );
    });
    const child = openViewer(main, "https://test.invalid/fixture");
    assert.notEqual(child.webContents.session, main.webContents.session);
    await once(child.webContents, "did-finish-load");
    assert.deepEqual(
      await child.webContents.executeJavaScript(
        "[typeof window.slate,typeof require,document.body.textContent]",
      ),
      ["undefined", "undefined", "Private fixture"],
    );
    child.close();
    console.log(
      "PASS viewer URL policy, isolated session, HTTPS test page without vault bindings",
    );
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
