// Databases (cloud/NOTES.md): rows with properties, seen through views. A note
// shows one with ![[db_…]]. Each row is a note, which has a document of its own
// only once it has text; until then the row is all there is of it.
import { z } from "zod";
import { NoteId, titleLimit } from "./notes";

export const DatabaseId = z.string().regex(/^db_[0-9A-Za-z]{12}$/);
export const isDatabaseId = (id: unknown): id is string => DatabaseId.safeParse(id).success;
const PropertyId = z.string().regex(/^p_[0-9A-Za-z]{8}$/);
const OptionId = z.string().regex(/^o_[0-9A-Za-z]{8}$/);
const ViewId = z.string().regex(/^v_[0-9A-Za-z]{8}$/);
const Name = z.string().max(100);

/** More than people have, and few enough for one document. */
export const LIMITS = { rows: 5000, properties: 60, options: 300, views: 30, text: 5000, bytes: 4 * 1024 * 1024 };

/** `created` and `edited` are known of every row and never set. */
export const kinds = ["text", "number", "select", "multi", "status", "date", "checkbox", "link", "relation", "created", "edited"] as const;
export type Kind = (typeof kinds)[number];
export const colours = ["gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type Colour = (typeof colours)[number];
/** What a status means, whatever it is called. */
export const stages = ["todo", "doing", "done"] as const;
export type Stage = (typeof stages)[number];

export const Option = z.object({ id: OptionId, name: Name, color: z.enum(colours), stage: z.enum(stages).optional() });
export type Option = z.infer<typeof Option>;
export const Property = z.object({
  id: PropertyId,
  name: Name,
  type: z.enum(kinds),
  options: z.array(Option).max(LIMITS.options).optional(),
  /** Whose rows a relation leads to. */
  database: DatabaseId.optional(),
});
export type Property = z.infer<typeof Property>;

/** select, status: an option's id. multi, relation: ids. date: 2026-12-27. */
export const Value = z.union([z.string().max(LIMITS.text), z.number().finite(), z.boolean(), z.array(z.string().max(40)).max(500)]);
export type Value = z.infer<typeof Value>;
const Values = z.record(PropertyId, Value);

/** "title" is the name of a row, which every database has. */
const Field = z.union([PropertyId, z.literal("title")]);
export const tests = ["is", "not", "has", "lacks", "empty", "filled", "above", "below", "before", "after", "week", "month"] as const;
export type Test = (typeof tests)[number];
export const Filter = z.object({ field: Field, test: z.enum(tests), value: Value.optional() });
export type Filter = z.infer<typeof Filter>;
export const layouts = ["table", "board", "list", "calendar", "gallery"] as const;
export type Layout = (typeof layouts)[number];
export const View = z.object({
  id: ViewId,
  name: Name,
  layout: z.enum(layouts),
  filters: z.array(Filter).max(20),
  /** One of the filters is enough. */
  any: z.boolean().optional(),
  sorts: z.array(z.object({ field: Field, down: z.boolean().optional() })).max(5),
  /** A select, status or checkbox whose values the rows are put together by. */
  group: PropertyId.nullable().optional(),
  /** The date that a calendar goes by. */
  date: PropertyId.nullable().optional(),
  /** The properties that show, in their order. */
  shown: z.array(PropertyId).max(LIMITS.properties),
  /** Of a table's columns, in pixels. */
  widths: z.record(Field, z.number().int().min(60).max(1200)).optional(),
});
export type View = z.infer<typeof View>;

export const Row = z.object({ id: NoteId, title: z.string().max(titleLimit), values: Values, createdAt: z.string(), updatedAt: z.string() });
export type Row = z.infer<typeof Row>;

export const Database = z.object({
  id: DatabaseId,
  /** Empty when the note it is in says it. */
  name: Name,
  /** What the first column is called. */
  label: Name,
  properties: z.array(Property),
  views: z.array(View),
  rows: z.array(Row),
  /** What was taken out lately: a change made elsewhere meanwhile brings it back. */
  removed: z.object({ rows: z.array(Row), properties: z.array(Property) }).optional(),
  rev: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** The last changes that arrived, so that one sent twice counts once. */
  batches: z.array(z.string()).optional(),
});
export type Database = z.infer<typeof Database>;

const NewRow = z.object({ id: NoteId, title: z.string().max(titleLimit), values: Values });
/** What can be done. Each says little, so that changes made on two devices at once both count. */
export const Change = z.discriminatedUnion("do", [
  z.object({ do: z.literal("create"), name: Name, label: Name, properties: z.array(Property).max(LIMITS.properties), views: z.array(View).min(1).max(LIMITS.views), rows: z.array(NewRow).max(LIMITS.rows) }),
  z.object({ do: z.literal("name"), name: Name.optional(), label: Name.optional() }),
  /** `after`: a row, null for the beginning; without it, the end. */
  z.object({ do: z.literal("add"), rows: z.array(NewRow).min(1).max(LIMITS.rows), after: NoteId.nullable().optional() }),
  /** null empties a value. */
  z.object({ do: z.literal("set"), row: NoteId, title: z.string().max(titleLimit).optional(), values: z.record(PropertyId, Value.nullable()).optional() }),
  z.object({ do: z.literal("remove"), rows: z.array(NoteId).min(1).max(LIMITS.rows) }),
  z.object({ do: z.literal("move"), row: NoteId, after: NoteId.nullable() }),
  /** Shown in that view, after another property or at its end. */
  z.object({ do: z.literal("property"), property: Property, view: ViewId.optional(), after: Field.optional() }),
  z.object({ do: z.literal("rename"), property: PropertyId, name: Name }),
  z.object({ do: z.literal("drop"), property: PropertyId }),
  /** Another kind is a new property with what the old one's values become; the old one is kept with those removed. */
  z.object({ do: z.literal("turn"), property: PropertyId, into: Property }),
  /** Undoes "drop" and "turn". */
  z.object({ do: z.literal("return"), property: PropertyId, instead: PropertyId.optional() }),
  /** Adds an option or changes it. */
  z.object({ do: z.literal("option"), property: PropertyId, option: Option }),
  z.object({ do: z.literal("unoption"), property: PropertyId, option: OptionId }),
  z.object({ do: z.literal("order"), property: PropertyId, option: OptionId, after: OptionId.nullable() }),
  z.object({ do: z.literal("view"), view: View }),
  z.object({ do: z.literal("look"), view: ViewId, change: View.omit({ id: true }).partial() }),
  z.object({ do: z.literal("unview"), view: ViewId }),
]);
export type Change = z.infer<typeof Change>;
export type NewRow = z.infer<typeof NewRow>;

/** Changes that belong together, made `at`, to the version `rev` as far as the page knows. */
export const Batch = z.object({ database: DatabaseId, id: z.string().regex(/^[0-9A-Za-z]{12}$/), at: z.iso.datetime(), rev: z.number().int().nonnegative(), changes: z.array(Change).min(1).max(500) });
export type Batch = z.infer<typeof Batch>;

export const DatabaseSummary = z.object({ id: DatabaseId, name: z.string(), rows: z.number(), updatedAt: z.string() });
export type DatabaseSummary = z.infer<typeof DatabaseSummary>;
