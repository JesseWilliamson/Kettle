const { app, BrowserWindow, dialog } = require("electron"),
  fs = require("fs"),
  path = require("path"),
  os = require("os"),
  assert = require("assert");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "slate-"));
app.setPath("userData", dir);
const vault = path.join(dir, "test");
fs.mkdirSync(vault);
const file = path.join(vault, "First.md");
fs.writeFileSync(file, "One");
dialog.showOpenDialog = async () => ({ filePaths: [vault] });
require("./electron.cjs");
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
app.on("browser-window-created", (_, w) => {
  w.webContents.on("console-message", (_, l, m) =>
    console.log(m.slice(0, 300)),
  );
  w.webContents.once("did-finish-load", async () => {
    try {
      w.setContentSize(1440, 900);
      const run = (s) => w.webContents.executeJavaScript(s, true);
      await delay(800);
      console.log(await run("document.body.innerText.slice(0,200)"));
      fs.writeFileSync(
        "Native.png",
        (await w.webContents.capturePage()).toPNG(),
      );
      await run('document.querySelector("[aria-label=Settings]").click()');
      await delay(250);
      await run(
        '[...document.querySelectorAll(".prefs-links button")].find(x=>x.innerText==="Files & links").click()',
      );
      await delay(100);
      await run(
        '[...document.querySelectorAll("button")].find(x=>x.innerText==="Open folder as vault").click()',
      );
      await delay(300);
      assert.equal(
        await run('document.querySelector("h1").textContent'),
        "First",
      );
      const type = async (t) => {
        await run('document.querySelector(".cm-content").focus()');
        await w.webContents.insertText(t);
        await delay(300);
      };
      await type("Hello");
      assert(fs.readFileSync(file, "utf8").includes("Hello"));
      fs.writeFileSync(file, "Outside");
      await type("inside");
      assert.equal(fs.readFileSync(file, "utf8"), "Outside");
      assert(
        await run(
          'document.querySelector(".error").innerText.includes("changed outside")',
        ),
      );
      console.log("PASS native vault load, edit, conflict handling");
      app.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});
