// Trusted sample only. Never evaluate model output or third-party source on the test host.
const { chromium } = require("playwright-core"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  { promisify } = require("node:util"),
  { execFile } = require("node:child_process");
(async () => {
  const { engine, serve } = await import("./server.mjs");
  const { runApp } = await import("./app_host.mjs");
  const { buildApp } = await import("./app_agent.mjs");
  const dir = fs.mkdtempSync("/tmp/kettle-check-");
  const chrome =
    process.env.KETTLE_CHROMIUM ||
    (await (await import("@sparticuz/chromium")).default.executablePath());
  const sample = path.join(__dirname, "sample");
  const files = [
    "package.json",
    "helpers/index.js",
    "helpers/package.json",
    "board.js",
    "board.test.js",
    "build.js",
    "server.js",
    "index.html",
  ];
  const script = [
    ...files.map((file) => ({
      op: "write",
      path: file,
      content: fs.readFileSync(path.join(sample, file), "utf8"),
    })),
    { op: "shell", command: "npm install --offline --no-audit --no-fund" },
    { op: "shell", command: "npm run build", check: "build" },
    { op: "shell", command: "npm test", check: "test" },
    {
      op: "preview",
      command: "npm start",
      port: 4173,
      path: "/",
      actions: [
        { fill: "Task title", value: "Ship beta" },
        { click: "Add task" },
        { expect: "Ship beta" },
        { click: "Move Ship beta to In progress" },
        { expect: "Ship beta" },
      ],
    },
  ];
  let project = fs.mkdtempSync(dir + "/project-"),
    second = false;
  let ready = false;
  const mock = () => ({
    ready: Promise.resolve(),
    close: async () => true,
    call: async (msg) => {
      if (msg.op === "shell" || msg.op === "preview")
        assert(
          script.some((x) => x.op === msg.op && x.command === msg.command),
        );
      if (msg.op === "write")
        assert(
          script.some((x) => x.path === msg.path && x.content === msg.content),
        );
      if (msg.op === "init") assert.equal(!!msg.archive, second);
      const proc = execFile(
        "python3",
        ["-I", path.join(__dirname, "app_guest.py")],
        {
          cwd: project,
          env: {
            PATH: process.env.PATH,
            HOME: dir,
            KETTLE_CHROMIUM: chrome,
            KETTLE_PLAYWRIGHT_PATH: path.resolve(
              "node_modules/playwright-core",
            ),
          },
          maxBuffer: 1000000,
        },
        (e, out) => {
          e ? reject(e) : resolve(JSON.parse(out));
        },
      );
      let resolve, reject;
      const waiting = new Promise((y, n) => {
        resolve = y;
        reject = n;
      });
      proc.stdin.end(JSON.stringify(msg));
      const response = await waiting;
      console.log(msg.op, response.ok, response.text.slice(0, 120));
      if (msg.op === "preview" && response.ok) ready = true;
      return response;
    },
  });
  let index = 0;
  const sampleApp = (job) =>
    runApp(job, mock, (options) =>
      buildApp({
        ...options,
        request: async () =>
          Response.json({
            message: {
              content: JSON.stringify(
                script[index++] || { op: "stop", reason: "fixture ended" },
              ),
            },
          }),
      }),
    );
  const r = engine(
    dir,
    require("crypto").randomBytes(32),
    undefined,
    Date.now,
    () => true,
    () => true,
    sampleApp,
  );
  const srv = serve(
    r,
    fs.readFileSync("dist/index.html", "utf8"),
    "fixture",
    14787,
  );
  srv.listen(14787, "127.0.0.1");
  const browser = await chromium.launch({
    executablePath: chrome,
    args: ["--no-sandbox"],
  });
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
  });
  p.setDefaultTimeout(6500);
  const click = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  try {
    await p.addInitScript(() =>
      localStorage.setItem("kettle-chatgpt-plan-welcome", "seen"),
    );
    await p.goto("http://127.0.0.1:14787/");
    await click("AI chat");
    await click("Chat settings");
    await click("Bot computer");
    await p.getByLabel("Connection key").fill("fixture");
    await click("Connect");
    const ui = p.locator(".kc");
    const execution = () =>
      ui.locator("summary").filter({ hasText: "Execution" }).first().click();
    await execution();
    await click("Build app");
    await ui.getByLabel("Ollama model").fill("sample");
    await execution();
    await ui
      .getByLabel("Assignment")
      .fill(
        "Build Trailboard, a project board with a Node API. Test adding and moving a task.",
      );
    await click("Save");
    await click("Run now");
    await ui.locator(".kc-project .kc-steps").first().waitFor();
    await ui.locator(".kc-project .kc-result").waitFor({ timeout: 60000 });
    const current = r.command({ op: "get", id: "default" });
    assert(
      current.history[0].ok && ready,
      JSON.stringify(current.history[0].steps),
    );
    fs.writeFileSync(
      "/tmp/trailboard.png",
      Buffer.from(current.history[0].preview, "base64"),
    );
    const card = ui.locator(".kc-project");
    await card.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await p.waitForTimeout(400);
    await p.screenshot({ path: "/tmp/kettle-app.png" });
    const [download] = await Promise.all([
      p.waitForEvent("download"),
      click("Download workspace"),
    ]);
    const bytes = fs.readFileSync(await download.path());
    assert(
      bytes.equals(
        r.command({ op: "download", id: "default", rev: current.rev }),
      ),
    );
    await click("Continue project");
    fs.writeFileSync("/tmp/trailboard.tar.gz", bytes);
    second = true;
    ready = false;
    fs.rmSync(project, { recursive: true, force: true });
    project = fs.mkdtempSync(dir + "/project-");
    const tasks = script.slice(-4);
    tasks[3] = { ...tasks[3], actions: [{ expect: "Coastal routes" }] };
    script.splice(
      0,
      script.length,
      { op: "read", path: "index.html" },
      {
        op: "write",
        path: "index.html",
        content: fs
          .readFileSync(path.join(sample, "index.html"), "utf8")
          .replaceAll("Alpine guide", "Coastal routes"),
      },
      ...tasks,
    );
    index = 0;
    await ui
      .getByLabel("Assignment")
      .fill("Change the board title to Coastal routes");
    await click("Save");
    await click("Run now");
    await ui.locator(".kc-project .kc-steps").first().waitFor();
    await ui.locator(".kc-project .kc-result").waitFor({ timeout: 60000 });
    const next = r.command({ op: "get", id: "default" });
    assert(next.history[0].ok && ready, JSON.stringify(next.history[0].steps));
    assert.notEqual(next.history[0].preview, current.history[0].preview);
    assert.equal(next.appRemaining, 0);
    console.log("PASS");
  } catch (e) {
    await p.screenshot({ path: "/tmp/apps-fail.png" });
    throw e;
  } finally {
    await browser.close();
    srv.close();
    r.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();
