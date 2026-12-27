// What a value says, and what words say as a value.
import type { Colour, Database, Kind, Option, Property, Row, Value } from "../schema/database";
import { newOptionId } from "./ids";

export const isDate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/.test(s);
/** A day in the time zone of whoever looks. */
export const dayOf = (at: Date | string) => {
  const d = new Date(at);
  return `${String(d.getFullYear()).padStart(4, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const hasOptions = (type: Kind) => type === "select" || type === "multi" || type === "status";
export const isList = (type: Kind) => type === "multi" || type === "relation";
/** Of every row, and set by nobody. */
export const isKnown = (type: Kind) => type === "created" || type === "edited";

/** Whether a value is of the kind a property has. */
export function fits({ type }: Pick<Property, "type">, value: unknown): boolean {
  switch (type) {
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "checkbox":
      return typeof value === "boolean";
    case "date":
      return isDate(value);
    case "select":
    case "status":
      return typeof value === "string" && value.startsWith("o_");
    case "multi":
    case "relation":
      return Array.isArray(value) && value.every((v) => typeof v === "string");
    case "created":
    case "edited":
      return false;
    default:
      return typeof value === "string";
  }
}
/** What a row has there, without what is empty or no longer an option. */
export function valueOf(row: Row, property: Property): Value | undefined {
  if (property.type === "created") return row.createdAt;
  if (property.type === "edited") return row.updatedAt;
  const value = row.values[property.id];
  if (value === undefined || !fits(property, value)) return undefined;
  if (property.type === "multi") {
    const known = (value as string[]).filter((id) => property.options?.some((o) => o.id === id));
    return known.length ? known : undefined;
  }
  if (hasOptions(property.type)) return property.options?.some((o) => o.id === value) ? value : undefined;
  if (Array.isArray(value)) return value.length ? value : undefined;
  return value === "" || value === false ? undefined : value;
}
export const optionsOf = (row: Row, property: Property): Option[] => {
  const value = valueOf(row, property);
  return ([value].flat() as string[]).flatMap((id) => property.options?.find((o) => o.id === id) ?? []);
};

/** As plain words, for CSV, the teacher and another kind of property. `nameOf` knows the rows that relations lead to. */
export function wordsOf(row: Row, property: Property, nameOf: (id: string) => string | undefined = () => undefined): string {
  const value = valueOf(row, property);
  if (value === undefined) return property.type === "checkbox" ? "No" : "";
  if (hasOptions(property.type)) return optionsOf(row, property).map((o) => o.name).join(", ");
  if (property.type === "relation") return (value as string[]).map((id) => nameOf(id) ?? "").filter(Boolean).join(", ");
  if (property.type === "checkbox") return "Yes";
  if (isKnown(property.type)) return String(value).slice(0, 16).replace("T", " ");
  return String(value);
}

const YES = /^(?:yes|true|x|\[x\]|✓|✔|✅|☑)$/i;
const NO = /^(?:no|false|\[ ?\]|✗|☐)$/i;
export const numberIn = (text: string): number | undefined => {
  const t = text.replace(/[\s  '’_]/g, "").replace(/^[€$£¥]|[€$£¥%]$/g, "").replace("−", "-");
  // 1,234.5 and 1.234,5 are clear; 1,234 is taken for a thousand and 1,5 for a fraction.
  const plain = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replaceAll(",", "") : /^[+-]?\d{1,3}(\.\d{3})+,\d+$/.test(t) ? t.replaceAll(".", "").replace(",", ".") : /^[+-]?\d+,\d+$/.test(t) ? t.replace(",", ".") : t;
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(plain) && Number.isFinite(Number(plain)) ? Number(plain) : undefined;
};
export const dateIn = (text: string): string | undefined => {
  const t = text.trim();
  const made = (y: number, m: number, d: number) => {
    const at = new Date(Date.UTC(y, m - 1, d));
    return at.getUTCMonth() === m - 1 && at.getUTCDate() === d && y > 0 ? at.toISOString().slice(0, 10) : undefined;
  };
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(t);
  if (m) return made(+m[1], +m[2], +m[3]);
  // 3/4/2026 can be March or April, so only days that are clear count. With dots the day is first.
  if ((m = /^(\d{1,2})([./])(\d{1,2})[./](\d{4})$/.exec(t))) return m[2] === "." || +m[1] > 12 ? made(+m[4], +m[3], +m[1]) : +m[3] > 12 ? made(+m[4], +m[1], +m[3]) : undefined;
  if (!/\p{L}{3}/u.test(t) || !/\d{4}/.test(t) || !/^[\p{L}\d\s,.:]+$/u.test(t)) return;
  const at = new Date(t);
  return Number.isNaN(at.getTime()) ? undefined : dayOf(at);
};
const isLink = (text: string) => /^(?:https?:\/\/|mailto:)\S+$/i.test(text.trim());
/** The parts of a list that is written in one line. */
export const partsIn = (text: string) => [...new Set(text.split(/[,;\n]/).map((p) => p.trim().slice(0, 100)).filter(Boolean))];
const optionIn = (options: Option[] | undefined, name: string) => options?.find((o) => o.name.toLowerCase() === name.trim().slice(0, 100).toLowerCase())?.id;
/** What words are for a property; undefined when they say nothing there. `find` knows the rows that relations can lead to. */
export function valueIn(text: string, property: Property, find: (name: string) => string | undefined = () => undefined): Value | undefined {
  const t = text.trim();
  if (!t) return;
  switch (property.type) {
    case "number":
      return numberIn(t);
    case "checkbox":
      return YES.test(t) ? true : undefined;
    case "date":
      return dateIn(t);
    case "select":
    case "status":
      return optionIn(property.options, t);
    case "multi": {
      const all = partsIn(t).flatMap((name) => optionIn(property.options, name) ?? []);
      return all.length ? all : undefined;
    }
    case "relation": {
      const all = partsIn(t).flatMap((name) => find(name) ?? []);
      return all.length ? all : undefined;
    }
    case "created":
    case "edited":
      return;
    default:
      return t.slice(0, 5000);
  }
}

const order: Colour[] = ["blue", "green", "orange", "purple", "yellow", "pink", "red", "brown", "gray"];
export const nextColour = (options: Option[] = []): Colour => order.find((c) => !options.some((o) => o.color === c)) ?? order[options.length % order.length];
/** New options for names that aren't there yet. */
export function optionsFor(names: string[], known: Option[] = []): Option[] {
  const made: Option[] = [];
  for (const name of names) if (name.trim() && !optionIn([...known, ...made], name)) made.push({ id: newOptionId(), name: name.trim().slice(0, 100), color: nextColour([...known, ...made]) });
  return made;
}
export const stagesNow = (): Option[] => [
  { id: newOptionId(), name: "Not started", color: "gray", stage: "todo" },
  { id: newOptionId(), name: "In progress", color: "blue", stage: "doing" },
  { id: newOptionId(), name: "Done", color: "green", stage: "done" },
];
/** A property of another kind, with the options that the values of this one ask for. */
export function turned(db: Pick<Database, "rows">, from: Property, type: Kind, id: string): Property {
  const into: Property = { id, name: from.name, type };
  if (!hasOptions(type)) return into;
  if (hasOptions(from.type) && from.options) return { ...into, options: type === "status" ? from.options.map((o) => ({ ...o, stage: o.stage ?? "todo" })) : from.options };
  if (type === "status") return { ...into, options: stagesNow() };
  const words = db.rows.map((r) => (from.type === "checkbox" ? "" : wordsOf(r, from))).filter(Boolean);
  return { ...into, options: optionsFor(type === "multi" ? words.flatMap(partsIn) : words).slice(0, 300) };
}

/** What kind of values a column of words has. */
export function guess(name: string, column: string[], id: string): Property {
  const words = column.map((c) => c.trim()).filter(Boolean);
  const all = (test: (w: string) => unknown) => words.length > 0 && words.every((w) => test(w));
  const of = (type: Kind, options?: Option[]): Property => ({ id, name: name.trim().slice(0, 100), type, ...(options ? { options } : {}) });
  if (all((w) => YES.test(w) || NO.test(w))) return of("checkbox");
  if (all((w) => numberIn(w) !== undefined)) return of("number");
  if (all((w) => dateIn(w))) return of("date");
  if (all(isLink)) return of("link");
  const short = all((w) => w.length <= 40 && !/[$`*[\]\n]/.test(w));
  const distinct = new Set(words.map((w) => w.toLowerCase()));
  // A few words that come up again and again.
  if (short && words.length >= 3 && distinct.size <= Math.min(20, words.length / 2 + 0.5)) return of("select", optionsFor(words));
  const parts = words.flatMap(partsIn);
  const different = new Set(parts.map((p) => p.toLowerCase()));
  if (parts.length > words.length && parts.length >= 4 && all((w) => partsIn(w).every((p) => p.length <= 30 && !/[$`*[\]]/.test(p))) && different.size <= Math.min(40, parts.length / 1.5)) return of("multi", optionsFor(parts));
  return of("text");
}
