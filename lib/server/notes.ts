// Notes the person writes (cloud/GRAPH.md): one JSON document per note and an
// index of summaries, each replaced with compare-and-swap, like chats.ts. A
// save names the version it was made from, so a change made elsewhere is
// reported and never written over.
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { Note, NoteId, NoteSave, noteName, type NoteSummary } from "../schema/notes";
import type { Storage } from "./clients";
import { Invalid } from "./errors";

type IndexEntry = NoteSummary & { rev: number };
type IndexDoc = { notes: IndexEntry[]; removed?: string[] };
export type Saved =
  | { note: Note }
  /** Someone else changed it first: the note as it is now. */
  | { conflict: Note }
  | { gone: true };

const ATTEMPTS = 8;
const MAX_NOTES = 5000;
const TOMBSTONES = 200;

export const isNoteId = (id: unknown): id is string => NoteId.safeParse(id).success;
const code = (e: any) => e?.$metadata?.httpStatusCode;
const missing = (e: any) => e?.name === "NoSuchKey" || code(e) === 404;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const publicSummary = ({ rev: _rev, ...summary }: IndexEntry): NoteSummary => summary;
const summaryOf = (note: Note): IndexEntry => ({
  id: note.id,
  name: noteName(note),
  createdAt: note.createdAt,
  updatedAt: note.updatedAt,
  chars: note.text.length,
  rev: note.rev,
});

export function createNotes({ s3, bucket, now = () => new Date() }: { s3: Storage; bucket: string; now?: () => Date }) {
  const root = (account: string) => {
    if (!/^[a-f0-9]{64}$/.test(account)) throw Error("Invalid account");
    return "v2/" + account + "/notes/";
  };
  const noteKey = (account: string, id: string) => root(account) + id + ".json";
  const indexKey = (account: string) => root(account) + "index.json";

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
  /** apply(current) returns [next, result]; an undefined or unchanged next writes nothing. */
  async function cas<Doc, Result = void>(
    key: string,
    apply: (doc?: Doc) => [next: Doc | undefined, result: Result],
  ): Promise<Result> {
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      if (attempt) await sleep(Math.random() * 25 * attempt);
      const { doc, raw, etag } = await load<Doc>(key);
      const [next, result] = apply(doc);
      const body = next === undefined ? raw : JSON.stringify(next);
      if (body === raw) return result;
      try {
        await s3.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: key,
            Body: body,
            ContentType: "application/json",
            ...(etag ? { IfMatch: etag } : { IfNoneMatch: "*" }),
          }),
        );
        return result;
      } catch (e) {
        // 404: the note was deleted between the read and the write.
        if (![404, 409, 412].includes(code(e))) throw e;
      }
    }
    throw Error("Notes are busy. Retry shortly.");
  }
  const editIndex = (account: string, change: (doc: Required<IndexDoc>) => IndexDoc | undefined) =>
    cas<IndexDoc>(indexKey(account), (doc) => [change({ notes: doc?.notes ?? [], removed: doc?.removed ?? [] }), undefined]);

  /** Summaries with each note's version. */
  const index = async (account: string) => (await load<IndexDoc>(indexKey(account))).doc?.notes ?? [];
  const list = async (account: string) => (await index(account)).map(publicSummary);
  async function get(account: string, id: unknown) {
    if (!isNoteId(id)) return null;
    return (await load<Note>(noteKey(account, id))).doc ?? null;
  }
  /** Creates the note (rev 0) or replaces the version the change was made from. */
  async function save(account: string, input: unknown): Promise<Saved> {
    const checked = NoteSave.safeParse(input);
    if (!checked.success) {
      const field = checked.error.issues[0]?.path[0];
      throw new Invalid(
        field === "text"
          ? "A note can be at most 500,000 characters."
          : field === "title"
            ? "A note’s title can be at most 200 characters."
            : "Send a note’s id, title, text and rev.",
      );
    }
    const { id, title, text, rev } = checked.data;
    if (!rev) {
      const { doc } = await load<IndexDoc>(indexKey(account));
      if (doc?.removed?.includes(id)) return { gone: true };
      if ((doc?.notes.length ?? 0) >= MAX_NOTES) throw new Invalid("You have 5,000 notes. Delete some to add more.");
    }
    const at = new Date(now()).toISOString();
    const saved = await cas<Note, Saved>(noteKey(account, id), (doc) => {
      if (!doc) {
        if (rev) return [undefined, { gone: true }];
        const note: Note = { id, title, text, createdAt: at, updatedAt: at, rev: 1 };
        return [note, { note }];
      }
      // Also a save that arrived before, whose answer got lost.
      if (doc.title === title && doc.text === text) return [undefined, { note: doc }];
      if (doc.rev !== rev) return [undefined, { conflict: doc }];
      const note: Note = { ...doc, title, text, updatedAt: at, rev: rev + 1 };
      return [note, { note }];
    });
    if (!("note" in saved)) return saved;
    // Keeps the newest summary, and never brings back a deleted note.
    const summary = summaryOf(saved.note);
    await editIndex(account, ({ notes, removed }) => {
      const current = notes.find((n) => n.id === id);
      if (removed!.includes(id) || (current && current.rev >= summary.rev)) return undefined;
      return {
        notes: [summary, ...notes.filter((n) => n.id !== id)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        ...(removed!.length ? { removed } : {}),
      };
    });
    return saved;
  }
  async function remove(account: string, id: string) {
    if (!isNoteId(id)) return false;
    const { doc } = await load<Note>(noteKey(account, id));
    await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: noteKey(account, id) }));
    // A save that is still on its way must not bring it back.
    await editIndex(account, ({ notes, removed }) => ({
      notes: notes.filter((n) => n.id !== id),
      removed: [id, ...removed!.filter((other) => other !== id)].slice(0, TOMBSTONES),
    }));
    return Boolean(doc);
  }
  return { index, list, get, save, remove };
}
