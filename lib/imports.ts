// Reading files to import, and the upload queue(). Imports go one file at a
// time to /v2/graph/import; the queue lives outside React so it keeps going
// while you look at other views.
import { unzipSync } from "fflate";
import { create } from "zustand";
import { api, failure, importLimit, type Job, type Source } from "./api";
import { getApp, setGraph } from "./store";

export const acceptedFiles = ".md,.markdown,.mdown,.mkd,.txt,.text,.zip";
const textFile = /\.(md|markdown|mdown|mkd|txt|text)$/i;
const maxInput = 150 * 1024 * 1024;
const maxFiles = 2000;

export type Picked = { file: File; path: string; fromFolder?: boolean };
export type Skipped = { path: string; reason: string };
export type Readable = { path: string; text: string; bytes: number };

const decoder = new TextDecoder("utf-8", { fatal: true });
const unsafe = (p: string) => p.startsWith("/") || /[\\\x00-\x1f]/.test(p) || p.split("/").includes("..");
const hidden = (p: string) => p.split("/").some((part) => part.startsWith(".") || part === "__MACOSX");

/** Drops the folder you picked from each path, keeping paths relative to it. */
const relative = (p: string) => p.split("/").slice(1).join("/") || p;
/** A ZIP that wraps everything in one folder (as most do) loses that folder. */
function unwrap(paths: string[]) {
  const roots = new Set(paths.map((p) => (p.includes("/") ? p.split("/")[0] : "")));
  return roots.size === 1 && !roots.has("") ? (p: string) => relative(p) : (p: string) => p;
}

export async function readFiles(picked: Picked[]): Promise<{ files: Readable[]; skipped: Skipped[] }> {
  const files: Readable[] = [];
  const skipped: Skipped[] = [];
  const used = new Set<string>();
  if (picked.reduce((n, p) => n + p.file.size, 0) > maxInput)
    throw Error("That’s more than 150 MB. Import fewer files at a time.");
  function take(raw: string, bytes: Uint8Array) {
    const path = raw.normalize("NFC");
    if (hidden(path)) return;
    if (unsafe(path)) return void skipped.push({ path: raw, reason: "Unsafe file path" });
    if (!textFile.test(path)) return void skipped.push({ path, reason: "Not a Markdown or text file" });
    if (bytes.length > importLimit) return void skipped.push({ path, reason: "Larger than 2 MB" });
    let text: string;
    try {
      text = decoder.decode(bytes).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    } catch {
      return void skipped.push({ path, reason: "Not UTF-8 text" });
    }
    if (text.includes("\0")) return void skipped.push({ path, reason: "Not a text file" });
    if (!text.trim()) return void skipped.push({ path, reason: "Empty" });
    if (used.has(path.toLowerCase())) return void skipped.push({ path, reason: "Same path as another file" });
    if (files.length >= maxFiles) return void skipped.push({ path, reason: "Over 2,000 files in one import" });
    used.add(path.toLowerCase());
    files.push({ path, text, bytes: bytes.length });
  }
  for (const { file, path, fromFolder } of picked) {
    const name = fromFolder ? relative(path) : path;
    if (/\.zip$/i.test(file.name)) {
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
          filter: (e) =>
            !e.name.endsWith("/") && !hidden(e.name) && textFile.test(e.name) && e.originalSize <= importLimit,
        });
      } catch {
        skipped.push({ path: name, reason: "Couldn’t open this ZIP file" });
        continue;
      }
      const inner = Object.keys(entries);
      const strip = unwrap(inner);
      for (const key of inner) take(strip(key), entries[key]);
      continue;
    }
    if (hidden(name)) continue;
    if (!textFile.test(name)) {
      skipped.push({ path: name, reason: "Not a Markdown or text file" });
      continue;
    }
    if (file.size > importLimit) {
      skipped.push({ path: name, reason: "Larger than 2 MB" });
      continue;
    }
    take(name, new Uint8Array(await file.arrayBuffer()));
  }
  return { files, skipped };
}

/** Files from a file input; folder inputs give each file a relative path. */
export const fromInput = (list: FileList | null): Picked[] =>
  Array.from(list || []).map((file) => ({
    file,
    path: file.webkitRelativePath || file.name,
    fromFolder: !!file.webkitRelativePath,
  }));

/** Files and folders dropped on the page, walking into folders. */
export async function fromDrop(data: DataTransfer): Promise<Picked[]> {
  const entries = Array.from(data.items)
    .filter((i) => i.kind === "file")
    .map((i) => i.webkitGetAsEntry?.())
    .filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return Array.from(data.files).map((file) => ({ file, path: file.name }));
  const out: Picked[] = [];
  async function walk(entry: FileSystemEntry, prefix: string, folder: boolean) {
    if (out.length > maxFiles * 2) return;
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
      out.push({ file, path: prefix + entry.name, fromFolder: folder });
    } else if (entry.isDirectory && !entry.name.startsWith(".")) {
      const reader = (entry as FileSystemDirectoryEntry).createReader();
      for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
        if (!batch.length) break;
        for (const e of batch) await walk(e, prefix + entry.name + "/", true);
      }
    }
  }
  for (const e of entries) await walk(e, "", false);
  return out;
}

// The queue ------------------------------------------------------------------
export type Item = {
  key: number;
  path: string;
  bytes: number;
  text?: string;
  state: "waiting" | "uploading" | "added" | "updated" | "failed" | "cancelled";
  error?: string;
  sourceId?: string;
};
type Queue = { items: Item[]; skipped: Skipped[]; running: boolean };
export const useQueue = create<Queue>()(() => ({ items: [], skipped: [], running: false }));
const { getState: queue, setState: set } = useQueue;
const update = (key: number, patch: Partial<Item>) =>
  set({ items: queue().items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
let keys = 0;
let controller: AbortController | undefined;
export function enqueue(files: Readable[], skipped: Skipped[]) {
  const done = queue().running ? queue().items : queue().items.filter((i) => i.state === "waiting");
  set({
    items: [
      ...done,
      ...files.map((f) => ({ key: ++keys, path: f.path, bytes: f.bytes, text: f.text, state: "waiting" as const })),
    ],
    skipped: queue().running ? [...queue().skipped, ...skipped] : skipped,
  });
  void run();
}
function received(source: Source, job?: Job | null) {
  const g = getApp().graph;
  if (g)
    setGraph({
      ...g,
      sources: [source, ...g.sources.filter((s) => s.id !== source.id)],
      jobs: job ? [job, ...g.jobs.filter((j) => j.id !== job.id)] : g.jobs,
    });
}
/** Imports a file again from its stored text, to read the parts that failed. */
export async function readAgain(source: Source) {
  const text = await api.sourceText(source.id);
  const again = await api.importSource(source.path, text);
  received(again.source, again.job);
}
async function run() {
  if (queue().running) return;
  set({ running: true });
  controller = new AbortController();
  for (;;) {
    const next = queue().items.find((i) => i.state === "waiting");
    if (!next || controller.signal.aborted) break;
    update(next.key, { state: "uploading" });
    try {
      const existed =
        !!getApp().index?.sources.size && [...getApp().index!.sources.values()].some((s) => s.path === next.path);
      const { source, job } = await api.importSource(next.path, next.text!, controller.signal);
      update(next.key, { state: existed ? "updated" : "added", text: undefined, sourceId: source.id });
      received(source, job);
    } catch (e) {
      if (controller.signal.aborted) update(next.key, { state: "waiting" });
      else update(next.key, { state: "failed", error: failure(e, "Couldn’t import this file.") });
    }
  }
  const stopped = controller.signal.aborted;
  set({
    running: false,
    items: stopped
      ? queue().items.map((i) => (i.state === "waiting" ? { ...i, state: "cancelled", text: undefined } : i))
      : queue().items,
  });
}
export function cancelImport() {
  controller?.abort();
}
export function retryFailed() {
  set({
    items: queue().items.map((i) =>
      i.state === "failed" && i.text ? { ...i, state: "waiting", error: undefined } : i,
    ),
  });
  void run();
}
export function clearQueue() {
  if (!queue().running) set({ items: [], skipped: [] });
}
