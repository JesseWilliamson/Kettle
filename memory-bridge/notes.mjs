import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  opendirSync,
  openSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { knowledge, permittedNote } from "../knowledge.mjs";
export const noteCommands = new Set(["search", "read", "traverse"]);
const sensitive =
  /(?:^|[\s._-])(?:secrets?|private|passwords?|tokens?|credentials?|keychain|api[-_ ]?keys?|backups?|trash|node_modules)(?:$|[\s._-])/i;
const credential =
  /-----BEGIN [^\n]*PRIVATE KEY-----|^(?:password|api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*\S|^(?:private|confidential)\s*:\s*true\b/im;
const safeName = (s) =>
  !s.startsWith(".") &&
  !sensitive.test(s) &&
  !/[\\:\x00-\x1f]/.test(s) &&
  s.toLowerCase() !== "agent memory";
const noLinks = constants.O_NOFOLLOW || 0;
export function noteIndex(root, opts, onlyPaths = false) {
  const vault = Object.create(null);
  let count = 0,
    files = 0,
    total = 0;
  function walk(dir, prefix = "", depth = 0) {
    if (depth > 32)
      throw Error("Note tree too deep. Exclude folders to narrow the index.");
    const info = lstatSync(dir);
    if (!info.isDirectory() || info.isSymbolicLink())
      throw Error("Unsafe directory.");
    const pin =
      process.platform === "linux"
        ? openSync(dir, constants.O_DIRECTORY | constants.O_RDONLY | noLinks)
        : null;
    try {
      if (pin !== null) {
        const check = fstatSync(pin);
        if (check.ino !== info.ino || check.dev !== info.dev)
          throw Error("Vault directory changed.");
        dir = "/proc/self/fd/" + pin;
      }
      const entries = opendirSync(dir);
      try {
        for (let ent; (ent = entries.readSync());) {
          if (++count > 25000)
            throw Error(
              "Too many entries. Exclude folders to narrow the index.",
            );
          if (ent.isSymbolicLink() || !safeName(ent.name)) continue;
          const key = prefix + ent.name;
          if (
            !permittedNote(
              key + (ent.isDirectory() ? "/placeholder.md" : ""),
              "",
              opts,
            )
          )
            continue;
          const file = join(dir, ent.name);
          if (ent.isDirectory()) {
            walk(file, key + "/", depth + 1);
            continue;
          }
          if (!ent.isFile() || !key.toLowerCase().endsWith(".md")) continue;
          if (++files > 5000)
            throw Error(
              "More than 5000 notes. Exclude folders to narrow the index.",
            );
          const fd = openSync(
            file,
            constants.O_RDONLY | noLinks | constants.O_NONBLOCK,
          );
          try {
            const stat = fstatSync(fd);
            if (!stat.isFile() || stat.nlink !== 1 || stat.size > 512 * 1024)
              continue;
            total += stat.size;
            if (total > 32 * 1024 * 1024)
              throw Error(
                "Vault notes exceed 32 MiB. Exclude folders to narrow the index.",
              );
            const text = readFileSync(fd, "utf8");
            if (
              !text.includes("\0") &&
              !credential.test(text) &&
              !text.startsWith("---\nkettle_memory: 1")
            )
              vault[key] = text;
          } finally {
            closeSync(fd);
          }
        }
      } finally {
        entries.closeSync();
      }
    } finally {
      if (pin !== null) closeSync(pin);
    }
  }
  walk(root);
  if (onlyPaths)
    return new Set(
      Object.keys(vault).filter((p) => permittedNote(p, vault[p], opts)),
    );
  return knowledge(vault, opts);
}
export function readNotes(
  root,
  opts,
  name,
  { path, query, limit, depth, direction, offset, length },
) {
  const idx = noteIndex(root, opts);
  if (name === "search") return idx.search(query, limit, offset);
  if (name === "read") return idx.read(path, offset, length);
  if (name === "traverse") return idx.traverse(path, depth, limit, direction);
  throw Error("Unknown note command.");
}
