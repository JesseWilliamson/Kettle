import { randomBytes, createHash } from "node:crypto";
import { join } from "node:path";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { engine } from "./server.mjs";
import { work } from "./worker.mjs";
import { buildApp } from "./app_agent.mjs";
import { runApp } from "./app_host.mjs";

// Adapt the runner's internal message format without contacting a model server.
export function transport(generate) {
  return async (url, opts) => {
    if (
      /^https:\/\/api\.github\.com\/repos\//.test(url) &&
      (!opts.method || opts.method === "GET")
    )
      return fetch(url, { ...opts, redirect: "error" });
    if (url !== "http://127.0.0.1:11434/api/chat" || opts.method !== "POST")
      throw Error("Unknown destination");
    const { model, messages, format } = JSON.parse(opts.body);
    if (
      messages.length !== 2 ||
      messages[0].role !== "system" ||
      messages[1].role !== "user"
    )
      throw Error("Invalid messages");
    const content = await generate({
      model,
      input: messages[1].content,
      system:
        messages[0].content +
        (format === "json" ? " Return only JSON without Markdown fences." : ""),
      signal: opts.signal,
    });
    return Response.json({ message: { content } });
  };
}
export function openComputer(settings, profile, generate) {
  const dir = join(
    settings.storageDir,
    "computers",
    createHash("sha256").update(profile).digest("hex"),
  );
  mkdirSync(dir, { mode: 0o700, recursive: true });
  const file = join(dir, "vault.key");
  const enc = settings.credentialEncryption;
  let key;
  try {
    key = Buffer.from(enc.decrypt(readFileSync(file)), "hex");
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    key = randomBytes(32);
    writeFileSync(file, enc.encrypt(key.toString("hex")), {
      flag: "wx",
      mode: 0o600,
    });
  }
  const request = transport(generate);
  const runtime = engine(
    dir,
    key,
    (job) => work(job, request),
    Date.now,
    undefined,
    undefined,
    (job) => runApp(job, undefined, (opts) => buildApp({ ...opts, request })),
  );
  return runtime;
}
