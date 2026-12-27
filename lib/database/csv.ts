// Tables of words: CSV files, cells from a spreadsheet, a table in a note.
import { LIMITS, type Change, type Database, type NewRow, type Property } from "../schema/database";
import { newPropertyId, newRowId } from "./ids";
import { fieldOf, viewFor } from "./view";
import { guess, hasOptions, isKnown, optionsFor, partsIn, valueIn, wordsOf } from "./values";

/** Rows of cells. Commas, semicolons or tabs part them, whichever the first line has most of. */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  const first = t.slice(0, 5000).replace(/"(?:[^"]|"")*"/g, "").split("\n")[0];
  const by = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (t[i + 1] === '"') (cell += '"'), i++;
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === by || c === "\n") {
      rows.at(-1)!.push(cell);
      cell = "";
      if (c === "\n") rows.push([]);
    } else cell += c;
  }
  rows.at(-1)!.push(cell);
  return rows.filter((r) => r.some((c) => c.trim()));
}
/** A cell that begins like a formula gets a ' in front, because a spreadsheet would run it. */
export const writeCsv = (rows: string[][]) =>
  rows.map((r) => r.map((c) => { const safe = /^[=+\-@\t]/.test(c) && !/^[+-]?[\d.,]+$/.test(c) ? "'" + c : c; return /[",;\n\t]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe; }).join(",")).join("\r\n") + "\r\n";

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const cut = (cells: string[][]) => cells.slice(0, LIMITS.rows + 1).map((r) => r.slice(0, LIMITS.properties + 1));
/** A database of a table whose first row has the names, and whose first column names the rows. */
export function databaseOf(cells: string[][], name = "", header = true): Extract<Change, { do: "create" }> {
  const all = cut(cells);
  const [head, body] = header ? [all[0] ?? [], all.slice(1)] : [[], all];
  const width = Math.max(1, ...all.map((r) => r.length));
  const properties = Array.from({ length: width - 1 }, (_, i) => guess(head[i + 1]?.trim() || "Column " + (i + 2), body.map((r) => r[i + 1] ?? ""), newPropertyId()));
  return { do: "create", name: name.slice(0, 100), label: head[0]?.trim().slice(0, 100) || "Name", properties, views: [viewFor({ properties }, "table")], rows: body.map((r) => rowOf(r, [undefined, ...properties])) };
}
function rowOf(cells: string[], columns: (Property | undefined | null)[]): NewRow {
  const row: NewRow = { id: newRowId(), title: "", values: {} };
  columns.forEach((property, i) => {
    const text = (cells[i] ?? "").trim();
    if (property === undefined) row.title = text.replace(/\s+/g, " ").slice(0, 200);
    else if (property) {
      const value = valueIn(text, property);
      if (value !== undefined) row.values[property.id] = value;
    }
  });
  return row;
}
/** What puts a table's rows into a database that is there: by the names of its columns, with new ones for the others. */
export function intoDatabase(db: Database, cells: string[][], view?: string): Change[] {
  const [head = [], ...body] = cut(cells);
  const named = head.findIndex((h) => same(h, db.label || "Name"));
  const title = named < 0 ? 0 : named;
  const changes: Change[] = [];
  const columns = head.map((name, i): Property | undefined | null => {
    if (i === title) return undefined;
    const known = db.properties.find((p) => same(p.name, name));
    const words = body.map((r) => r[i] ?? "");
    if (!known) {
      const property = guess(name || "Column " + (i + 1), words, newPropertyId());
      changes.push({ do: "property", property, ...(view ? { view } : {}) });
      return property;
    }
    if (isKnown(known.type)) return null;
    if (!hasOptions(known.type)) return known;
    const more = optionsFor(known.type === "multi" ? words.flatMap(partsIn) : words, known.options).slice(0, LIMITS.options - (known.options?.length ?? 0));
    changes.push(...more.map((option): Change => ({ do: "option", property: known.id, option: known.type === "status" ? { ...option, stage: "todo" } : option })));
    return { ...known, options: [...(known.options ?? []), ...more] };
  });
  const rows = body.map((r) => rowOf(r, columns));
  // An answer has room for so many changes at once; rows go in parts.
  for (let i = 0; i < rows.length; i += 1000) changes.push({ do: "add", rows: rows.slice(i, i + 1000) });
  return changes;
}
/** Rows as a table of words, with the names of the columns first. */
export function cellsOf(db: Database, rows: Database["rows"], fields: string[], nameOf?: (id: string) => string | undefined): string[][] {
  const columns = fields.flatMap((id) => fieldOf(db, id) ?? []);
  return [columns.map((c) => c.name), ...rows.map((row) => columns.map((c) => (c.id === "title" ? row.title : wordsOf(row, c, nameOf))))];
}
/** A database for reading: its rows as a Markdown table. */
export function tableText(db: Database, nameOf?: (id: string) => string | undefined): string {
  const cell = (words: string) => words.replace(/\s*\n\s*/g, " ").replaceAll("|", "\\|") || " ";
  const [head, ...rows] = cellsOf(db, db.rows, ["title", ...db.properties.map((p) => p.id)], nameOf);
  const line = (cells: string[]) => "| " + cells.map(cell).join(" | ") + " |";
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join("\n");
}
