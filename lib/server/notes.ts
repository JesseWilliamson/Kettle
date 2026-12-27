// Notes (cloud/GRAPH.md, cloud/NOTES.md): one JSON document per note, an index
// of summaries, and earlier versions. Each document is replaced with
// compare-and-swap, like chats.ts. A save names the version it was made from,
// so a change made elsewhere is reported and never written over.
import { DeleteObjectCommand, DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { aliasesOf, distinct, propertyOf, splitFront } from "../editor/front";
import { scan } from "../editor/scan";
import { isImported, Note, NoteId, NoteSave, noteName, type NoteFile, type NoteSummary, type NoteVersion } from "../schema/notes";
import type { Storage } from "./clients";
import { Invalid } from "./errors";
import { fingerprint } from "./extract";

export type IndexEntry = Omit<NoteSummary, "also" | "path"> & {
  rev: number;
  aliases?: string[];
  /** What it was called when others linked to it. */
  was?: string[];
  /** Its pictures, drawings and databases, also those that only an earlier version shows. */
  files?: string[];
  file?: Omit<NoteFile, "hash">;
  /** Never stored: a file from before notes were of one kind, which can't be moved yet. */
  waiting?: boolean;
};
/** `moved`: no file from before notes were of one kind is left. `renewed`: nor an older summary (move-files.ts). */
type IndexDoc = { notes: IndexEntry[]; removed?: string[]; moved?: boolean; renewed?: boolean };
export type Saved =
  | { note: Note }
  /** Someone else changed it first: the note as it is now. */
  | { conflict: Note }
  | { gone: true };
type Imported = { id: string; title: string; text: string; file: NoteFile };

const ATTEMPTS = 8;
const MAX_NOTES = 5000;
const TOMBSTONES = 200;
const DAY = 24 * 60 * 60 * 1000;
/** While a note is edited, how it was is kept this often. */
const EVERY_MS = 10 * 60 * 1000;
const MAX_VERSIONS = 60;
/** Of each kind in a summary. */
const MOST = 200;
const LANES = 24;

export const isNoteId = (id: unknown): id is string => NoteId.safeParse(id).success;
const code = (e: any) => e?.$metadata?.httpStatusCode;
const missing = (e: any) => e?.name === "NoSuchKey" || code(e) === 404;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** A few at a time. */
export async function inLanes<T>(items: T[], run: (item: T) => Promise<unknown>) {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: LANES }, async () => {
      while (waiting.length) await run(waiting.shift()!);
    }),
  );
}

export const publicSummary = ({ rev: _rev, files: _files, waiting: _waiting, aliases = [], was = [], file, ...summary }: IndexEntry): NoteSummary => {
  const also = distinct([...aliases, ...was]);
  return { ...summary, ...(also.length ? { also } : {}), ...(file ? { path: file.path } : {}) };
};
const some = <T>(key: string, list: T[]) => (list.length ? { [key]: list.slice(0, MOST) } : {});
export function entryOf(note: Note): IndexEntry {
  const { front } = splitFront(note.text);
  const { tags, links, files } = scan(note.text);
  const icon = propertyOf(front, "icon").slice(0, 40);
  return {
    id: note.id,
    name: noteName(note),
    createdAt: note.createdAt,
    updatedAt: note.updatedAt,
    chars: note.text.length,
    ...(icon ? { icon } : {}),
    ...some("tags", tags),
    ...some("links", links),
    ...some("aliases", aliasesOf(front)),
    // All of them: one that isn't here would be deleted with another note that has it.
    ...(files.length ? { files } : {}),
    ...(note.file ? { file: { path: note.file.path, importedAt: note.file.importedAt, ...(note.file.pdf ? { pdf: note.file.pdf } : {}) } } : {}),
    ...(note.database ? { database: note.database } : {}),
    rev: note.rev,
  };
}
/** Whether an imported note still has the words of its file. */
export const asImported = ({ text, file }: Pick<Note, "text" | "file">) => !!file && fingerprint(text) === file.hash;
/** All versions of the last day, then the last of each day, and the oldest. */
export function thinned(versions: NoteVersion[], now: string) {
  const days = new Set<string>();
  const recent = Date.parse(now) - DAY;
  const kept = versions.filter(({ at }, i) => {
    const first = !days.has(at.slice(0, 10));
    days.add(at.slice(0, 10));
    return first || i === versions.length - 1 || Date.parse(at) > recent;
  });
  return kept.length > MAX_VERSIONS ? [...kept.slice(0, MAX_VERSIONS - 1), kept.at(-1)!] : kept;
}

export function createNotes({ s3, bucket, now = () => new Date() }: { s3: Storage; bucket: string; now?: () => Date }) {
  const root = (account: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/notes/";
  };
  const noteKey = (account: string, id: string) => root(account) + id + ".json";
  const versionKey = (account: string, id: string, rev: number) => root(account) + id + "/" + rev + ".json";
  const indexKey = (account: string) => root(account) + "index.json";
  const iso = () => new Date(now()).toISOString();

  async function load<Doc>(key: string): Promise<{ doc?: Doc; raw?: string; etag?: string }> {
    try {
      const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
      const raw = await r.Body!.transformToString();
      return { doc: JSON.parse(raw), raw, etag: r.ETag };
    } catch (e) {
      if (missing(e)) return {};
      throw e;
    }
  }
  const put = (Key: string, value: unknown, condition: { IfMatch?: string; IfNoneMatch?: string } = {}) =>
    s3.send(new PutObjectCommand({ Bucket: bucket, Key, Body: JSON.stringify(value), ContentType: "application/json", ...condition }));
  /** apply(current) returns [next, result]; an undefined or unchanged next writes nothing. */
  async function cas<Doc, Result = void>(
    key: string,
    apply: (doc?: Doc) => [next: Doc | undefined, result: Result] | Promise<[next: Doc | undefined, result: Result]>,
  ): Promise<Result> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) await sleep(Math.random() * 25 * attempt);
      const { doc, raw, etag } = await load<Doc>(key);
      const [next, result] = await apply(doc);
      if (next === undefined || JSON.stringify(next) === raw) return result;
      try {
        await put(key, next, etag ? { IfMatch: etag } : { IfNoneMatch: "*" });
        return result;
      } catch (e) {
        // 404: the note was deleted between the read and the write.
        if (![404, 409, 412].includes(code(e))) throw e;
      }
    }
    throw Error("Notes are busy. Retry shortly.");
  }

  // The index -----------------------------------------------------------------
  const readIndex = async (account: string): Promise<Required<IndexDoc>> => {
    const { doc } = await load<IndexDoc>(indexKey(account));
    return { notes: doc?.notes ?? [], removed: doc?.removed ?? [], moved: !!doc?.moved, renewed: !!doc?.renewed };
  };
  const editIndex = (account: string, change: (doc: Required<IndexDoc>) => Partial<IndexDoc> | undefined) =>
    cas<IndexDoc>(indexKey(account), (doc) => {
      const all = { notes: doc?.notes ?? [], removed: doc?.removed ?? [], moved: !!doc?.moved, renewed: !!doc?.renewed };
      const next = change(all);
      if (!next) return [undefined, undefined];
      const { notes, removed, moved, renewed } = { ...all, ...next };
      return [{ notes, ...(removed.length ? { removed } : {}), ...(moved ? { moved } : {}), ...(renewed ? { renewed } : {}) }, undefined];
    });
  /** Puts in the newest summaries, or with `same` also those of the version that is there. One of a deleted note stays out, unless it is there `again`. */
  const enter = (account: string, entries: IndexEntry[], { again = false, same = again, ...marks }: { again?: boolean; same?: boolean; moved?: boolean; renewed?: boolean } = {}) =>
    editIndex(account, ({ notes, removed }) => {
      const linked = new Set(notes.flatMap((n) => n.links ?? []).map((name) => name.toLowerCase()));
      const next = new Map(notes.map((n) => [n.id, n]));
      for (const entry of entries) {
        const current = next.get(entry.id);
        if (!again && removed.includes(entry.id)) continue;
        if (current && (same ? current.rev > entry.rev : current.rev >= entry.rev)) continue;
        const files = [...new Set([...(entry.files ?? []), ...(current?.files ?? [])])];
        const was = current && current.name !== entry.name && linked.has(current.name.toLowerCase()) ? [current.name] : [];
        next.set(entry.id, {
          ...entry,
          ...some("was", distinct([...was, ...(current?.was ?? [])]).filter((name) => name !== entry.name).slice(0, 10)),
          // Those of a version that is kept stay, too.
          ...(files.length ? { files } : {}),
        });
      }
      const ids = new Set(entries.map((e) => e.id));
      return {
        notes: [...next.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        ...(again ? { removed: removed.filter((id) => !ids.has(id)) } : {}),
        ...marks,
      };
    });

  // Versions ------------------------------------------------------------------
  /**
   * The versions that are kept once `doc` is replaced. It becomes one itself
   * when the last is some time ago, and always when nobody has changed its text
   * here yet: that of a file, or one from before versions were kept.
   */
  async function versionsAfter(account: string, doc: Note, at: string, keep = false) {
    const { versions, title, text } = doc;
    if (!keep && versions && !asImported(doc) && Date.parse(at) - Date.parse(versions[0]?.until ?? doc.createdAt) < EVERY_MS) return versions;
    if (!title && !text.trim()) return versions ?? [];
    await put(versionKey(account, doc.id, doc.rev), { title, text });
    return thinned([{ rev: doc.rev, at: doc.updatedAt, until: at, chars: text.length }, ...(versions ?? [])], at);
  }
  const remove = async (keys: string[]) => {
    for (let i = 0; i < keys.length; i += 1000)
      await s3.send(new DeleteObjectsCommand({ Bucket: bucket, Delete: { Quiet: true, Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })) } }));
  };
  const forgetVersions = (account: string, id: string, before: NoteVersion[] | undefined, after: NoteVersion[] | undefined) => {
    const kept = new Set(after?.map((v) => v.rev));
    const gone = (before ?? []).filter((v) => !kept.has(v.rev)).map((v) => versionKey(account, id, v.rev));
    if (gone.length) return remove(gone).catch((e) => console.warn("note versions", e?.name, e?.message));
  };
  async function version(account: string, id: unknown, rev: unknown): Promise<{ title: string; text: string } | null> {
    if (!isNoteId(id) || !Number.isSafeInteger(rev)) return null;
    return (await load<{ title: string; text: string }>(versionKey(account, id, rev as number))).doc ?? null;
  }

  // Notes ---------------------------------------------------------------------
  /** Summaries with each note's version. */
  const index = async (account: string) => (await readIndex(account)).notes;
  const list = async (account: string) => (await index(account)).map(publicSummary);
  async function get(account: string, id: unknown) {
    if (!isNoteId(id)) return null;
    return (await load<Note>(noteKey(account, id))).doc ?? null;
  }
  /** Creates the note (rev 0) or replaces the version the change was made from.
      `again`: also one that was deleted, because its row is there. */
  async function save(account: string, input: unknown, { again = false }: { again?: boolean } = {}): Promise<Saved> {
    const checked = NoteSave.safeParse(input);
    if (!checked.success) {
      const field = checked.error.issues[0]?.path[0];
      throw new Invalid(
        field === "text"
          ? "A note can be at most 2 million characters."
          : field === "title"
            ? "A note’s title can be at most 200 characters."
            : "Send a note’s id, title, text and rev.",
      );
    }
    const { id, text, rev, keep, database } = checked.data;
    if (!rev) {
      if (isImported(id)) throw new Invalid("An imported note begins with its file.");
      const { notes, removed } = await readIndex(account);
      if (removed.includes(id) && !again) return { gone: true };
      if (notes.filter((n) => !n.file).length >= MAX_NOTES) throw new Invalid("You have 5,000 notes. Delete some to add more.");
    }
    const at = iso();
    let before: Note | undefined;
    const saved = await cas<Note, Saved>(noteKey(account, id), async (doc) => {
      before = doc;
      if (!doc) {
        if (rev) return [undefined, { gone: true }];
        const note: Note = { id, title: checked.data.title, text, createdAt: at, updatedAt: at, rev: 1, versions: [], ...(database ? { database } : {}) };
        return [note, { note }];
      }
      // A row's title is changed in its database.
      const title = doc.database ? doc.title : checked.data.title;
      // Also a save that arrived before, whose answer got lost.
      if (doc.title === title && doc.text === text) return [undefined, { note: doc }];
      if (doc.rev !== rev) return [undefined, { conflict: doc }];
      const note: Note = { ...doc, title, text, updatedAt: at, rev: rev + 1, versions: await versionsAfter(account, doc, at, keep) };
      return [note, { note }];
    });
    if (!("note" in saved)) return saved;
    await enter(account, [entryOf(saved.note)], again ? { again } : {});
    await forgetVersions(account, id, before?.versions, saved.note.versions);
    return saved;
  }
  /** Changes notes together, several at a time, and then the index once. `make` says what one becomes, or undefined to leave it. */
  async function together(account: string, ids: string[], make: (id: string, doc?: Note) => Promise<Note | undefined>, options?: { again: boolean }) {
    const changed: { before?: Note; after: Note }[] = [];
    await inLanes(ids, async (id) => {
      const pair = await cas<Note, { before?: Note; after?: Note }>(noteKey(account, id), async (before) => {
        const after = await make(id, before);
        return [after, { before, after: after ?? before }];
      });
      if (!pair.after) return;
      changed.push({ ...pair, after: pair.after });
      await forgetVersions(account, id, pair.before?.versions, pair.after.versions);
    });
    if (changed.length) await enter(account, changed.map(({ after }) => entryOf(after)), options);
    return changed;
  }
  /** Puts in files: new notes, or a new text for those they were before, whose old one is kept. */
  async function importAll(account: string, files: Imported[]): Promise<Note[]> {
    const by = new Map(files.map((f) => [f.id, f]));
    const all = await together(
      account,
      [...by.keys()],
      async (id, doc) => {
        const { title, text, file } = by.get(id)!;
        const at = file.importedAt;
        if (!doc) return { id, title, text, createdAt: at, updatedAt: at, rev: 1, file };
        // The same import, whatever became of the note since.
        if (doc.file?.hash === file.hash && doc.file.importedAt === at) return;
        // Reading it again sends its own words, which doesn't undo that it was edited here.
        if (doc.text === text) return { ...doc, file: { ...file, hash: doc.file && !asImported(doc) ? doc.file.hash : file.hash } };
        return { ...doc, text, file, updatedAt: at, rev: doc.rev + 1, versions: await versionsAfter(account, doc, at, true) };
      },
      { again: true },
    );
    const made = new Map(all.map(({ after }) => [after.id, after]));
    return files.map((f) => made.get(f.id)!);
  }
  /** Changes the text of notes. Resolves to those that are other than before. */
  async function changeAll(account: string, ids: string[], change: (note: Note) => { text: string }): Promise<{ before: Note; after: Note }[]> {
    const at = iso();
    const all = await together(account, ids, async (_, doc) => {
      const text = doc && change(doc).text;
      if (!doc || text === undefined || text === doc.text) return;
      return { ...doc, text, updatedAt: at, rev: doc.rev + 1, versions: await versionsAfter(account, doc, at) };
    });
    return all.flatMap(({ before, after }) => (before && before.rev !== after.rev ? [{ before, after }] : []));
  }
  /** Tells the notes of rows what they are called now. That is no change of the note, so it stays the version it is. */
  async function retitle(account: string, titles: Map<string, string>) {
    const changed: Note[] = [];
    await inLanes([...titles], async ([id, title]) => {
      const note = await cas<Note, Note | undefined>(noteKey(account, id), (doc) => {
        const next = doc && doc.title !== title ? { ...doc, title } : undefined;
        return [next, next];
      });
      if (note) changed.push(note);
    });
    if (changed.length) await enter(account, changed.map(entryOf), { same: true });
  }
  /** Deletes a note with its versions. Resolves to the pictures that no other note has, or null when there was none. */
  async function removeNote(account: string, id: unknown): Promise<string[] | null> {
    if (!isNoteId(id)) return null;
    const { doc } = await load<Note>(noteKey(account, id));
    const Prefix = versionKey(account, id, 0).replace(/[^/]*$/, "");
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: noteKey(account, id) }));
    // A save that is still on its way must not bring it back.
    let files: string[] = [];
    await editIndex(account, ({ notes, removed }) => {
      const others = notes.filter((n) => n.id !== id);
      const used = new Set(others.flatMap((n) => n.files ?? []));
      files = (notes.find((n) => n.id === id)?.files ?? []).filter((f) => !used.has(f));
      return { notes: others, removed: [id, ...removed.filter((other) => other !== id)].slice(0, TOMBSTONES) };
    });
    for (;;) {
      const { Contents = [], IsTruncated } = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix }));
      await remove(Contents.map((c) => c.Key!));
      if (!IsTruncated) break;
    }
    return doc ? files : null;
  }
  return { index, list, get, save, version, importAll, changeAll, retitle, remove: removeNote, readIndex, enter };
}
export type Notes = ReturnType<typeof createNotes>;
