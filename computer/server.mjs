import { appsEnabled, runApp, validateApp } from "./app_host.mjs";
import { validateSource } from "./repository.mjs";
import { available } from "./sandbox.mjs";
import { DatabaseSync } from "node:sqlite";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { pathToFileURL } from "node:url";
import { work } from "./worker.mjs";

const hour = 3600000;
const empty = () => ({
  name: "",
  task: "",
  note: "",
  repo: "",
  model: "",
  vm: false,
  interval: 0,
  next: 0,
  history: [],
  rev: 0,
  token: "",
  day: "",
  count: 0,
});
export function engine(
  dir,
  key,
  execute = work,
  clock = Date.now,
  enabled = available,
  appReady = appsEnabled,
  appJob = runApp,
) {
  if (key.length !== 32) throw Error("A 32-byte vault key is required");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "bots.sqlite"));
  db.exec(
    "CREATE TABLE IF NOT EXISTS bots (id TEXT PRIMARY KEY, value BLOB NOT NULL)",
  );
  db.exec(
    "CREATE TABLE IF NOT EXISTS starts(day TEXT PRIMARY KEY,count INTEGER NOT NULL)",
  );
  const remaining = () =>
    24 -
    (db
      .prepare("SELECT count FROM starts WHERE day=?")
      .get(new Date(clock()).toISOString().slice(0, 10))?.count || 0);
  db.exec(
    "CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY,data BLOB NOT NULL); CREATE TABLE IF NOT EXISTS app_starts(day TEXT PRIMARY KEY,count INTEGER NOT NULL)",
  );
  const appRemaining = () =>
    2 -
    (db
      .prepare("SELECT count FROM app_starts WHERE day=?")
      .get(new Date(clock()).toISOString().slice(0, 10))?.count || 0);
  const has = (id) =>
    !!db.prepare("SELECT 1 FROM workspaces WHERE id=?").get(id);
  function loadProject(id) {
    const { data } = db
      .prepare("SELECT data FROM workspaces WHERE id=?")
      .get(id);
    const decipher = createDecipheriv("aes-256-gcm", key, data.slice(0, 12));
    decipher.setAAD(Buffer.from("app/" + id));
    decipher.setAuthTag(data.slice(12, 28));
    return Buffer.concat([decipher.update(data.slice(28)), decipher.final()]);
  }
  function saveProject(id, archive) {
    const iv = randomBytes(12),
      cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from("app/" + id));
    const blob = Buffer.concat([cipher.update(archive), cipher.final()]);
    db.prepare("INSERT OR REPLACE INTO workspaces VALUES(?,?)").run(
      id,
      Buffer.concat([iv, cipher.getAuthTag(), blob]),
    );
  }
  const traces = new Map();
  const ids = () =>
    db
      .prepare("SELECT id FROM bots")
      .all()
      .map((r) => r.id);
  const active = new Map();
  function read(id) {
    if (typeof id !== "string" || !/^(default|[0-9a-f-]{36})$/.test(id))
      throw Error();
    const v = db.prepare("SELECT value FROM bots WHERE id=?").get(id)?.value;
    if (!v) return empty();
    const d = createDecipheriv("aes-256-gcm", key, v.slice(0, 12));
    d.setAAD(Buffer.from(id));
    d.setAuthTag(v.slice(12, 28));
    return JSON.parse(
      Buffer.concat([d.update(v.slice(28)), d.final()]).toString(),
    );
  }
  function write(id, b) {
    const iv = randomBytes(12),
      c = createCipheriv("aes-256-gcm", key, iv);
    c.setAAD(Buffer.from(id));
    const v = Buffer.concat([c.update(JSON.stringify(b)), c.final()]);
    db.prepare("INSERT OR REPLACE INTO bots VALUES(?,?)").run(
      id,
      Buffer.concat([iv, c.getAuthTag(), v]),
    );
  }
  function reserve() {
    if (!enabled()) return false;
    return (
      db
        .prepare(
          "INSERT INTO starts(day,count) VALUES(?,1) ON CONFLICT(day) DO UPDATE SET count=count+1 WHERE count<24",
        )
        .run(new Date(clock()).toISOString().slice(0, 10)).changes === 1
    );
  }
  function state(id) {
    const { token, ...s } = read(id);
    return {
      ...s,
      app: !!s.app,
      online: !!s.online,
      resume: !!s.resume,
      appAvailable: enabled() && appReady(),
      appRemaining: appRemaining(),
      hasWorkspace: has(id),
      steps: traces.get(id) || [],
      dev: !!s.dev,
      ref: s.ref || "main",
      paths: s.paths || "",
      suite: s.suite || "node",
      vm: !!s.vm,
      vmAvailable: enabled(),
      remaining: remaining(),
      connected: !!token,
      running: active.has(id),
    };
  }
  function stop(id) {
    const b = read(id);
    active.get(id)?.abort();
    active.delete(id);
    traces.delete(id);
    b.next = 0;
    b.interval = 0;
    b.rev++;
    write(id, b);
  }
  async function run(id) {
    const b = read(id),
      time = clock();
    if ((b.dev && !b.repo) || active.has(id) || active.size >= 2 || !b.task)
      return false;
    const day = new Date(time).toISOString().slice(0, 10);
    if (b.day !== day) {
      b.day = day;
      b.count = 0;
    }
    if (b.count >= 24) return false;
    if (b.app && (!appReady() || appRemaining() <= 0)) return false;
    if (b.vm && (!b.model || !reserve())) return false;
    if (b.app)
      db.prepare(
        "INSERT INTO app_starts VALUES(?,1) ON CONFLICT(day) DO UPDATE SET count=count+1",
      ).run(day);
    b.count++;
    if (b.interval) b.next = time + b.interval * hour;
    write(id, b);
    const control = new AbortController();
    active.set(id, control);
    const steps = [];
    if (b.app) traces.set(id, steps);
    let source;
    try {
      let result;
      try {
        if (b.app) {
          const output = await appJob({
            vm: true,
            app: true,
            dev: false,
            interval: 0,
            task: b.task,
            model: b.model,
            repo: b.repo,
            ref: b.ref,
            token: b.token,
            online: b.online,
            resume: b.resume,
            archive: b.resume ? loadProject(id).toString("base64") : "",
            signal: AbortSignal.any([
              control.signal,
              AbortSignal.timeout(900000),
            ]),
            step: (label) => {
              if (steps.length < 120) steps.push(String(label).slice(0, 180));
            },
          });
          const { archive, ...report } = output;
          if (
            !archive?.length ||
            (b.token && JSON.stringify([report, steps]).includes(b.token))
          )
            throw Error();
          source = archive;
          result = {
            ...report,
            time,
            app: true,
            vm: true,
            repo: b.repo,
            steps,
          };
        } else {
          const output = await execute({
            dev: !!b.dev,
            ref: b.ref,
            paths: b.paths,
            suite: b.suite,
            reserve: () => !control.signal.aborted && reserve(),
            vm: !!b.vm,
            task: b.task,
            note: b.dev ? "" : b.note,
            model: b.model,
            repo: b.repo,
            token: b.token,
            signal: AbortSignal.any([
              control.signal,
              AbortSignal.timeout(b.dev ? 200000 : 60000),
            ]),
          });
          if (b.dev) {
            if (
              !output?.dev ||
              typeof output.patch !== "string" ||
              !output.patch ||
              !output.sha ||
              (b.token && JSON.stringify(output).includes(b.token))
            )
              throw Error();
            result = { time, vm: true, ...output };
          } else {
            if (
              typeof output !== "string" ||
              !output.trim() ||
              (b.token && output.includes(b.token))
            )
              throw Error();
            result = {
              time,
              vm: !!b.vm,
              ok: true,
              text: output.slice(0, 16000),
            };
          }
        }
      } catch {
        result = b.app
          ? {
              time,
              ok: false,
              app: true,
              vm: true,
              steps,
              text: "No new workspace saved. Check repository access, archive size and the Modal runner.",
            }
          : {
              time,
              ok: false,
              vm: !!b.vm,
              dev: !!b.dev,
              text: b.dev
                ? "Development run failed. Check the branch, selected files, Contents access, model output and VM."
                : b.vm
                  ? "MicroVM run failed. Check Modal, the local model and the repository."
                  : "Run failed. Check the repository, credential or local model.",
            };
      }
      if (control.signal.aborted) return false;
      b.history = [result, ...b.history].slice(0, 12);
      db.exec("BEGIN");
      try {
        if (source) saveProject(id, source);
        write(id, b);
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return true;
    } finally {
      if (active.get(id) === control) {
        active.delete(id);
        traces.delete(id);
      }
    }
  }
  function command({ id, op, rev, config }) {
    if (op === "pauseAll") {
      for (const item of ids()) stop(item);
      return state(id);
    }
    const b = read(id);
    if (op === "download") {
      if (rev !== b.rev || !has(id)) throw Error();
      return loadProject(id);
    }
    if (op === "pause") stop(id);
    else if (op === "revoke") {
      stop(id);
      const n = read(id);
      n.token = "";
      if (n.app && n.repo) n.task = "";
      n.repo = "";
      write(id, n);
    } else if (op === "save") {
      if (rev !== b.rev || active.has(id) || (!b.rev && ids().length >= 32))
        throw Error();
      const { name, task, note, repo, model, interval, token } = config;
      const app = config.app ?? false;
      if (typeof app !== "boolean") throw Error();
      if (app) {
        if (!appReady() || (config.resume && !has(id))) throw Error();
        validateApp(config);
      }
      const vm = config.vm ?? false;
      const dev = config.dev ?? false;
      if (typeof dev !== "boolean" || (dev && !vm)) throw Error();
      if (dev) validateSource(config);
      if (typeof vm !== "boolean" || (vm && (!enabled() || !model)))
        throw Error();
      for (const [v, max] of [
        [name, 150],
        [task, 2000],
        [note, 16000],
        [repo, 160],
        [model, 128],
        [token, 512],
      ])
        if (typeof v !== "string" || v.length > max) throw Error();
      if (!task.trim() || ![0, 1, 6, 24].includes(interval)) throw Error();
      if (repo && !/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(repo))
        throw Error();
      if (model && !/^[A-Za-z0-9_.:/-]+$/.test(model)) throw Error();
      if (token && (!repo || !/^[-A-Za-z0-9_]{12,512}$/.test(token)))
        throw Error();
      write(id, {
        ...b,
        vm,
        dev,
        app,
        online: app && config.online,
        resume: app && config.resume,
        ref: dev || app ? config.ref : "main",
        paths: dev ? config.paths : "",
        suite: dev ? config.suite : "node",
        name,
        task,
        note,
        repo,
        model,
        interval,
        token: token || (repo === b.repo ? b.token : ""),
        next: interval ? clock() + interval * hour : 0,
        rev: b.rev + 1,
      });
    } else if (op === "run") {
      if (
        rev !== b.rev ||
        (b.app && (!appReady() || appRemaining() <= 0)) ||
        (b.dev && !b.repo) ||
        (b.vm && (!enabled() || remaining() <= 0)) ||
        !b.task ||
        active.has(id) ||
        active.size >= 2 ||
        (b.day === new Date(clock()).toISOString().slice(0, 10) &&
          b.count >= 24)
      )
        throw Error();
      void run(id).catch(() => console.error("Computer run interrupted"));
    } else if (op !== "get") throw Error();
    return state(id);
  }
  if (ids().length) read(ids()[0]);
  return {
    command,
    tick: async () => {
      for (const id of ids()) {
        const b = read(id);
        if (b.next && b.next <= clock()) await run(id);
      }
    },
    close: () => {
      for (const c of active.values()) c.abort();
      db.close();
    },
  };
}
export function serve(runtime, html, pin, port) {
  const host = "127.0.0.1:" + port;
  return createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.headers.host !== host) return res.writeHead(403).end();
    if (req.method === "GET" && req.url === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(
        html
          .replace("connect-src blob:", "connect-src 'self' blob:")
          .replace("<head>", '<head><meta name="kettle-computer" content="1">'),
      );
    }
    if (
      req.url !== "/computer" ||
      req.method !== "POST" ||
      req.headers.origin !== "http://" + host ||
      req.headers.authorization !== "Bearer " + pin ||
      req.headers["content-type"] !== "application/json"
    )
      return res.writeHead(403).end();
    try {
      let body = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 120000) throw Error();
      }
      const reply = runtime.command(JSON.parse(body));
      if (Buffer.isBuffer(reply)) {
        res.setHeader("Content-Type", "application/gzip");
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="fillament-workspace.tar.gz"',
        );
        return res.end(reply);
      }
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(reply));
    } catch {
      res.writeHead(400).end();
    }
  });
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  process.umask(0o077);
  const key = process.env.KETTLE_VAULT_KEY || "";
  if (!/^[0-9a-f]{64}$/i.test(key))
    throw Error("Set KETTLE_VAULT_KEY to 32 random bytes encoded as hex");
  delete process.env.KETTLE_VAULT_KEY;
  const pin = randomBytes(24).toString("base64url");
  const runtime = engine(
    process.env.KETTLE_HOME || join(homedir(), ".kettle-computers"),
    Buffer.from(key, "hex"),
  );
  const app = serve(
    runtime,
    readFileSync(new URL("../dist/index.html", import.meta.url), "utf8"),
    pin,
    4782,
  );
  app.listen(4782, "127.0.0.1", () => {
    console.log(
      "Open http://127.0.0.1:4782/ and enter this private key in Chat settings → Bot computer:",
      pin,
    );
    let busy = false;
    setInterval(async () => {
      if (busy) return;
      busy = true;
      try {
        await runtime.tick();
      } catch {
        console.error("Schedule check failed");
      } finally {
        busy = false;
      }
    }, 15000);
  });
}
