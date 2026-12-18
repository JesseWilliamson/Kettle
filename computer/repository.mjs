// Use Git tree entries instead of /contents: GitHub may dereference a symlink.
import { createHash } from "node:crypto";

const MAX_BYTES = 96 * 1024;
const SHA = /^[a-f0-9]{40}$/;
const unsafeName =
  /(?:^|[-_.])(?:secrets?|credentials?|passwords?|tokens?|env|private[-_]?keys?|id_rsa|id_ed25519|keychain|keystore|pem|p12|pfx|key|jks)(?:$|[-_.])/i;
const secret =
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|\b(?:gh[pousr]_|github_pat_|sk-(?:proj-)?|xox[baprs]-)[A-Za-z0-9_-]{16,}|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:password|api[_-]?key|client[_-]?secret|access[_-]?token|secret[_-]?key)["']?\s*[:=]\s*["'][^"'\r\n]{6,}["']|\b\w{1,20}:\/\/[^/\s:]+:[^/\s@]+@/i;
function check(ok) {
  if (!ok) throw Error("Invalid development source.");
}
function sha(value) {
  check(typeof value === "string" && SHA.test(value));
  return value;
}
export function validateSource({ repo, ref, paths, suite }) {
  check(
    typeof repo === "string" &&
      /^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/.test(
        repo,
      ),
  );
  check(
    typeof ref === "string" &&
      /^[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,127}$/.test(ref) &&
      !ref.includes("..") &&
      ref
        .split("/")
        .every(
          (part) =>
            part &&
            !part.startsWith(".") &&
            !part.endsWith(".") &&
            !part.endsWith(".lock"),
        ),
  );
  check(suite === "node" || suite === "python");
  check(typeof paths === "string" && paths.length <= 6200);
  const names = paths.replaceAll("\r\n", "\n").replace(/\n$/, "").split("\n");
  check(
    names.length <= 24 &&
      new Set(names.map((p) => p.toLowerCase())).size === names.length,
  );
  for (const path of names) {
    const parts = path.split("/");
    check(
      path.length <= 240 &&
        parts.length <= 12 &&
        parts.every(
          (part) =>
            /^[A-Za-z0-9_@-][A-Za-z0-9_.@-]*$/.test(part) &&
            !part.endsWith(".") &&
            !Object.hasOwn(Object.prototype, part) &&
            !unsafeName.test(part),
        ),
    );
  }
  return names;
}

export async function snapshot(
  { repo, ref, paths, suite, signal, token = "" },
  request = fetch,
) {
  const names = validateSource({ repo, ref, paths, suite });
  check(typeof token === "string" && /^[A-Za-z0-9_.-]{0,512}$/.test(token));
  if (token) check(![repo, ref, paths].some((value) => value.includes(token)));
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "Kettle-Notes",
  };
  if (token) headers.Authorization = "Bearer " + token;
  const timeout = AbortSignal.timeout(45000);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  async function get(route, limit = 256 * 1024) {
    stop.throwIfAborted();
    const response = await request(
      "https://api.github.com/repos/" + repo + "/git/" + route,
      {
        method: "GET",
        cache: "no-store",
        redirect: "error",
        credentials: "omit",
        headers,
        signal: stop,
      },
    );
    check(response.ok && !response.redirected && response.body);
    const chunks = [];
    for await (const chunk of response.body) {
      limit -= chunk.length;
      check(limit >= 0);
      chunks.push(chunk);
    }
    return JSON.parse(decoder.decode(Buffer.concat(chunks)));
  }
  try {
    let revision = ref;
    if (!SHA.test(ref)) {
      const head = await get("ref/heads/" + ref);
      check(head.ref === "refs/heads/" + ref && head.object.type === "commit");
      revision = sha(head.object.sha);
    }
    const commit = await get("commits/" + revision);
    check(commit.sha === revision);
    const trees = new Map();
    const files = {};
    let remaining = MAX_BYTES;
    for (const name of names) {
      let tree = sha(commit.tree.sha);
      const parts = name.split("/");
      for (const [i, part] of parts.entries()) {
        if (!trees.has(tree)) {
          check(trees.size < 40);
          const response = await get("trees/" + tree, 2 * 1024 * 1024);
          check(
            response.sha === tree &&
              !response.truncated &&
              Array.isArray(response.tree),
          );
          trees.set(
            tree,
            new Map(response.tree.map((entry) => [entry.path, entry])),
          );
        }
        const entry = trees.get(tree).get(part);
        const hash = sha(entry.sha);
        if (i < parts.length - 1) {
          check(entry.type === "tree" && entry.mode === "040000");
          tree = hash;
          continue;
        }
        check(
          entry.type === "blob" && ["100644", "100755"].includes(entry.mode),
        );
        check(
          Number.isInteger(entry.size) &&
            entry.size >= 0 &&
            entry.size <= remaining,
        );
        const blob = await get("blobs/" + hash);
        check(
          blob.sha === hash &&
            blob.encoding === "base64" &&
            blob.size === entry.size,
        );
        const content = blob.content.replace(/[\r\n]/g, "");
        const bytes = Buffer.from(content, "base64");
        check(
          bytes.length === entry.size && bytes.toString("base64") === content,
        );
        check(
          createHash("sha1")
            .update("blob " + bytes.length + "\0")
            .update(bytes)
            .digest("hex") === hash,
        );
        const text = decoder.decode(bytes);
        check(
          !/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text) &&
            !secret.test(text) &&
            !(token && text.includes(token)) &&
            !text.startsWith("version https://git-lfs.github.com/spec/"),
        );
        files[name] = text;
        remaining -= bytes.length;
      }
    }
    return { sha: revision, files };
  } catch {
    throw Error(
      stop.aborted
        ? "Repository read stopped."
        : "Unable to read selected GitHub source files.",
    );
  }
}
