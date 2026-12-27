// Databases (cloud/NOTES.md): one JSON document each, changed by batches of
// small changes with compare-and-swap, and an index of them all.
import { DeleteObjectCommand } from "@aws-sdk/client-s3";
import { apply } from "../database/change";
import { Batch, isDatabaseId, LIMITS, type Database, type DatabaseSummary } from "../schema/database";
import type { Storage } from "./clients";
import { createDocument } from "./document";
import { Invalid } from "./errors";

type Index = { databases: DatabaseSummary[]; removed: string[] };
const MOST = 500;
const TOMBSTONES = 200;
/** How stale "last edited" may get in the index, so that not every cell is two writes. */
const STALE_MS = 60_000;

export function createDatabases({ s3, bucket }: { s3: Storage; bucket: string }) {
  const at = (id: string) => createDocument<Database | undefined>({ s3, bucket, path: `databases/${id}.json`, shape: (doc) => doc });
  const index = createDocument<Index>({ s3, bucket, path: "databases/index.json", shape: (doc) => ({ databases: doc?.databases ?? [], removed: doc?.removed ?? [] }) });
  const read = async (account: string, id: unknown): Promise<Database | undefined> => (isDatabaseId(id) ? at(id).read(account) : undefined);
  const list = async (account: string) => (await index.read(account)).databases;
  const entry = ({ id, name, rows, updatedAt }: Database): DatabaseSummary => ({ id, name, rows: rows.length, updatedAt });

  return {
    read,
    list,
    /** Does a batch of changes. Resolves to how it was and is, or null when there is no such database any more. */
    async change(account: string, input: unknown): Promise<{ before?: Database; after: Database } | null> {
      const checked = Batch.safeParse(input);
      if (!checked.success) throw new Invalid("This change to a database couldn’t be read.");
      const batch = checked.data;
      // A clock that is ahead would keep its changes on top for ever.
      const now = new Date().toISOString();
      if (batch.at > now) batch.at = now;
      if (batch.changes[0].do === "create") {
        const { databases, removed } = await index.read(account);
        if (removed.includes(batch.database)) return null;
        if (databases.length >= MOST && !databases.some((d) => d.id === batch.database)) throw new Invalid(`You have ${MOST} databases. Delete some to add more.`);
      }
      let before: Database | undefined;
      const after = await at(batch.database).update(account, (doc) => {
        before = doc;
        const next = apply(doc, batch);
        if (next && next !== doc && JSON.stringify(next).length > LIMITS.bytes) throw new Invalid("This database is full. Make another one for more rows.");
        return next;
      });
      if (!after) return null;
      await index.update(account, (doc) => {
        const old = doc.databases.find((d) => d.id === after.id);
        const fresh = entry(after);
        if (doc.removed.includes(after.id)) return doc;
        if (old && old.name === fresh.name && old.rows === fresh.rows && Date.parse(fresh.updatedAt) - Date.parse(old.updatedAt) < STALE_MS) return doc;
        return { ...doc, databases: [fresh, ...doc.databases.filter((d) => d.id !== after.id)] };
      });
      return { before, after };
    },
    /** Deletes one. A change that is still on its way doesn't bring it back. */
    async remove(account: string, id: string): Promise<Database | undefined> {
      const doc = await read(account, id);
      await index.update(account, ({ databases, removed }) => ({ databases: databases.filter((d) => d.id !== id), removed: [id, ...removed.filter((r) => r !== id)].slice(0, TOMBSTONES) }));
      if (doc) await s3.send(new DeleteObjectCommand({ Bucket: bucket, Key: `v2/${account}/databases/${id}.json` }));
      return doc;
    },
    /** The database that has a row, for an address that names only the row. */
    async withRow(account: string, row: string): Promise<Database | undefined> {
      const all = await Promise.all((await list(account)).map((d) => read(account, d.id)));
      return all.find((d) => d?.rows.some((r) => r.id === row));
    },
    /** What the rows are called that a database's relations lead to. */
    async names(account: string, db: Database): Promise<(id: string) => string | undefined> {
      const others = [...new Set(db.properties.flatMap((p) => (p.type === "relation" && p.database ? [p.database] : [])))];
      const all = await Promise.all(others.map((id) => (id === db.id ? db : read(account, id))));
      const names = new Map(all.flatMap((d) => d?.rows.map((r) => [r.id, r.title || "Untitled"] as const) ?? []));
      return (id) => names.get(id);
    },
  };
}
export type Databases = ReturnType<typeof createDatabases>;
