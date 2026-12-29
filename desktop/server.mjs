// Runs the built app (build.mjs) in a process of its own, without a window, or the
// live version of a checkout (live.mjs). The main process says where and with what,
// in a message: other programs could read arguments and environment variables.
import { existsSync } from "node:fs";
import { join } from "node:path";

const main = process.parentPort ?? { on: (event, run) => process.on(event, (data) => run({ data })), postMessage: (message) => process.send(message) };
const waiting = new Map();
let asked = 0;

main.on("message", ({ data: message }) => {
  if (message.type === "start") void start(message).catch((e) => fail(e));
  else if (message.type === "kept") {
    waiting.get(message.id)?.(message.error);
    waiting.delete(message.id);
  } else if (message.type === "stop") void stop();
});
const fail = (e) => {
  main.postMessage({ type: "failed", message: String(e?.message ?? e) });
  setTimeout(() => process.exit(1), 100);
};

/** Ends Next's dev server, which the live version has. */
let endLive;
async function start({ app, live, folder, port, pagesPort, secret, keys, keychain, version, person, site, storage }) {
  // What the person's shell has set isn't meant for this program. A key there is never used, let alone billed, unseen.
  for (const name of Object.keys(process.env)) if (/^(ANTHROPIC_|OPENAI_|OPENROUTER_|ELEVENLABS_|AWS_|NEON_|SITE_|LOCAL_|LEARNBETTER_|SOUNDS_|SPEECH_|AI_|CHAT_ONLY$|NODE_OPTIONS$)/.test(name)) delete process.env[name];
  Object.assign(process.env, {
    NODE_ENV: live ? "development" : "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    INTERACTIVE_PORT: String(pagesPort),
    LEARNBETTER_DEV_DATA: folder,
    LEARNBETTER_WINDOW: secret,
    LEARNBETTER_PERSON: person,
    // Nor are the AWS accounts that the person's own programs use.
    AWS_CONFIG_FILE: join(folder, "none"),
    AWS_SHARED_CREDENTIALS_FILE: join(folder, "none"),
    AWS_EC2_METADATA_DISABLED: "true",
    // Nor the .env files of the checkout, which Next takes for read then.
    ...(live ? { LEARNBETTER_LOCAL: "desktop", __NEXT_PROCESSED_ENV: "true" } : {}),
  });
  globalThis.learnbetterHost = {
    folder,
    version,
    keychain,
    keys,
    keep: (keys, weak) =>
      new Promise((done, failed) => {
        const id = ++asked;
        waiting.set(id, (error) => (error ? failed(Error(error)) : done()));
        main.postMessage({ type: "keep", id, keys, weak });
      }),
    site,
    storage,
    open: (url) => main.postMessage({ type: "open", url }),
    front: () => main.postMessage({ type: "front" }),
  };
  if (live) {
    const { serveLive } = await import("./live-server.mjs");
    endLive = await serveLive({ root: live, port, secret });
  } else {
    const server = join(app, "server.js");
    if (!existsSync(server)) throw Error("The app isn’t built. Run npm run build in desktop/.");
    process.chdir(app);
    await import("file://" + server);
  }
  // It answers nobody but the window, also when it is asked whether it is there.
  for (const until = Date.now() + (live ? 300_000 : 60_000); ; await new Promise((r) => setTimeout(r, 50))) {
    const there = await fetch(`http://127.0.0.1:${port}/health`, { headers: { "x-learnbetter-window": secret } }).then((r) => r.ok, () => false);
    if (there && globalThis.learnbetterDesk) break;
    if (Date.now() > until) throw Error("The app’s server didn’t start.");
  }
  main.postMessage({ type: "ready" });
}

let stopping;
const stop = () =>
  (stopping ??= (async () => {
    await Promise.race([Promise.all([globalThis.learnbetterClose?.(), endLive?.()]), new Promise((r) => setTimeout(r, 4000))]).catch(() => {});
    process.exit(0);
  })());
// Without its main process nobody could reach it.
if (!process.parentPort) process.on("disconnect", () => void stop());
process.on("SIGTERM", () => void stop());
