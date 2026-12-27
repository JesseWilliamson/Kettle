// Changing a database. The page does it at once and the server does the same
// when it hears of it, so both come to the same end. A change says only what is
// different, by ids; one that no longer makes sense does nothing.
import { LIMITS, type Batch, type Change, type Database, type NewRow, type Property, type Row, type View } from "../schema/database";
import { fits, hasOptions, valueIn, wordsOf } from "./values";

const REMOVED = { rows: 300, properties: 40 };
const BATCHES = 100;
export const canGroup = (type: Property["type"]) => type === "select" || type === "status" || type === "checkbox";

const place = <T extends { id: string }>(list: T[], items: T[], after: string | null | undefined): T[] => {
  if (after === null) return [...items, ...list];
  const at = after === undefined ? -1 : list.findIndex((x) => x.id === after);
  return at < 0 ? [...list, ...items] : [...list.slice(0, at + 1), ...items, ...list.slice(at + 1)];
};
const swap = <T extends { id: string }>(list: T[], id: string, change: (item: T) => T) => list.map((x) => (x.id === id ? change(x) : x));

function rowOf({ id, title, values }: NewRow, at: string, properties: Property[]): Row {
  return { id, title, values: Object.fromEntries(Object.entries(values).filter(([p, v]) => properties.some((q) => q.id === p && fits(q, v)))), createdAt: at, updatedAt: at };
}
const inView = (view: View, id: string, by: string): View => ({
  ...view,
  shown: view.shown.map((p) => (p === id ? by : p)),
  sorts: view.sorts.map((s) => (s.field === id ? { ...s, field: by } : s)),
  ...(view.widths?.[id] ? { widths: { ...view.widths, [by]: view.widths[id] } } : {}),
});

function step(db: Database, change: Change, at: string): Database {
  const removed = db.removed ?? { rows: [], properties: [] };
  switch (change.do) {
    case "create":
      return db;
    case "name":
      return { ...db, name: change.name ?? db.name, label: change.label ?? db.label };
    case "add": {
      const known = new Set(db.rows.map((r) => r.id));
      const rows = change.rows.filter((r) => !known.has(r.id)).slice(0, Math.max(0, LIMITS.rows - db.rows.length)).map((r) => rowOf(r, at, db.properties));
      return rows.length ? { ...db, rows: place(db.rows, rows, change.after) } : db;
    }
    case "set": {
      // Removed elsewhere meanwhile, it comes back rather than lose what was written.
      const gone = removed.rows.find((r) => r.id === change.row);
      const all = gone ? [...db.rows, gone] : db.rows;
      const edit = (row: Row): Row => {
        const values = { ...row.values };
        for (const [id, value] of Object.entries(change.values ?? {})) {
          const property = db.properties.find((p) => p.id === id) ?? removed.properties.find((p) => p.id === id);
          if (value === null) delete values[id];
          else if (property && fits(property, value)) values[id] = value;
        }
        return { ...row, title: change.title ?? row.title, values, updatedAt: at > row.updatedAt ? at : row.updatedAt };
      };
      return { ...db, rows: swap(all, change.row, edit), ...(gone ? { removed: { ...removed, rows: removed.rows.filter((r) => r !== gone) } } : {}) };
    }
    case "remove": {
      const ids = new Set(change.rows);
      const out = db.rows.filter((r) => ids.has(r.id));
      return out.length ? { ...db, rows: db.rows.filter((r) => !ids.has(r.id)), removed: { ...removed, rows: [...out, ...removed.rows].slice(0, REMOVED.rows) } } : db;
    }
    case "move": {
      const row = db.rows.find((r) => r.id === change.row);
      if (!row || change.after === row.id) return db;
      return { ...db, rows: place(db.rows.filter((r) => r !== row), [row], change.after) };
    }
    case "property": {
      const { property, view, after } = change;
      if (db.properties.some((p) => p.id === property.id) || db.properties.length >= LIMITS.properties) return db;
      return {
        ...db,
        properties: [...db.properties, property],
        views: !view
          ? db.views
          : swap(db.views, view, (v) => {
              const i = after === "title" ? 0 : v.shown.indexOf(after ?? "") + 1 || v.shown.length;
              return { ...v, shown: [...v.shown.slice(0, i), property.id, ...v.shown.slice(i)] };
            }),
      };
    }
    case "rename":
      return { ...db, properties: swap(db.properties, change.property, (p) => ({ ...p, name: change.name })) };
    case "drop": {
      const property = db.properties.find((p) => p.id === change.property);
      return property ? withRemoved({ ...db, properties: db.properties.filter((p) => p !== property) }, property) : db;
    }
    case "turn": {
      const { into } = change;
      const from = db.properties.find((p) => p.id === change.property);
      if (!from || db.properties.some((p) => p.id === into.id)) return db;
      const same = hasOptions(from.type) && hasOptions(into.type);
      const next = {
        ...db,
        properties: db.properties.map((p) => (p === from ? into : p)),
        views: db.views.map((v) => ({ ...inView(v, from.id, into.id), ...(v.group === from.id && canGroup(into.type) ? { group: into.id } : {}), ...(v.date === from.id && into.type === "date" ? { date: into.id } : {}) })),
        rows: db.rows.map((row) => {
          const old = row.values[from.id];
          const value = same && old !== undefined ? (into.type === "multi" ? [old].flat() : [old].flat()[0]) : valueIn(from.type === "checkbox" && old !== true ? "" : wordsOf(row, from), into);
          return value === undefined || !fits(into, value) ? row : { ...row, values: { ...row.values, [into.id]: value as Row["values"][string] } };
        }),
      };
      return withRemoved(next, from);
    }
    case "return": {
      const back = removed.properties.find((p) => p.id === change.property);
      if (!back) return db;
      const instead = db.properties.find((p) => p.id === change.instead);
      const views = db.views.map((v) => (instead ? { ...inView(v, instead.id, back.id), ...(v.group === instead.id ? { group: back.id } : {}), ...(v.date === instead.id ? { date: back.id } : {}) } : v));
      const next = {
        ...db,
        properties: instead ? db.properties.map((p) => (p === instead ? back : p)) : [...db.properties, back],
        views: views.some((v) => v.shown.includes(back.id)) ? views : views.map((v) => (v.layout === "table" ? { ...v, shown: [...v.shown, back.id] } : v)),
        removed: { ...removed, properties: removed.properties.filter((p) => p !== back) },
      };
      return instead ? withRemoved(next, instead) : next;
    }
    case "option": {
      const { option } = change;
      return {
        ...db,
        properties: swap(db.properties, change.property, (p) => {
          if (!hasOptions(p.type)) return p;
          const options = p.options ?? [];
          return options.some((o) => o.id === option.id) ? { ...p, options: swap(options, option.id, () => option) } : options.length < LIMITS.options ? { ...p, options: [...options, option] } : p;
        }),
      };
    }
    case "unoption":
      return { ...db, properties: swap(db.properties, change.property, (p) => ({ ...p, options: p.options?.filter((o) => o.id !== change.option) })) };
    case "order":
      return {
        ...db,
        properties: swap(db.properties, change.property, (p) => {
          const option = p.options?.find((o) => o.id === change.option);
          return option && change.after !== option.id ? { ...p, options: place(p.options!.filter((o) => o !== option), [option], change.after) } : p;
        }),
      };
    case "view":
      return db.views.some((v) => v.id === change.view.id) || db.views.length >= LIMITS.views ? db : { ...db, views: [...db.views, change.view] };
    case "look":
      return { ...db, views: swap(db.views, change.view, (v) => ({ ...v, ...change.change })) };
    case "unview":
      return db.views.length > 1 ? { ...db, views: db.views.filter((v) => v.id !== change.view) } : db;
  }
}
/** Keeps a property that was taken out, with its values. The oldest go for good. */
function withRemoved(db: Database, property: Property): Database {
  const removed = db.removed ?? { rows: [], properties: [] };
  const properties = [property, ...removed.properties];
  const gone = new Set(properties.slice(REMOVED.properties).map((p) => p.id));
  const without = (row: Row): Row => (Object.keys(row.values).some((id) => gone.has(id)) ? { ...row, values: Object.fromEntries(Object.entries(row.values).filter(([id]) => !gone.has(id))) } : row);
  return {
    ...db,
    ...(gone.size ? { rows: db.rows.map(without), views: db.views.map((v) => ({ ...v, shown: v.shown.filter((id) => !gone.has(id)) })) } : {}),
    removed: { rows: gone.size ? removed.rows.map(without) : removed.rows, properties: properties.slice(0, REMOVED.properties) },
  };
}

/** The database after a batch of changes. Undefined when it isn't there and the batch doesn't make it. */
export function apply(db: Database | undefined, { database: id, id: batch, at, changes }: Pick<Batch, "database" | "id" | "at" | "changes">): Database | undefined {
  if (db?.batches?.includes(batch)) return db;
  let next = db;
  const [first] = changes;
  if (!next && first.do === "create") {
    const { name, label, properties, views, rows } = first;
    next = { id, name, label, properties, views, rows: rows.map((r) => rowOf(r, at, properties)), rev: 0, createdAt: at, updatedAt: at };
  }
  if (!next) return;
  for (const change of changes) next = step(next, change, at);
  return { ...next, rev: next.rev + 1, updatedAt: at > next.updatedAt ? at : next.updatedAt, batches: [batch, ...(next.batches ?? [])].slice(0, BATCHES) };
}

/** What takes a change back, asked before it is made. Empty for what isn't undone by keys. */
export function inverse(db: Database, change: Change): Change[] {
  switch (change.do) {
    case "add":
      return [{ do: "remove", rows: change.rows.map((r) => r.id) }];
    case "set": {
      const row = db.rows.find((r) => r.id === change.row);
      if (!row) return [];
      return [{ do: "set", row: row.id, ...(change.title === undefined ? {} : { title: row.title }), ...(change.values ? { values: Object.fromEntries(Object.keys(change.values).map((id) => [id, row.values[id] ?? null])) } : {}) }];
    }
    case "move": {
      const at = db.rows.findIndex((r) => r.id === change.row);
      return at < 0 ? [] : [{ do: "move", row: change.row, after: db.rows[at - 1]?.id ?? null }];
    }
    case "drop":
      return [{ do: "return", property: change.property }];
    case "turn":
      return [{ do: "return", property: change.property, instead: change.into.id }];
    case "option": {
      const old = db.properties.find((p) => p.id === change.property)?.options?.find((o) => o.id === change.option.id);
      return [old ? { do: "option", property: change.property, option: old } : { do: "unoption", property: change.property, option: change.option.id }];
    }
    case "look": {
      const view = db.views.find((v) => v.id === change.view);
      if (!view) return [];
      const was = Object.fromEntries(Object.keys(change.change).map((key) => [key, view[key as keyof View] ?? { group: null, date: null, any: false, widths: {} }[key]]));
      return [{ do: "look", view: view.id, change: was }];
    }
    default:
      return [];
  }
}
