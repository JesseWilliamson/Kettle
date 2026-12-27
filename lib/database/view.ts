// Which rows a view shows, in what order and in which groups.
import type { Database, Filter, Kind, Layout, NewRow, Option, Property, Row, Test, Value, View } from "../schema/database";
import { canGroup } from "./change";
import { newRowId, newViewId } from "./ids";
import { dayOf, hasOptions, isKnown, valueOf } from "./values";

type Known = Pick<Database, "properties" | "label">;
/** The name of a row, as a property like the others. */
export const titleOf = (db: Pick<Database, "label">) => ({ id: "title", name: db.label || "Name", type: "text" as const });
export const fieldOf = (db: Known, id: string): Property | undefined => (id === "title" ? titleOf(db) : db.properties.find((p) => p.id === id));
const read = (row: Row, property: Property): Value | undefined => (property.id === "title" ? row.title || undefined : valueOf(row, property));

export const testsOf = (type: Kind): Test[] => {
  if (type === "number") return ["is", "not", "above", "below", "filled", "empty"];
  if (type === "select" || type === "status") return ["is", "not", "filled", "empty"];
  if (type === "multi" || type === "relation") return ["has", "lacks", "filled", "empty"];
  if (type === "checkbox") return ["is"];
  if (type === "date") return ["is", "before", "after", "week", "month", "filled", "empty"];
  if (isKnown(type)) return ["is", "before", "after", "week", "month"];
  return ["has", "lacks", "is", "not", "filled", "empty"];
};
export const needsValue = (test: Test) => !["empty", "filled", "week", "month"].includes(test);
export const testName = (test: Test, type: Kind) =>
  ({ is: "is", not: "is not", has: "contains", lacks: "doesn’t contain", empty: "is empty", filled: "isn’t empty", above: "is more than", below: "is less than", before: "is before", after: "is after", week: "is this week", month: "is this month" })[test] ??
  type;

/** The Monday of a day's week. */
const monday = (day: string) => {
  const at = new Date(day + "T12:00:00");
  at.setDate(at.getDate() - ((at.getDay() + 6) % 7));
  return dayOf(at);
};
/** True for a filter that is not finished yet, too. */
export function passes(row: Row, filter: Filter, db: Known, today: string): boolean {
  const property = fieldOf(db, filter.field);
  if (!property || !testsOf(property.type).includes(filter.test)) return true;
  const value = read(row, property);
  const { test } = filter;
  if (test === "empty") return value === undefined;
  if (test === "filled") return value !== undefined;
  if (property.type === "date" || isKnown(property.type)) {
    const day = value === undefined ? undefined : isKnown(property.type) ? dayOf(value as string) : (value as string);
    if (test === "week") return !!day && monday(day) === monday(today);
    if (test === "month") return !!day && day.slice(0, 7) === today.slice(0, 7);
    if (typeof filter.value !== "string" || !filter.value) return true;
    const to = filter.value === "today" ? today : filter.value;
    return !!day && (test === "is" ? day === to : test === "before" ? day < to : day > to);
  }
  const wanted = filter.value;
  if (property.type === "checkbox") return wanted === undefined || (value === true) === (wanted === true);
  if (wanted === undefined || wanted === "" || (Array.isArray(wanted) && !wanted.length)) return true;
  if (property.type === "number") {
    if (typeof wanted !== "number") return true;
    const n = value as number | undefined;
    return test === "not" ? n !== wanted : n !== undefined && (test === "is" ? n === wanted : test === "above" ? n > wanted : n < wanted);
  }
  if (hasOptions(property.type) || property.type === "relation") {
    const any = [wanted].flat() as string[];
    // Options that are no longer there say nothing.
    const known = property.type === "relation" ? any : any.filter((id) => property.options?.some((o) => o.id === id));
    if (!known.length) return true;
    const found = ([value].flat() as string[]).some((id) => known.includes(id));
    return test === "is" || test === "has" ? found : !found;
  }
  const [text, words] = [String(value ?? "").toLowerCase(), String(wanted).trim().toLowerCase()];
  return { has: text.includes(words), lacks: !text.includes(words), is: text === words, not: text !== words }[test as "has"] ?? true;
}
export const isDone = (db: Known, { field, test, value }: Filter) => !!fieldOf(db, field) && (!needsValue(test) || (value !== undefined && value !== "" && !(Array.isArray(value) && !value.length)));

const rank = (row: Row, property: Property, nameOf: (id: string) => string | undefined): string | number | undefined => {
  const value = read(row, property);
  if (value === undefined) return property.type === "checkbox" ? 0 : undefined;
  if (property.type === "select" || property.type === "status") return property.options!.findIndex((o) => o.id === value);
  if (property.type === "multi") return Math.min(...(value as string[]).map((id) => property.options!.findIndex((o) => o.id === id)));
  if (property.type === "relation") return (value as string[]).map((id) => nameOf(id) ?? "").join(", ") || undefined;
  return typeof value === "boolean" ? 1 : (value as string | number);
};
const { compare: collate } = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
/** The rows of a view: those that pass its filters, sorted. Rows without a value come last either way. */
export function arranged(db: Pick<Database, "properties" | "rows" | "label">, view: Pick<View, "filters" | "any" | "sorts">, { today = dayOf(new Date()), nameOf = () => undefined }: { today?: string; nameOf?: (id: string) => string | undefined } = {}): Row[] {
  const filters = view.filters.filter((f) => isDone(db, f));
  const rows = db.rows.filter((row) => !filters.length || (view.any ? filters.some((f) => passes(row, f, db, today)) : filters.every((f) => passes(row, f, db, today))));
  const sorts = view.sorts.flatMap(({ field, down }) => fieldOf(db, field) ?? []).map((property, i) => ({ property, down: !!view.sorts.filter((s) => fieldOf(db, s.field))[i].down }));
  if (!sorts.length) return rows;
  const keyed = rows.map((row) => ({ row, keys: sorts.map(({ property }) => rank(row, property, nameOf)) }));
  keyed.sort((a, b) => {
    for (const [i, { down }] of sorts.entries()) {
      const [x, y] = [a.keys[i], b.keys[i]];
      if (x === y) continue;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      const by = typeof x === "number" && typeof y === "number" ? x - y : collate(String(x), String(y));
      if (by) return down ? -by : by;
    }
    return 0;
  });
  return keyed.map(({ row }) => row);
}

/** `key` is an option's id, "yes", or "" for the rows without one. */
export type Group = { key: string; option?: Option; name: string; rows: Row[] };
export const groupBy = (db: Known, view: Pick<View, "group">): Property | undefined => {
  const property = db.properties.find((p) => p.id === view.group);
  return property && canGroup(property.type) ? property : undefined;
};
export function grouped(rows: Row[], property: Property): Group[] {
  const by = new Map<string, Row[]>();
  for (const row of rows) {
    const value = valueOf(row, property);
    const key = value === undefined ? "" : value === true ? "yes" : (value as string);
    by.set(key, [...(by.get(key) ?? []), row]);
  }
  const of = (key: string, name: string, option?: Option): Group => ({ key, name, option, rows: by.get(key) ?? [] });
  if (property.type === "checkbox") return [of("", "Not " + (property.name || "done").toLowerCase()), of("yes", property.name || "Done")];
  const none = of("", "No " + (property.name || "value").toLowerCase());
  const options = (property.options ?? []).map((o) => of(o.id, o.name, o));
  // A status nearly always has one.
  return property.type === "status" ? [...(none.rows.length ? [none] : []), ...options] : [none, ...options];
}
/** What a row must have to be in a group. */
export const valueFor = (property: Property, key: string): Value | null => (property.type === "checkbox" ? (key ? true : null) : key || null);

/** A new row that a view shows: with what its filters ask for. */
export function rowFor(db: Known, view: Pick<View, "filters" | "any">, values: Record<string, Value | null> = {}, today = dayOf(new Date())): NewRow {
  const made: NewRow = { id: newRowId(), title: "", values: {} };
  for (const { field, test, value } of view.any ? [] : view.filters) {
    const property = db.properties.find((p) => p.id === field);
    if (!property || value === undefined) continue;
    const [first] = [value].flat();
    if (property.type === "date" && test === "is" && typeof value === "string" && value) made.values[field] = value === "today" ? today : value;
    else if (property.type === "checkbox" && value === true) made.values[field] = true;
    else if ((property.type === "select" || property.type === "status") && test === "is" && property.options?.some((o) => o.id === first)) made.values[field] = first;
    else if ((property.type === "multi" || property.type === "relation") && test === "has" && typeof first === "string" && first) made.values[field] = [first];
  }
  const status = db.properties.filter((p) => p.type === "status" && p.options?.length && !(p.id in made.values) && !(p.id in values));
  for (const p of status) made.values[p.id] = (p.options!.find((o) => o.stage === "todo") ?? p.options![0]).id;
  for (const [id, value] of Object.entries(values)) if (value === null) delete made.values[id];
    else made.values[id] = value;
  return made;
}

export const layoutName: Record<Layout, string> = { table: "Table", board: "Board", list: "List", calendar: "Calendar", gallery: "Gallery" };
/** A view with what fits the database. */
export function viewFor(db: Pick<Database, "properties">, layout: Layout): View {
  const group = layout === "board" ? (db.properties.find((p) => p.type === "status") ?? db.properties.find((p) => canGroup(p.type))) : undefined;
  const date = layout === "calendar" ? db.properties.find((p) => p.type === "date") : undefined;
  const others = db.properties.filter((p) => p !== group && p !== date && !isKnown(p.type)).map((p) => p.id);
  return {
    id: newViewId(), name: layoutName[layout], layout, filters: [], sorts: [],
    ...(group ? { group: group.id } : {}),
    ...(date ? { date: date.id } : {}),
    shown: layout === "table" ? db.properties.map((p) => p.id) : others.slice(0, layout === "calendar" ? 0 : 3),
  };
}

/** The days of a month's page, whole weeks from Monday. */
export function pageOf(month: string): string[] {
  const at = new Date(monday(month + "-01") + "T12:00:00");
  const days: string[] = [];
  do {
    days.push(dayOf(at));
    at.setDate(at.getDate() + 1);
  } while (days.length % 7 || dayOf(at).slice(0, 7) <= month);
  return days;
}
export const monthAfter = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const at = y * 12 + m - 1 + by;
  return `${String(Math.floor(at / 12)).padStart(4, "0")}-${String((at % 12) + 1).padStart(2, "0")}`;
};
