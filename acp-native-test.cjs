const { app, dialog } = require("electron"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "filament-e2e-"));
app.setPath("userData", dir);
const node = process.env.PATH.split(path.delimiter)
  .map((d) => path.join(d, "node"))
  .find((n) => path.isAbsolute(n) && fs.existsSync(n));
const profile = path.join(dir, "Test agent.json");
fs.writeFileSync(
  profile,
  JSON.stringify({
    command: node,
    args: [path.join(__dirname, "ai", "acp-fixture.cjs")],
  }),
);
dialog.showOpenDialog = async () => ({ filePaths: [profile] });
dialog.showMessageBox = async () => ({ response: 1 });
const watchdog = setTimeout(() => app.exit(2), 30000);
app.on("browser-window-created", (_, win) => {
  win.webContents.once("did-finish-load", async () => {
    try {
      const run = (s) => win.webContents.executeJavaScript(s, true);
      const reply = await run(`(async()=>{
    const a=window.slate.acp;
    const selected=await a.choose();
    const parts=[];
    const off=a.onUpdate((id,text)=>parts.push(text));
    const prompt=(id,thread,prompt)=>a.prompt({id,thread,prompt});
    const first=await prompt("q1","a","hello");
    const second=await prompt("q2","b","hello");
    const result=await prompt("q3","a","ask");
    off();await a.disconnect();
    return [selected.name,first,second,result,parts.join(""),await a.status()];
   })()`);
      assert.deepEqual(reply, [
        "Test agent.json",
        "reply agent-0/1/hello",
        "reply agent-1/1/hello",
        "once",
        "reply agent-0/1/helloreply agent-1/1/helloonce",
        null,
      ]);
      console.log(
        "PASS Electron sandbox, preload, ACP stdio agent, permission dialog, sessions and disconnect",
      );
      clearTimeout(watchdog);
      app.exit(0);
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});
require("./electron.cjs");
