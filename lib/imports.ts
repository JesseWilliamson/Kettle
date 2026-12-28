// Reading files to import, and the upload queue(). Imports go one file at a
// time to /v2/graph/import; the queue lives outside React so it keeps going
// while you look at other views.
import { unzipSync } from "fflate";
import { create } from "zustand";
import { accountId, preferences, scopeOf } from "./account";
import { api, ApiError, failure, importLimit, type Job, type Source } from "./api";
import { loadNotes, openNote, useNotes } from "./notes";
import { ASK_FROM, readingCost } from "./pdf/choose";
import type { Plan } from "./pdf/import";
import { ask, usePdf } from "./pdf/status";
import { getApp, loadGraph, setGraph, startedJob } from "./store";

export const acceptedFiles = ".pdf,.md,.markdown,.mdown,.mkd,.txt,.text,.zip,application/pdf";
const textFile = /\.(md|markdown|mdown|mkd|txt|text)$/i;
const pdfFile = /\.pdf$/i;
const unknownFile = "Not a PDF, Markdown or text file";
/** Bytes of one PDF. */
const pdfLimit = 100 * 1024 * 1024;
const maxInput = 150 * 1024 * 1024;
const maxFiles = 2000;

export type Picked = { file: File; path: string; fromFolder?: boolean };
export type Skipped = { path: string; reason: string };
/** Its text, or for a PDF the file, whose text takes longer. */
export type Readable = { path: string; bytes: number; text?: string; file?: Blob };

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
  function add(file: Readable) {
    const { path } = file;
    if (used.has(path.toLowerCase())) return void skipped.push({ path, reason: "Same path as another file" });
    if (files.length >= maxFiles) return void skipped.push({ path, reason: "Over 2,000 files in one import" });
    used.add(path.toLowerCase());
    files.push(file);
  }
  function take(raw: string, bytes: Uint8Array) {
    const path = raw.normalize("NFC");
    if (hidden(path)) return;
    if (unsafe(path)) return void skipped.push({ path: raw, reason: "Unsafe file path" });
    if (pdfFile.test(path)) return bytes.length ? add({ path, bytes: bytes.length, file: new Blob([bytes as BlobPart]) }) : void skipped.push({ path, reason: "Empty" });
    if (!textFile.test(path)) return void skipped.push({ path, reason: unknownFile });
    if (bytes.length > importLimit) return void skipped.push({ path, reason: "Larger than 2 MB" });
    let text: string;
    try {
      text = decoder.decode(bytes).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
    } catch {
      return void skipped.push({ path, reason: "Not UTF-8 text" });
    }
    if (text.includes("\0")) return void skipped.push({ path, reason: "Not a text file" });
    if (!text.trim()) return void skipped.push({ path, reason: "Empty" });
    add({ path, text, bytes: bytes.length });
  }
  for (const { file, path, fromFolder } of picked) {
    const given = fromFolder ? relative(path) : path;
    // Some phones leave the ending out.
    const name = file.type === "application/pdf" && !pdfFile.test(given) ? given + ".pdf" : given;
    if (/\.zip$/i.test(file.name)) {
      let entries: Record<string, Uint8Array>;
      try {
        entries = unzipSync(new Uint8Array(await file.arrayBuffer()), {
          filter: (e) =>
            !e.name.endsWith("/") && !hidden(e.name) && ((textFile.test(e.name) && e.originalSize <= importLimit) || (pdfFile.test(e.name) && e.originalSize <= pdfLimit)),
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
    if (pdfFile.test(name)) {
      if (file.size > pdfLimit) skipped.push({ path: name, reason: "Larger than 100 MB" });
      else if (!file.size) skipped.push({ path: name, reason: "Empty" });
      else if (unsafe(name)) skipped.push({ path: name, reason: "Unsafe file path" });
      else add({ path: name.normalize("NFC"), bytes: file.size, file });
      continue;
    }
    if (!textFile.test(name)) {
      skipped.push({ path: name, reason: unknownFile });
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
  /** A PDF, and once it was looked at what to read of it. */
  file?: Blob;
  plan?: Plan;
  state: "waiting" | "reading" | "uploading" | "added" | "updated" | "edited" | "same" | "failed" | "cancelled";
  /** How far the reading is, in words and from 0 to 1. */
  progress?: string;
  part?: number;
  /** `edited`: the note was changed here since, so the person says which one stays. */
  pdf?: Source["pdf"];
  /** What didn't go as it should, although it was imported. */
  note?: string;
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
  const done = queue().running ? queue().items : queue().items.filter((i) => i.state === "waiting" || i.state === "edited");
  set({
    items: [
      ...done,
      ...files.map((f) => ({ key: ++keys, ...f, state: "waiting" as const })),
    ],
    skipped: queue().running ? [...queue().skipped, ...skipped] : skipped,
  });
  void run();
}
let listing: ReturnType<typeof setTimeout>;
function received(source: Source, job?: Job | null) {
  clearTimeout(listing);
  listing = setTimeout(() => void loadNotes(), 150);
  const g = getApp().graph;
  if (g) setGraph({ ...g, sources: [source, ...g.sources.filter((s) => s.id !== source.id)] });
  if (job) startedJob(job);
}
/** Imports a file again from its stored text, to read the parts that failed. */
export async function readAgain(source: Source) {
  const text = await api.sourceText(source.id);
  const again = await api.importSource(source.path, text, undefined, source.pdf);
  received(again.source, again.job);
}
export const wasEdited = (e: unknown) => e instanceof ApiError && e.status === 409 && !!e.data?.edited;
/** Makes one text a note. `replace`: also in the place of one that was edited here. */
export async function importText(path: string, text: string, pdf: Source["pdf"], replace: boolean): Promise<Source> {
  const { source, job } = await api.importSource(path, text, undefined, pdf, replace);
  received(source, job);
  if (replace && useNotes.getState().docs[source.id]) openNote(source.id);
  return source;
}
/** The file takes the place of what was edited here, which stays as an earlier version. */
export async function replaceEdited({ key, path, text, pdf }: Item) {
  update(key, { state: "uploading" });
  try {
    const { id } = await importText(path, text!, pdf, true);
    update(key, { state: "updated", text: undefined, sourceId: id });
  } catch (e) {
    update(key, { state: "edited", error: failure(e) });
  }
}
export const keepEdited = ({ key }: Item) => update(key, { state: "same", text: undefined });
const waiting = (i: Item) => i.state === "waiting";
async function run() {
  if (queue().running) return;
  set({ running: true });
  controller = new AbortController();
  const { signal } = controller;
  const reading = new Reading();
  while (!signal.aborted) {
    const list = queue().items.filter(waiting);
    if (list.some((i) => i.file)) reading.start();
    // What takes no time and no questions goes first.
    const next = list.find((i) => !i.file) ?? list.find((i) => i.plan);
    if (!next) {
      if (!list.length) break;
      await choose(list, signal);
      continue;
    }
    update(next.key, { state: next.file ? "reading" : "uploading" });
    let { path, text } = next;
    try {
      let taken: { pdf?: Source["pdf"]; note?: string } = {};
      const pdf = next.file && (await import("./pdf/import"));
      if (pdf) {
        const read = await pdf.take(new Uint8Array(await next.file!.arrayBuffer()), next.plan!, signal, (progress, part) => update(next.key, { progress, part }));
        ({ path, text } = read);
        taken = read;
        update(next.key, { state: "uploading", progress: undefined });
      }
      const existed = [...(getApp().index?.sources.values() ?? [])].some((s) => s.path === path);
      next.pdf = taken.pdf;
      const { source, job } = await api.importSource(path, text!, signal, taken.pdf);
      update(next.key, { state: existed ? "updated" : "added", text: undefined, file: undefined, plan: undefined, sourceId: source.id, note: taken.note });
      received(source, job);
      if (pdf) void pdf.settled(next.plan!);
    } catch (e) {
      if (signal.aborted) update(next.key, { state: "waiting", progress: undefined });
      else if (wasEdited(e)) update(next.key, { state: "edited", progress: undefined, path, text, pdf: next.pdf, file: undefined, plan: undefined });
      else failed(next, e, "Couldn’t import this file.");
    }
  }
  reading.end();
  set({
    running: false,
    items: signal.aborted
      ? queue().items.map((i) => (waiting(i) ? { ...i, state: "cancelled", text: undefined, file: undefined, plan: undefined } : i))
      : queue().items,
  });
}
function failed(item: Item, e: unknown, fallback: string) {
  const error = failure(e, fallback);
  update(item.key, { state: "failed", progress: undefined, error });
  if (item.file) usePdf.setState({ failed: { name: item.path.split("/").at(-1)!, why: error } });
}

// PDFs -----------------------------------------------------------------------
/** Looks at PDFs that are waiting, and asks which pages to read when they are long. */
async function choose(list: Item[], signal: AbortSignal) {
  // Whatever goes wrong with one file is said beside it.
  const { look } = await import("./pdf/import").catch(() => ({ look: undefined }));
  if (!getApp().graph) await loadGraph();
  const seen = new Set<string>();
  for (const item of list) {
    if (signal.aborted) return;
    update(item.key, { state: "reading", progress: "Opening" });
    try {
      if (!look) throw Error("Couldn’t reach Learnbetter. Check your connection.");
      const plan = await look(new Uint8Array(await item.file!.arrayBuffer()), item.path, getApp().graph?.sources ?? [], signal, list.length > 1 ? 0 : ASK_FROM);
      if (!plan) update(item.key, { state: signal.aborted ? "waiting" : "cancelled", progress: undefined });
      else if (!plan.todo.length || seen.has(plan.hash)) update(item.key, { state: "same", progress: undefined, file: undefined });
      else update(item.key, { state: "waiting", progress: undefined, plan });
      if (plan) seen.add(plan.hash);
    } catch (e) {
      if (signal.aborted) return void update(item.key, { state: "waiting", progress: undefined });
      failed(item, e, "This PDF couldn’t be opened.");
    }
  }
  const open = queue().items.filter((i) => waiting(i) && i.plan && list.some((l) => l.key === i.key));
  if (signal.aborted || open.reduce((n, i) => n + i.plan!.todo.length, 0) <= ASK_FROM) return;
  usePdf.setState({ reading: undefined });
  const { facts } = await api.noteSettings().catch(() => ({ facts: true }));
  const cost = ({ sample }: Plan, pages: number) => readingCost({ chars: sample.chars * pages, pictures: sample.pictures * pages, facts });
  const name = (i: Item) => i.path.split("/").at(-1)!;
  const leave = (keys: number[]) => keys.forEach((key) => update(key, { state: "cancelled", file: undefined, plan: undefined }));
  if (open.length === 1) {
    const [{ key, plan }] = open;
    const chosen = await ask<number[]>((answer) => ({ kind: "pages", name: name(open[0]), pages: plan!.pages, todo: plan!.todo, outline: plan!.outline, cost: (pages) => cost(plan!, pages), answer }), signal);
    if (chosen?.length) update(key, { plan: { ...plan!, todo: chosen } });
    else if (!signal.aborted) leave([key]);
  } else {
    const keys = await ask<number[]>((answer) => ({ kind: "files", files: open.map((i) => ({ key: i.key, name: name(i), pages: i.plan!.todo.length, cost: cost(i.plan!, i.plan!.todo.length) })), answer }), signal);
    if (!signal.aborted) leave(open.map((i) => i.key).filter((key) => !keys?.includes(key)));
  }
}

const unfinished = "learnbetter:reading-pdf";
/** While a PDF is read: closing the tab asks first, and what was left in the middle is remembered. */
class Reading {
  #release?: () => void;
  start() {
    if (this.#release) return;
    preferences.setItem(unfinished, "1");
    window.addEventListener("beforeunload", stay);
    // Another tab can tell from the lock that this one is still at it.
    const held = new Promise<void>((release) => (this.#release = release));
    void navigator.locks?.request(scopeOf(accountId) + unfinished, { mode: "shared" }, () => held);
  }
  end() {
    if (!this.#release) return;
    this.#release();
    window.removeEventListener("beforeunload", stay);
    preferences.removeItem(unfinished);
    usePdf.setState({ reading: undefined });
  }
}
const stay = (e: BeforeUnloadEvent) => e.preventDefault();
/** Whether a tab was closed while it read a PDF. Says so once. */
export async function leftUnfinished(): Promise<boolean> {
  if (queue().running || !preferences.getItem(unfinished)) return false;
  const { held = [] } = (await navigator.locks?.query()) ?? {};
  if (held.some((l) => l.name === scopeOf(accountId) + unfinished) || queue().running) return false;
  preferences.removeItem(unfinished);
  return true;
}

export function cancelImport() {
  controller?.abort();
}
export function retryFailed() {
  set({
    items: queue().items.map((i) =>
      i.state === "failed" && (i.text || i.file) ? { ...i, state: "waiting", error: undefined } : i,
    ),
  });
  usePdf.setState({ failed: undefined });
  void run();
}
export function clearQueue() {
  if (queue().running) return;
  set({ items: [], skipped: [] });
  usePdf.setState({ failed: undefined });
}
