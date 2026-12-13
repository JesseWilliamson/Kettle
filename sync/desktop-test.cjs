// Use a synthetic HTTPS protocol handler, no real network or user account.
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  assert = require("node:assert/strict");
app.setPath(
  "userData",
  fs.mkdtempSync(path.join(os.tmpdir(), "slate-sync-desktop-")),
);
app.commandLine.appendSwitch("host-resolver-rules", "MAP * ~NOTFOUND");
app.whenReady().then(async () => {
  try {
    const parent = new BrowserWindow({ show: false });
    const broker = require("../hosted/desktop.cjs");
    const origin = require("../hosted/origin.cjs");
    let n = 0,
      redirect = false,
      called = 0,
      guest,
      head,
      unsafe = 0;
    app.on("session-created", (s) => {
      if (s === session.defaultSession) return;
      guest = s;
      s.protocol.handle("https", async (req) => {
        const url = new URL(req.url);
        const send = (status, body) =>
          new Response(JSON.stringify(body), {
            status,
            headers: {
              "Content-Type": "application/json",
              "X-Slate-Sync": "1",
            },
          });
        if (url.origin !== origin) {
          unsafe++;
          return send(403, {});
        }
        if (url.pathname === "/v1/session") {
          n++;
          if (n === 1) return send(401, {});
          return send(200, { signedIn: true });
        }
        if (req.headers.get("origin") && req.headers.get("origin") !== origin)
          return send(403, {});
        if (!req.headers.get("X-Slate-Token")) return send(403, {});
        called++;
        if (redirect)
          return Response.redirect("https://wrong.invalid/untrusted");
        if (req.method === "GET") return head ? send(200, head) : send(404, {});
        const data = await req.json();
        head = { revision: data.revision + 1, payload: data.payload };
        return send(201, { revision: head.revision });
      });
    });
    const requests = [];
    app.on("browser-window-created", (_, win) => {
      requests.push(win.webContents.session);
      assert(!win.webContents.getLastWebPreferences().preload);
    });
    const item = { method: "GET", id: "a".repeat(43), token: "b".repeat(43) };
    await assert.rejects(broker.transfer(item));
    const account = await broker.signIn(parent);
    assert(account.signedIn);
    assert.notEqual(guest, parent.webContents.session);
    assert(requests.length === 1 && requests[0] === guest);
    await assert.rejects(broker.transfer({ ...item, id: "../../escape" }));
    await assert.rejects(broker.transfer({ ...item, method: "POST" }));
    await assert.rejects(
      broker.transfer({
        ...item,
        method: "PUT",
        body: JSON.stringify({ revision: 0, payload: "unwrapped" }),
      }),
    );
    assert.equal(called, 0);
    assert.equal((await broker.transfer(item)).status, 404);
    const body = JSON.stringify({
      revision: 0,
      payload: "AQ" + "b".repeat(60),
    });
    assert.equal(
      (await broker.transfer({ ...item, method: "PUT", body })).status,
      201,
    );
    assert.equal(JSON.parse((await broker.transfer(item)).body).revision, 1);
    redirect = true;
    await assert.rejects(broker.transfer(item));
    assert.equal(unsafe, 0);
    await broker.signOut();
    assert(!broker.info().signedIn);
    await assert.rejects(broker.transfer(item));
    console.log(
      "PASS isolated desktop sign-in fixture, validation, encrypted transport, redirect denial and sign-out",
    );
    app.exit(0);
  } catch (e) {
    console.error(e);
    app.exit(1);
  }
});
