import { randomUUID } from "node:crypto";
import {
  constants,
  closeSync,
  fsyncSync,
  fstatSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, isAbsolute, normalize, parse, sep } from "node:path";
import {
  active,
  encode,
  make,
  pathFor,
  readVault,
  recall,
} from "../memory.mjs";

import { noteCommands, readNotes, noteIndex } from "./notes.mjs";
import { permittedNote } from "../knowledge.mjs";
const folder = "Agent memory";
const filename =
  /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.md$/i;
const maxFile = 128 * 1024,
  maxBytes = 64 * 1024 * 1024;
const noLinks = constants.O_NOFOLLOW || 0;
function checkDir(path) {
  const s = lstatSync(path);
  if (s.isSymbolicLink() || !s.isDirectory())
    throw Error("Expected a real directory without symbolic links.");
  return s;
}
function safeVault(vault) {
  if (!isAbsolute(vault) || normalize(vault) === parse(vault).root)
    throw Error("Specify an absolute vault directory, not a filesystem root.");
  let path = parse(vault).root;
  for (const part of vault.slice(path.length).split(sep)) {
    if (!part || part === ".") continue;
    if (part === "..") throw Error("Use the canonical vault path.");
    path = join(path, part);
    checkDir(path);
  }
  return path;
}
function scan(dir) {
  let bytes = 0;
  const vault = Object.create(null);
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink())
      throw Error("Symbolic link found in Agent memory.");
    if (!filename.test(entry.name)) continue;
    const file = join(dir, entry.name);
    if (!entry.isFile()) throw Error("Expected regular memory files.");
    const fd = openSync(
      file,
      constants.O_RDONLY | noLinks | constants.O_NONBLOCK,
    );
    try {
      const s = fstatSync(fd);
      if (!s.isFile() || s.nlink !== 1)
        throw Error("Unsafe memory file or hard link.");
      bytes += s.size;
      if (s.size > maxFile || bytes > maxBytes)
        throw Error("Memory file or total vault memory exceeds bridge limits.");
      vault[folder + "/" + entry.name] = readFileSync(fd, "utf8");
    } finally {
      closeSync(fd);
    }
  }
  return { records: readVault(vault), bytes };
}
function append(dir, file, body) {
  if (!filename.test(file)) throw Error("Invalid record identifier.");
  const temp = join(dir, ".pending-" + randomUUID());
  const fd = openSync(temp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, body);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    // link is an atomic publication that cannot overwrite an existing UUID.
    linkSync(temp, join(dir, file));
  } finally {
    unlinkSync(temp);
  }
}
function useDir(vault, write, fn) {
  const path = join(safeVault(vault), folder);
  if (write)
    try {
      mkdirSync(path, { mode: 0o700 });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
  let before;
  try {
    before = checkDir(path);
  } catch (e) {
    if (!write && e.code === "ENOENT") return fn(null);
    throw e;
  }
  // Pin the directory on Linux, even if another process renames it while we work.
  const fd =
    process.platform === "linux"
      ? openSync(path, constants.O_DIRECTORY | constants.O_RDONLY | noLinks)
      : null;
  try {
    const dir = fd === null ? path : "/proc/self/fd/" + fd;
    if (fd !== null) {
      const after = fstatSync(fd);
      if (before.dev !== after.dev || before.ino !== after.ino)
        throw Error("Memory directory changed.");
    }
    if (!write) return fn(dir);
    const lock = join(dir, ".kettle-memory.lock");
    let token;
    try {
      token = openSync(lock, "wx", 0o600);
    } catch (e) {
      if (e.code === "EEXIST")
        throw Error("Another bridge write is in progress. Retry later.");
      throw e;
    }
    try {
      return fn(dir);
    } finally {
      closeSync(token);
      unlinkSync(lock);
      if (fd !== null) fsyncSync(fd);
    }
  } finally {
    if (fd !== null) closeSync(fd);
  }
}
export function openStore({
  vault,
  agent,
  shared,
  notes,
  "exclude-tag": tags = [],
  "exclude-folder": folders = [],
}) {
  const opts = { tags, folders };
  if (
    [...tags, ...folders].some(
      (s) =>
        !s.trim() || /^(?:[\\/]|[A-Za-z]:)|(^|[\\/])\.\.?([\\/]|$)/.test(s),
    )
  )
    throw Error("Use vault-relative exclusions.");
  safeVault(vault);
  return (name, args) => {
    if (noteCommands.has(name)) {
      if (!notes) throw Error("Reading notes requires --notes.");
      return readNotes(safeVault(vault), opts, name, args);
    }
    let paths;
    const allowed = (m) => {
      if (!permittedNote(pathFor(m), encode(m), opts)) return false;
      if (!m.links.length) return true;
      if (!m.links.every((p) => permittedNote(p, "", opts))) return false;
      if (!tags.length) return true;
      if (!notes) return false;
      paths ??= noteIndex(safeVault(vault), opts, true);
      return m.links.every((p) => paths.has(p));
    };
    const read = name === "recall" || name === "export";
    return useDir(vault, !read, (dir) => {
      const { records, bytes } = dir ? scan(dir) : { records: [], bytes: 0 };
      const own = (m) => m.author === agent;
      const live = active(records, args.asOf).filter(
        (m) => (shared || own(m)) && allowed(m),
      );
      if (read) {
        const visible = shared ? live : live.filter(own);
        if (name === "export") return visible;
        const { query, ...options } = args;
        return recall(visible, query, options);
      }
      const inputs =
        name === "ingest"
          ? args.items
          : name === "forget"
            ? [{ kind: "forget", text: "", replaces: args.id }]
            : [args];
      // Construct all entries before publishing any. The configured author is immutable.
      const existing = live.filter(own),
        files = [];
      let total = bytes;
      const results = inputs.map((input) => {
        if (input.replaces && !existing.some((m) => m.id === input.replaces))
          throw Error(
            "The target is not an active memory owned by this agent.",
          );
        const item = make(input, agent, existing);
        if (!allowed(item))
          throw Error("This memory is excluded by the agent configuration.");
        const duplicate = existing.some((m) => m.id === item.id);
        if (!duplicate) {
          const path = pathFor(item),
            body = encode(item);
          const size = Buffer.byteLength(body);
          total += size;
          if (body.length > 24000 || size > maxFile || total > maxBytes)
            throw Error("Memory size limit exceeded.");
          if (path !== folder + "/" + item.id + ".md")
            throw Error("Invalid memory path.");
          files.push([item.id + ".md", body]);
          if (input.replaces)
            existing.splice(
              existing.findIndex((m) => m.id === input.replaces),
              1,
            );
          if (item.kind !== "forget") existing.push(item);
        }
        return { id: item.id, duplicate, path: pathFor(item) };
      });
      for (const [file, body] of files) append(dir, file, body);
      return name === "ingest" ? results : results[0];
    });
  };
}
