import { attachmentType } from "../attachment.mjs";
import {
  MAX_PAYLOAD,
  MAX_PLAIN,
  deriveKeys,
  digest,
  open,
  seal,
  shortHash,
  utf8,
  validDigest,
  type Keys,
} from "./crypto";
export type Files = Record<string, string>;
export type SyncState = {
  version: 1;
  vaultId: string;
  endpoint: string;
  revision: number;
  digest: string;
  checkpoint: string;
};
export type SyncOptions = {
  endpoint: string;
  secret: string;
  files: Files;
  state?: SyncState;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
  create?: boolean;
  initialize?: boolean;
};
export type SyncResult = {
  files: Files;
  state: SyncState;
  conflicts: string[];
  uploaded: number;
  downloaded: number;
  deleted: number;
};
type Snapshot = {
  version: 1;
  revision: number;
  history: string[];
  files: Files;
  deleted: Record<string, number>;
};
type Pin = { revision: number; digest: string };
type Checkpoint = { endpoint: string; digest: string; base: Files };
const LINEAGE = 4096,
  MAX_KEYS = 50000,
  MAX_RETRIES = 3;
const limit =
  "Sync limit exceeded. Maximum 12 MiB encoded plaintext, 17 MiB encrypted and 50,000 paths including deletion records.";
const rollback =
  "The sync history moved backwards or diverged. Nothing was applied. Verify the server and the last trusted sync.";
const invalid = "Invalid encrypted vault metadata.";
function record(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
function revision(x: unknown): x is number {
  return (
    typeof x === "number" &&
    Number.isSafeInteger(x) &&
    x > 0 &&
    x < Number.MAX_SAFE_INTEGER
  );
}
const lower = (s: string) => s.normalize("NFC").toLowerCase();
export function validPath(k: string) {
  if (
    !k ||
    k.length > 1024 ||
    utf8(k).length > 1024 ||
    /[\ud800-\udfff]/u.test(k) ||
    (!/\.(md|canvas|base)$/i.test(k) && !attachmentType(k))
  )
    return false;
  return k
    .split("/")
    .every(
      (p) =>
        p &&
        p.length <= 255 &&
        utf8(p).length <= 255 &&
        !p.startsWith(".") &&
        !/[ .]$/.test(p) &&
        !/[<>:"\\|?*\x00-\x1f\x7f]/.test(p) &&
        !/^(?:con|aux|prn|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p),
    );
}
function checkFiles(files: unknown, hashes = false): asserts files is Files {
  if (!record(files)) throw Error(invalid);
  const names = new Set<string>(),
    folders = new Set<string>();
  let size = 0;
  for (const [key, text] of Object.entries(files)) {
    if (!validPath(key))
      throw Error(
        "Unsupported sync path. Use visible relative Markdown, Canvas, Base or supported media paths without reserved characters.",
      );
    if (typeof text !== "string" || (hashes && !validDigest(text)))
      throw Error(invalid);
    size += text.length + key.length;
    if (size > MAX_PLAIN || names.size >= MAX_KEYS) throw Error(limit);
    if (/\0|[\ud800-\udfff]/u.test(text))
      throw Error("Encode binary attachments before syncing.");
    const path = lower(key);
    if (names.has(path))
      throw Error("Two sync paths differ only in case or Unicode spelling.");
    names.add(path);
    let prefix = "";
    for (const part of path.split("/").slice(0, -1)) {
      prefix += part;
      folders.add(prefix);
      prefix += "/";
    }
  }
  for (const path of folders)
    if (names.has(path))
      throw Error("A sync path is both a folder and a file.");
  if (!hashes) {
    const encoded = JSON.stringify(files);
    if (encoded.length > MAX_PLAIN || utf8(encoded).length > MAX_PLAIN)
      throw Error(limit);
  }
}
async function fingerprints(files: Files) {
  const result: Files = {};
  const names = Object.keys(files);
  for (let i = 0; i < names.length; i += 64)
    await Promise.all(
      names.slice(i, i + 64).map(async (k) => {
        result[k] = await digest(files[k]);
      }),
    );
  return result;
}
function manifest(value: unknown, rev: number): Snapshot {
  if (
    !record(value) ||
    value.version !== 1 ||
    value.revision !== rev ||
    !Array.isArray(value.history) ||
    value.history.length !== Math.min(rev - 1, LINEAGE) ||
    !value.history.every(validDigest) ||
    !record(value.deleted)
  )
    throw Error(invalid);
  checkFiles(value.files);
  if (
    Object.keys(value.files).length + Object.keys(value.deleted).length >
    MAX_KEYS
  )
    throw Error(limit);
  for (const [name, n] of Object.entries(value.deleted))
    if (
      !validPath(name) ||
      !revision(n) ||
      n > rev ||
      Object.hasOwn(value.files, name)
    )
      throw Error(invalid);
  return value as Snapshot;
}
async function loadCheckpoint(
  state: SyncState | undefined,
  keys: Keys,
  endpoint: string,
) {
  if (!state) return {};
  if (
    state.version !== 1 ||
    state.vaultId !== keys.vaultId ||
    state.endpoint !== endpoint ||
    !revision(state.revision) ||
    !validDigest(state.digest)
  )
    throw Error("This checkpoint belongs to a different sync vault or server.");
  const data = await open(keys, state.revision, "checkpoint", state.checkpoint);
  if (
    !record(data) ||
    data.endpoint !== endpoint ||
    data.digest !== state.digest
  )
    throw Error("Sync checkpoint authentication failed.");
  checkFiles(data.base, true);
  return data.base;
}
// The legacy per-file hash baseline, used once to migrate to per-note sync.
export async function legacyBase(secret: string, state: SyncState) {
  const keys = await deriveKeys(secret);
  return loadCheckpoint(state, keys, normalizeEndpoint(state.endpoint));
}
function verifyLineage(remote: Snapshot, hash: string, pin?: Pin) {
  if (!pin) return;
  const delta = remote.revision - pin.revision;
  if (delta > LINEAGE)
    throw Error(
      "This device is over 4,096 revisions behind. Verify a recent backup before rejoining.",
    );
  if (
    delta < 0 ||
    (delta === 0 ? hash : remote.history[delta - 1]) !== pin.digest
  )
    throw Error(rollback);
}
export function conflictName(
  key: string,
  hash: string,
  occupied: Map<string, string>,
  files: Files,
  text: string,
) {
  const slash = key.lastIndexOf("/") + 1,
    dot = key.lastIndexOf(".");
  const dir = key.slice(0, slash),
    extension = key.slice(dot);
  for (let i = 1; i <= 1000; i++) {
    const tail =
      " (conflict " +
      shortHash(hash) +
      (i === 1 ? "" : "-" + i) +
      ")" +
      extension;
    const max = Math.min(
      255 - utf8(tail).length,
      1024 - utf8(dir + tail).length,
    );
    let stem = "";
    for (const point of key.slice(slash, dot)) {
      if (utf8(stem + point).length > max) break;
      stem += point;
    }
    const candidate = dir + stem + tail;
    if (!validPath(candidate))
      throw Error("The conflict copy needs a shorter path.");
    const prior = occupied.get(lower(candidate));
    if (!prior || files[prior] === text) return prior || candidate;
  }
  throw Error("Too many conflicting copies of the same file.");
}
async function merge(
  local: Files,
  localHash: Files,
  base: Files,
  remote: Snapshot,
  previous: number,
) {
  const remoteHash = await fingerprints(remote.files);
  const files: Files = {},
    deleted = { ...remote.deleted };
  const conflicts: string[] = [];
  const copies: { path: string; text: string; hash: string }[] = [];
  const paths = new Set([
    ...Object.keys(local),
    ...Object.keys(remote.files),
    ...Object.keys(base),
  ]);
  for (const key of paths) {
    const l = localHash[key],
      r = remoteHash[key],
      b = base[key];
    if (
      attachmentType(key) &&
      ((b !== undefined && (b !== l || b !== r)) ||
        (b === undefined && l !== undefined && r !== undefined && l !== r) ||
        (l !== undefined && r === undefined && deleted[key] > previous))
    )
      throw Error(
        "An attachment was changed or deleted. Restore the original and import a new copy under a different name before syncing: " +
          key,
      );
    if (b !== undefined && r === undefined && !deleted[key])
      throw Error(
        "Missing deletion history. Sync stopped to protect local files.",
      );
    let content: string | undefined;
    if (l === r) content = local[key];
    else if (b === l) content = remote.files[key];
    else if (b === r && !(b === undefined && deleted[key] > previous))
      content = local[key];
    else {
      // Keep the remote original on edit/edit. Edit/delete leaves the original
      // deleted and retains the edited bytes in a deterministic conflict file.
      if (l !== undefined && r !== undefined) content = remote.files[key];
      copies.push({
        path: key,
        text: local[key] ?? remote.files[key],
        hash: l ?? r,
      });
    }
    if (content !== undefined) {
      files[key] = content;
      delete deleted[key];
    } else if (r !== undefined) deleted[key] = remote.revision + 1;
  }
  const occupied = new Map(
    [...Object.keys(files), ...Object.keys(deleted)].map((k) => [lower(k), k]),
  );
  for (const { path, text, hash } of copies) {
    const key = conflictName(path, hash, occupied, files, text);
    files[key] = text;
    occupied.set(lower(key), key);
    conflicts.push(key);
  }
  checkFiles(files);
  if (Object.keys(files).length + Object.keys(deleted).length > MAX_KEYS)
    throw Error(limit);
  const uploaded = [
    ...new Set([...Object.keys(remote.files), ...Object.keys(files)]),
  ].filter((k) => remote.files[k] !== files[k]).length;
  const downloaded = Object.keys(files).filter(
    (k) => local[k] !== files[k],
  ).length;
  const removed = Object.keys(local).filter(
    (k) => files[k] === undefined,
  ).length;
  return {
    files,
    tombstones: deleted,
    conflicts,
    uploaded,
    downloaded,
    deleted: removed,
  };
}
export function normalizeEndpoint(endpoint: string) {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw Error("Enter a valid HTTPS sync server address.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /[?#\\]/.test(endpoint)
  )
    throw Error(
      "Use HTTPS without credentials, query or fragment. HTTP is limited to localhost.",
    );
  return url.origin + url.pathname.replace(/\/+$/, "");
}
async function responseData(response: Response, max: number) {
  const reader = response.body?.getReader();
  if (!reader) throw Error("The sync service returned an empty response.");
  if (Number(response.headers.get("content-length")) > max) {
    await reader.cancel();
    throw Error(limit);
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw Error(limit);
    }
    text += decoder.decode(value, { stream: true });
  }
  try {
    const result: unknown = JSON.parse(text + decoder.decode());
    if (record(result)) return result;
  } catch {}
  throw Error("Invalid response from the sync service.");
}
async function request(
  options: SyncOptions,
  url: string,
  keys: Keys,
  put?: { revision: number; payload: string },
) {
  const signal = options.signal
    ? AbortSignal.any([options.signal, AbortSignal.timeout(90000)])
    : AbortSignal.timeout(90000);
  signal.throwIfAborted();
  const fetcher = options.fetcher ?? fetch;
  let res: Response;
  try {
    res = await fetcher(url, {
      method: put ? "PUT" : "GET",
      signal,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      headers: {
        "X-Slate-Token": keys.token,
        ...(put ? { "Content-Type": "application/json" } : {}),
      },
      body: put ? JSON.stringify(put) : undefined,
    });
  } catch {
    signal.throwIfAborted();
    throw Error(
      "The sync server could not be reached. Check connectivity and sign-in. Retry to reconcile any interrupted upload.",
    );
  }
  if (
    res.redirected ||
    (res.url && res.url !== url) ||
    res.headers.get("X-Slate-Sync") !== "1"
  ) {
    await res.body?.cancel();
    throw Error(
      "Unexpected sync service or sign-in redirect. Verify the endpoint and sign in before syncing.",
    );
  }
  if (!res.ok) {
    await res.body?.cancel();
    if (!put && res.status === 404) return null;
    if (put && (res.status === 409 || res.status === 412)) return null;
    if (res.status === 413) throw Error(limit);
    throw Error("Sync service rejected the request (HTTP " + res.status + ").");
  }
  return responseData(res, put ? 4096 : MAX_PAYLOAD + 4096);
}
// Callers must commit the returned state only after applying the complete
// result locally. Retries start from the same unmodified local snapshot.
export async function runSync(options: SyncOptions): Promise<SyncResult> {
  const endpoint = normalizeEndpoint(options.endpoint);
  if (!record(options.files)) throw Error(invalid);
  const files = { ...options.files };
  checkFiles(files);
  const keys = await deriveKeys(options.secret);
  const url = endpoint + "/v1/vaults/" + keys.vaultId;
  const saved = options.state;
  if (options.create && saved)
    throw Error("Cannot create over a linked sync vault.");
  const base = await loadCheckpoint(saved, keys, endpoint);
  const localHash = await fingerprints(files);
  let pin: Pin | undefined = saved;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const response = await request(options, url, keys);
    let remote: Snapshot = {
      revision: 0,
      version: 1,
      files: {},
      deleted: {},
      history: [],
    };
    let hash = "";
    if (response === null) {
      if (pin) throw Error(rollback);
      if (!options.create && !options.initialize)
        throw Error(
          "No vault was found for this recovery key. Check the server and key before joining.",
        );
    } else {
      if (options.create)
        throw Error("This sync vault already exists. Join it instead.");
      if (!revision(response.revision) || typeof response.payload !== "string")
        throw Error(invalid);
      const rev = response.revision;
      if (pin && rev < pin.revision) throw Error(rollback);
      hash = await digest(response.payload);
      remote = manifest(
        await open(keys, rev, "snapshot", response.payload),
        rev,
      );
      verifyLineage(remote, hash, pin);
      pin = { revision: rev, digest: hash };
    }
    const { tombstones, ...result } = await merge(
      files,
      localHash,
      base,
      remote,
      saved?.revision ?? 0,
    );
    const publish = remote.revision === 0 || result.uploaded > 0;
    const revisionNumber = remote.revision + Number(publish);
    if (!revision(revisionNumber)) throw Error("Sync revision limit reached.");
    let payload = "";
    if (publish) {
      const history = remote.revision
        ? [hash, ...remote.history.slice(0, LINEAGE - 1)]
        : [];
      payload = await seal(keys, revisionNumber, "snapshot", {
        version: 1,
        revision: revisionNumber,
        files: result.files,
        deleted: tombstones,
        history,
      } satisfies Snapshot);
      hash = await digest(payload);
    }
    const checkpoint = await seal(keys, revisionNumber, "checkpoint", {
      endpoint,
      digest: hash,
      base: await fingerprints(result.files),
    } satisfies Checkpoint);
    const state: SyncState = {
      version: 1,
      vaultId: keys.vaultId,
      endpoint,
      digest: hash,
      checkpoint,
      revision: revisionNumber,
    };
    if (publish) {
      const ack = await request(options, url, keys, {
        revision: remote.revision,
        payload,
      });
      if (ack === null) continue;
      if (ack.revision !== revisionNumber)
        throw Error(
          "Upload acknowledgement mismatch. Retry before applying changes.",
        );
    }
    return { ...result, state };
  }
  throw Error(
    "The vault changed during all three sync attempts. Retry after other devices finish writing.",
  );
}
