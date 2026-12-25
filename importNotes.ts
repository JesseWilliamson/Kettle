import { unzipSync } from "fflate";
import {
  attachmentLimit,
  attachmentType,
  validateAttachment,
} from "./attachment.mjs";
import { validPath } from "./sync/engine";

export const acceptedFiles =
  ".md,.markdown,.txt,.base,.canvas,.zip,.jpg,.jpeg,.gif,.png,.webp,.avif,.mp3,.m4a,.ogg,.wav,.flac,.webm,.mp4,.mov,.ogv,.pdf";
export type ImportPlan = {
  notes: Record<string, string>;
  media: Map<string, Blob>;
  skipped: string[];
  renamed: number;
  bytes: number;
};
const lower = (path: string) => path.normalize("NFC").toLowerCase();
const maxBytes = 150 * 1024 * 1024;
const maxCount = 10000;
const decoder = new TextDecoder("utf-8", { fatal: true });

export async function prepareImport(
  input: File[],
  files: string[],
  directories: string[],
): Promise<ImportPlan> {
  const plan: ImportPlan = {
    notes: {},
    media: new Map(),
    skipped: [],
    renamed: 0,
    bytes: 0,
  };
  const used = new Set(files.map(lower));
  const folders = new Set(directories.map(lower));
  let count = 0;
  function parents(path: string) {
    const parts = lower(path).split("/");
    parts.pop();
    let dir = "";
    for (const part of parts) {
      dir = dir ? dir + "/" + part : part;
      if (used.has(dir)) throw Error("A file blocks this folder: " + dir);
      folders.add(dir);
    }
  }
  files.forEach(parents);
  function reserve(raw: string, size: number) {
    if (++count > maxCount)
      throw Error("Choose at most 10,000 entries per import.");
    if (
      raw.startsWith("/") ||
      /[\\:\x00-\x1f]/.test(raw) ||
      raw.split("/").includes("..")
    )
      throw Error("Unsafe archive path: " + raw);
    if (
      raw.endsWith("/") ||
      raw.split("/").some((p) => p.startsWith(".") || p === "__MACOSX")
    )
      return;
    const path = raw.normalize("NFC").replace(/\.(txt|markdown)$/i, ".md");
    // Empty attachments (for example an interrupted recording) can't be stored.
    if (
      (!/\.(md|canvas|base)$/i.test(path) && !attachmentType(path)) ||
      (size === 0 && !/\.(md|canvas|base)$/i.test(path))
    ) {
      plan.skipped.push(raw);
      return;
    }
    if (!validPath(path))
      throw Error("Rename this file before importing: " + raw);
    if (
      !Number.isSafeInteger(size) ||
      size < 0 ||
      size > attachmentLimit ||
      (plan.bytes += size) > maxBytes
    )
      throw Error("Choose files up to 50 MB each and 150 MiB in total.");
    parents(path);
    let unique = path;
    for (
      let n = 2;
      used.has(lower(unique)) || folders.has(lower(unique));
      n++
    ) {
      unique = path.replace(/(\.[^.]+)$/, " (" + n + ")$1");
      if (!validPath(unique)) throw Error("Shorten the duplicate name: " + raw);
    }
    if (unique !== path) plan.renamed++;
    used.add(lower(unique));
    return unique;
  }
  function add(path: string, bytes: Uint8Array) {
    if (attachmentType(path)) {
      const type = validateAttachment(path, bytes);
      plan.media.set(path, new Blob([new Uint8Array(bytes)], { type }));
      return;
    }
    try {
      const text = decoder.decode(bytes).replace(/\r\n?/g, "\n");
      if (text.includes("\0")) throw Error();
      if (/\.canvas$/i.test(path)) {
        const canvas = JSON.parse(text);
        if (!canvas || typeof canvas !== "object" || Array.isArray(canvas))
          throw Error();
      }
      plan.notes[path] = text;
    } catch {
      throw Error(
        "Cannot read " + path + ". Check the file format and UTF-8 encoding.",
      );
    }
  }
  if (input.reduce((sum, file) => sum + file.size, 0) > maxBytes)
    throw Error("Choose up to 150 MiB per import.");
  for (const file of input) {
    if (/\.zip$/i.test(file.name) && !file.webkitRelativePath) {
      const paths = new Map<string, { path: string; size: number }>();
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
        filter(entry) {
          if (paths.has(entry.name))
            throw Error("Duplicate ZIP entry: " + entry.name);
          if (!entry.compression && entry.size !== entry.originalSize)
            throw Error("Invalid ZIP entry size.");
          const path = reserve(entry.name, entry.originalSize);
          if (!path) return false;
          paths.set(entry.name, { path, size: entry.originalSize });
          return true;
        },
      });
      for (const [key, bytes] of Object.entries(entries)) {
        const entry = paths.get(key)!;
        if (bytes.length !== entry.size)
          throw Error("Incomplete ZIP entry: " + key);
        add(entry.path, bytes);
      }
    } else {
      const path = reserve(file.webkitRelativePath || file.name, file.size);
      if (path) add(path, new Uint8Array(await file.arrayBuffer()));
    }
  }
  if (!Object.keys(plan.notes).length && !plan.media.size)
    throw Error(
      "No supported files found. Choose Markdown, text, canvas, base, PDF, image, audio or video files.",
    );
  return plan;
}

// Reserve space for the rolling lineage and metadata before committing an
// import. The encrypted snapshot encoder enforces the exact limit on sync.
export async function checkCapacity(
  notes: Record<string, string>,
  existing: string[],
  added: Map<string, Blob>,
) {
  const { MAX_PLAIN, utf8 } = await import("./sync/crypto");
  const { collectMedia } = await import("./sync/media");
  const bytes =
    utf8(JSON.stringify(notes)).length +
    [...added].reduce(
      (sum, [name, file]) =>
        sum +
        utf8(JSON.stringify(name)).length +
        11 +
        4 * Math.ceil(file.size / 3),
      0,
    );
  const limit = MAX_PLAIN - 200 * 1024;
  if (
    bytes > limit ||
    bytes + utf8(JSON.stringify(await collectMedia(existing))).length > limit
  )
    throw Error(
      "This would exceed the 12 MiB sync limit. Import fewer files at a time.",
    );
}
