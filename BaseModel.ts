import {
  compile,
  compare,
  Ref,
  VaultFile,
  renderValue,
  Tag,
  truthy,
  type Lookup,
} from "./BaseExpressions";
export { compile, Ref, VaultFile } from "./BaseExpressions";
import { parseDocument, isMap, isSeq, isScalar, visit } from "yaml";
import { type Vault, folder, title, links, resolve } from "./vault";
type Data = Record<string, any>;
const isObj = (x: any): x is Data =>
  x !== null && typeof x === "object" && !Array.isArray(x);
export function readYaml(text: string) {
  const doc = parseDocument(text, { uniqueKeys: true });
  if (doc.errors.length || doc.warnings.length)
    throw Error((doc.errors[0] || doc.warnings[0]).message);
  if (doc.contents !== null && !isMap(doc.contents))
    throw Error("Expected a YAML mapping");
  visit(doc, {
    Alias() {
      throw Error("YAML aliases require direct source editing.");
    },
  });
  return doc;
}
export function parseConfig(s: string) {
  const d = readYaml(s);
  const obj = d.toJS({ maxAliasCount: 30 }) || {};
  if (
    !Array.isArray(obj.views) ||
    !obj.views.length ||
    obj.views.some(
      (v: any) =>
        !isObj(v) ||
        (v.order !== undefined &&
          (!Array.isArray(v.order) ||
            v.order.some((c: any) => typeof c !== "string"))) ||
        typeof v.type !== "string" ||
        (v.name !== undefined && typeof v.name !== "string"),
    )
  )
    throw Error("Include at least one named view with a view type.");
  return obj;
}
export function appendView(s: string, name: string, source?: Data) {
  const doc = readYaml(s);
  doc.addIn(
    ["views"],
    doc.createNode({ ...source, type: source?.type || "table", name }),
  );
  const text = doc
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/g, s.includes("\r\n") ? "\r\n" : "\n");
  parseConfig(text);
  return text;
}
export function configure(s: string, i: number, changes: Data) {
  const doc = readYaml(s);
  for (const [key, value] of Object.entries(changes)) {
    const path = ["views", i, key];
    if (value === undefined) doc.deleteIn(path);
    else doc.setIn(path, value);
  }
  const text = doc
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/g, s.includes("\r\n") ? "\r\n" : "\n");
  parseConfig(text);
  return text;
}
function splitYaml(src: string) {
  const bom = src.startsWith("\ufeff") ? "\ufeff" : "";
  const rest = src.slice(bom.length);
  const newline = src.includes("\r\n") ? "\r\n" : "\n";
  const mark = rest.match(/^---[ \t]*\r?\n/);
  if (!mark)
    return {
      head: bom + "---" + newline,
      yaml: "",
      tail: "---" + newline + rest,
      newline,
    };
  const end = rest.slice(mark[0].length).match(/^---[ \t]*(?:\r?\n|$)/m);
  if (!end) throw Error("Unclosed YAML frontmatter");
  const pos = mark[0].length + end.index!;
  return {
    head: bom + mark[0],
    yaml: rest.slice(mark[0].length, pos),
    tail: rest.slice(pos),
    newline,
  };
}
function getMeta(src: string) {
  const { yaml } = splitYaml(src);
  return yaml ? readYaml(yaml).toJS({ maxAliasCount: 30 }) || {} : {};
}
export const show = renderValue;
export function editCell(
  src: string,
  key: string,
  value: string,
  list = false,
) {
  if (!key.trim() || /[\r\n]/.test(key)) throw Error("Invalid property name");
  const { head, yaml, tail, newline } = splitYaml(src);
  const doc = readYaml(yaml);
  const old = doc.get(key, true) as import("yaml").Node | undefined;
  const current = doc.toJS({ maxAliasCount: 30 }) || {};
  if (doc.contents && isMap(doc.contents) && doc.contents.flow)
    throw Error("Edit flow mappings directly in source mode.");
  let raw: string;
  if (list || isSeq(old) || (!old && key === "tags")) {
    if (
      old &&
      !(
        list &&
        isScalar(old) &&
        !old.anchor &&
        !old.tag &&
        (old.value == null ||
          (typeof old.value === "string" && !old.value.includes("\n")))
      ) &&
      (!isSeq(old) ||
        old.anchor ||
        old.tag ||
        old.items.some(
          (x) =>
            !isScalar(x) ||
            typeof x.value !== "string" ||
            x.anchor ||
            x.tag ||
            x.value.includes(","),
        ))
    )
      throw Error("Edit complex lists directly in source mode.");
    raw = JSON.stringify(
      value
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean),
    );
  } else {
    if (
      old &&
      (!isScalar(old) ||
        old.anchor ||
        old.tag ||
        (typeof old.value === "string" && /[\r\n]/.test(old.value)) ||
        ["BLOCK_FOLDED", "BLOCK_LITERAL"].includes(old.type || ""))
    )
      throw Error("Edit structured fields directly in source mode.");
    const type = typeof current[key];
    if (type === "number") {
      if (
        !value.trim() ||
        !Number.isFinite(Number(value)) ||
        (Number.isInteger(Number(value)) &&
          !Number.isSafeInteger(Number(value)))
      )
        throw Error("Enter a valid number.");
      raw = String(Number(value));
    } else if (type === "boolean") {
      if (!/^(true|false)$/i.test(value)) throw Error("Enter true or false.");
      raw = value.toLowerCase();
    } else raw = JSON.stringify(value);
  }
  // Edit just the source range of the scalar or simple list. Other YAML, including comments, stays byte-for-byte unchanged.
  let updated: string;
  if (old && old.range) {
    const [a, b] = old.range;
    const span = yaml.slice(a, b);
    if (
      (isSeq(old) && span.includes("#")) ||
      (!isSeq(old) && span.includes("\n"))
    )
      throw Error(
        "Edit annotated or multiline values directly in source mode.",
      );
    updated =
      yaml.slice(0, a) +
      (a && yaml[a - 1] === ":" ? " " : "") +
      raw +
      (span.endsWith("\n") ? newline : "") +
      yaml.slice(b);
  } else updated = yaml + JSON.stringify(key) + ": " + raw + newline;
  const result = head + updated + tail;
  const after = getMeta(result);
  if (
    !Object.hasOwn(after, key) ||
    JSON.stringify(after[key]) !== JSON.stringify(JSON.parse(raw)) ||
    Object.keys(current).some(
      (k) =>
        k !== key && JSON.stringify(current[k]) !== JSON.stringify(after[k]),
    )
  )
    throw Error(
      "This edit would change another property. Edit the note directly.",
    );
  return result;
}
export function setGroup(src: string, key: string, value: unknown) {
  const { head, yaml, tail, newline } = splitYaml(src);
  const doc = readYaml(yaml),
    before = doc.toJS() || {};
  if (
    !key ||
    /[\r\n]/.test(key) ||
    (!["string", "number", "boolean"].includes(typeof value) && value != null)
  )
    throw Error("Choose a plain property to move cards.");
  const old = doc.get(key, true) as import("yaml").Node | undefined;
  if (
    (doc.contents && isMap(doc.contents) && doc.contents.flow) ||
    (old &&
      (!isScalar(old) ||
        old.tag ||
        old.anchor ||
        !old.range ||
        yaml.slice(old.range[0], old.range[1]).includes("\n")))
  )
    throw Error("This grouping property must be edited in source mode.");
  const raw = JSON.stringify(value ?? null);
  const updated = old?.range
    ? yaml.slice(0, old.range[0]) +
      (yaml[old.range[0] - 1] === ":" ? " " : "") +
      raw +
      yaml.slice(old.range[1])
    : yaml + JSON.stringify(key) + ": " + raw + newline;
  const result = head + updated + tail,
    after = getMeta(result);
  if (
    after[key] !== value ||
    Object.keys(before).some(
      (k) =>
        k !== key && JSON.stringify(before[k]) !== JSON.stringify(after[k]),
    )
  )
    throw Error("Cannot safely update this group");
  return result;
}
export type Entry = { path: string; note: Data; file: Data; issue?: string };
export function rowsFor(
  v: Vault,
  attachments: string[] = [],
  created: Record<string, number> = {},
  modified: Record<string, number> = {},
): Entry[] {
  const entries: Entry[] = [...Object.keys(v), ...attachments].map((path) => {
    const md = /\.md$/i.test(path),
      src = v[path] ?? "";
    let note: Data = {},
      issue: string | undefined;
    if (md) {
      try {
        note = getMeta(src);
      } catch {
        issue = "Invalid YAML • open the note to repair it";
      }
    }
    const tags = [
      ...new Set(
        [
          ...[note.tags || []].flat().filter((t) => typeof t === "string"),
          ...(md ? src.match(/(?:^|\s)#[\p{L}\d_/-]+/gu) || [] : []),
        ].map((t) => t.trim().replace(/^#/, "")),
      ),
    ];
    return {
      path,
      note,
      issue,
      file: new VaultFile({
        name: title(path),
        basename: path
          .split("/")
          .at(-1)!
          .replace(/\.[^/.]+$/, ""),
        ctime: created[path] ? new Date(created[path]) : null,
        mtime: modified[path] ? new Date(modified[path]) : null,
        properties: note,
        backlinks: [],
        embeds: md
          ? [...src.matchAll(/!\[\[([^|\]#]+)/g)].map(
              (m) => new Ref(resolve(v, m[1], path) || m[1], m[1]),
            )
          : [],
        path,
        folder: folder(path).replace(/\/$/, ""),
        ext: path.split(".").at(-1),
        tags: tags.filter(Boolean).map((t) => new Tag(t)),
        links: md
          ? links(src).map((t) => new Ref(resolve(v, t, path) || t, title(t)))
          : [],
        size: Object.hasOwn(v, path)
          ? new TextEncoder().encode(src).length
          : null,
      }),
    };
  });
  const files = new Map(entries.map((r) => [r.path, r.file]));
  for (const r of entries) {
    const refs = new Set<string>(r.file.links.map((x: Ref) => x.path));
    for (const dest of refs)
      files.get(dest)?.backlinks.push(new Ref(r.path, r.file.name));
  }
  return entries;
}
export const canonical = (s: string) =>
  /^(note|file|formula)\./.test(s) ? s : "note." + s;
type Evaluate = (l: Lookup) => any;
export function patch(
  s: string,
  ops: { path: (string | number)[]; value?: unknown }[],
) {
  const doc = readYaml(s);
  for (const { path, value } of ops) {
    if (value === undefined) doc.deleteIn(path);
    else doc.setIn(path, doc.createNode(value));
  }
  const out = doc
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/g, s.includes("\r\n") ? "\r\n" : "\n");
  parseConfig(out);
  return out;
}
export function shiftView(s: string, index: number, by: number) {
  const doc = readYaml(s);
  const list = doc.get("views", true);
  if (!isSeq(list) || !list.items[index] || !list.items[index + by])
    throw Error("Cannot reorder this view");
  const [item] = list.items.splice(index, 1);
  list.items.splice(index + by, 0, item);
  const out = doc
    .toString({ lineWidth: 0 })
    .replace(/\r?\n/g, s.includes("\r\n") ? "\r\n" : "\n");
  parseConfig(out);
  return out;
}
export function configName(c: string) {
  return c.startsWith("note.") ? c.slice(5) : c;
}
export function expressionName(c: string) {
  const root = c.split(".")[0],
    name = c.slice(root.length + 1);
  return /^[a-zA-Z_][a-zA-Z_0-9]*$/.test(name)
    ? c
    : root + "[" + JSON.stringify(name) + "]";
}
export function predicate(rule: any, depth = 0): Evaluate {
  if (depth > 24) throw Error("Too many nested filters");
  if (rule == null) return () => true;
  if (typeof rule === "string") {
    const run = compile(rule);
    return (l) => truthy(run(l));
  }
  if (!isObj(rule)) throw Error("Invalid filter");
  if (Object.keys(rule).length !== 1)
    throw Error("Use one logical operator per filter group");
  const kind = Object.keys(rule)[0];
  if (!["and", "or", "not"].includes(kind) || !Array.isArray(rule[kind]))
    throw Error("Expected an and, or or not filter list");
  const parts: Evaluate[] = rule[kind].map((r: any) => predicate(r, depth + 1));
  return (l) =>
    kind === "and"
      ? parts.every((f) => f(l))
      : kind === "or"
        ? parts.some((f) => f(l))
        : !parts.some((f) => f(l));
}
export function project(
  entries: Entry[],
  cfg: Data,
  view: Data,
  query: string,
  v: Vault,
  path = "",
  columns: string[] = [],
) {
  const files = new Map(entries.map((r) => [r.path, r.file]));
  const current =
    files.get(path) ||
    new VaultFile({
      path,
      folder: folder(path).replace(/\/$/, ""),
      name: title(path),
    });
  const filters = [predicate(cfg.filters), predicate(view.filters)];
  const formulas = new Map(
    Object.entries(cfg.formulas || {}).map(([k, x]) => [k, compile(String(x))]),
  );
  const rows = entries
    .map((r) => {
      const memo = new Map<string, any>(),
        stack = new Set<string>();
      const get: Lookup = (key: string) => {
        if (key.startsWith("@file:")) {
          const name = key.slice(6);
          return (
            files.get(name) || files.get(resolve(v, name, r.path) || "") || null
          );
        }
        if (key === "this") return current;
        if (key === "note") return r.note;
        if (key === "file" || key === "file.file") return r.file;
        const prop = canonical(key),
          dot = prop.indexOf("."),
          prefix = prop.slice(0, dot),
          name = prop.slice(dot + 1);
        if (prefix === "formula") {
          if (memo.has(name)) return memo.get(name);
          if (stack.has(name)) throw Error("Circular formula " + name);
          if (stack.size > 32) throw Error("Too many formula references");
          if (!formulas.has(name)) throw Error("Unknown formula " + name);
          stack.add(name);
          let val;
          try {
            val = formulas.get(name)!(get);
          } finally {
            stack.delete(name);
          }
          memo.set(name, val);
          return val;
        }
        const record = prefix === "file" ? r.file : r.note;
        if (prefix === "file" && !Object.hasOwn(record, name))
          throw Error("Unsupported file property " + name);
        if (!Object.hasOwn(record, name)) return null;
        const value = record[name];
        if (prefix !== "note") return value;
        function ref(vv: any) {
          if (typeof vv !== "string") return vv;
          const m = vv.match(/^\[\[([^\]|]+)(?:\|([^\]]+))?\]\]$/);
          return m
            ? new Ref(resolve(v, m[1], r.path) || m[1], m[2] || title(m[1]))
            : vv;
        }
        return Array.isArray(value) ? value.map(ref) : ref(value);
      };
      return { ...r, get };
    })
    .filter((r) => filters.every((f) => f(r.get)))
    .filter(
      (r) =>
        !query ||
        (columns.length ? columns : ["file.name"]).some((c) =>
          show(r.get(c)).toLowerCase().includes(query.toLowerCase()),
        ),
    );
  const group = view.groupBy?.property,
    order = view.groupOrder;
  const sorted = [
    ...(group ? [view.groupBy] : []),
    ...[view.sort || []].flat(),
    { property: "file.name" },
  ];
  rows.sort((a, b) => {
    for (const { property, direction } of sorted) {
      const av = a.get(property),
        bv = b.get(property);
      const delta =
        group === property && Array.isArray(order)
          ? order.indexOf(av) - order.indexOf(bv)
          : compare(av, bv) * (direction === "DESC" ? -1 : 1);
      if (delta) return delta;
    }
    return 0;
  });
  return rows
    .filter(
      (r) => !group || !Array.isArray(order) || order.includes(r.get(group)),
    )
    .slice(0, view.limit ?? rows.length);
}
export function aggregate(name: string, arr: any[], custom?: Data) {
  if (custom && Object.hasOwn(custom, name)) {
    try {
      return compile(String(custom[name]))((k) =>
        k === "values" ? arr : null,
      );
    } catch {
      return "Invalid summary";
    }
  }
  const filled = arr.filter((x) => show(x) !== "");
  const nums = filled
      .filter((x) => typeof x === "number")
      .sort((a, b) => a - b),
    sum = nums.reduce((a, b) => a + b, 0);
  switch (name.toLowerCase()) {
    case "filled":
      return filled.length;
    case "empty":
      return arr.length - filled.length;
    case "unique":
      return new Set(filled.map(show)).size;
    case "checked":
      return filled.filter((x) => x === true).length;
    case "unchecked":
      return filled.filter((x) => x === false).length;
    case "sum":
      return sum;
    case "min":
      return nums[0];
    case "max":
      return nums.at(-1);
    case "average":
      return nums.length ? +(sum / nums.length).toFixed(3) : "";
    case "range":
      return nums.length ? nums.at(-1)! - nums[0] : "";
    case "stddev": {
      if (!nums.length) return "";
      const avg = sum / nums.length;
      return +Math.sqrt(
        nums.reduce((s, n) => s + (n - avg) ** 2, 0) / nums.length,
      ).toFixed(3);
    }
    case "median":
      return nums.length
        ? (nums[Math.floor((nums.length - 1) / 2)] +
            nums[Math.floor(nums.length / 2)]) /
            2
        : "";
    case "earliest":
      return filled.slice().sort(compare)[0];
    case "latest":
      return filled.slice().sort(compare).at(-1);
    default:
      return "Unsupported summary";
  }
}

// A Base can prescribe how to write a field even when no row has a value yet.
export const fieldKinds = [
  "Automatic",
  "Text",
  "Number",
  "Checkbox",
  "Date",
  "URL",
  "Status",
  "Select",
  "Multi-select",
  "Relation",
] as const;
export type FieldKind = (typeof fieldKinds)[number];
export const defaults = ["To do", "In progress", "Done"];
export function fieldSpec(cfg: Data, c: string) {
  const key = Object.hasOwn(cfg.properties || {}, configName(c))
    ? configName(c)
    : c;
  const meta = cfg.properties?.[key];
  const kind: FieldKind =
    c.startsWith("note.") && fieldKinds.includes(meta?.kettleType)
      ? meta.kettleType
      : "Automatic";
  const options: string[] = Array.isArray(meta?.kettleOptions)
    ? meta.kettleOptions.filter(
        (x: unknown) => typeof x === "string" && x.trim(),
      )
    : [];
  return {
    key,
    kind,
    options: kind === "Status" && !options.length ? defaults : options,
  };
}
export function writeField(
  src: string,
  c: string,
  value: string,
  cfg: Data,
  v: Vault,
) {
  const { kind, options } = fieldSpec(cfg, c),
    key = configName(c);
  if (kind === "Automatic") return editCell(src, key, value);
  if (kind === "Multi-select") {
    const items = [
      ...new Set(
        value
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      ),
    ];
    if (items.some((x) => !options.includes(x)))
      throw Error("Choose a configured option.");
    return editCell(src, key, items.join(", "), true);
  }
  if (!value) return setGroup(src, key, null);
  switch (kind) {
    case "Number": {
      const n = Number(value);
      if (
        !value.trim() ||
        !Number.isFinite(n) ||
        (Number.isInteger(n) && !Number.isSafeInteger(n))
      )
        throw Error("Enter a valid number.");
      return setGroup(src, key, n);
    }
    case "Checkbox":
      if (!/^(true|false)$/i.test(value)) throw Error("Enter true or false.");
      return setGroup(src, key, value.toLowerCase() === "true");
    case "Date":
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value
      )
        throw Error("Use a valid YYYY-MM-DD date.");
      break;
    case "URL":
      if (!/^https?:\/\//i.test(value) || !URL.canParse(value))
        throw Error("Enter a complete HTTP or HTTPS URL.");
      break;
    case "Select":
    case "Status":
      if (!options.includes(value)) throw Error("Choose a configured option.");
      break;
    case "Relation": {
      const path = value.replace(/^\[\[\/?|\]\]$/g, "");
      if (
        !Object.hasOwn(v, path) ||
        !/\.md$/i.test(path) ||
        /[#|\[\]%]/.test(path)
      )
        throw Error("Choose a Markdown file in this vault.");
      value = "[[/" + path + "]]";
      break;
    }
  }
  return setGroup(src, key, value);
}
