import { Select } from "./Select";
import { useId, useMemo, useState } from "react";
import { isMap, isScalar, isSeq, type Node } from "yaml";
import {
  Calendar,
  CheckSquare,
  Hash,
  List,
  Text,
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  ArrowDownAZ,
  ArrowDownWideNarrow,
  LockKeyhole,
} from "lucide-react";
import { readYaml, show } from "./BaseModel";
import "./properties.css";

type Props = {
  path: string;
  v: Record<string, string>;
  edit: (path: string, value: string) => void;
  search: (query: string) => void;
};
const icons = {
  Text,
  List,
  Checkbox: CheckSquare,
  Number: Hash,
  Date: Calendar,
};
type Kind = keyof typeof icons;
type Field = {
  name: string;
  value: unknown;
  kind: Kind;
  keyStart: number;
  keyEnd: number;
  start: number;
  end: number;
  blocked: boolean;
};
type Sheet = {
  head: string;
  src: string;
  tail: string;
  eol: string;
  fields: Field[];
};
function parse(src: string): Sheet {
  const bom = src.startsWith("\ufeff") ? "\ufeff" : "",
    body = src.slice(bom.length),
    eol = body.includes("\r\n") ? "\r\n" : "\n";
  const prefix = body.match(/^---[ \t]*\r?\n/)?.[0];
  if (!prefix)
    return {
      head: bom + "---" + eol,
      src: "",
      tail: "---" + eol + body,
      eol,
      fields: [],
    };
  const rest = body.slice(prefix.length),
    boundary = rest.match(/^---[ \t]*(?:\r?\n|$)/m);
  if (!boundary) throw Error("Close the YAML block with --- in source mode.");
  const yaml = rest.slice(0, boundary.index),
    tail = rest.slice(boundary.index);
  if (yaml.length > 262144)
    throw Error("Edit this large properties block in source mode.");
  const doc = readYaml(yaml);
  const fields: Field[] = [];
  if (isMap(doc.contents)) {
    if (doc.contents.flow)
      throw Error("Edit this inline YAML mapping in source mode.");
    const record = doc.toJS({ maxAliasCount: 20 });
    for (const { key, value } of doc.contents.items) {
      if (
        !isScalar(key) ||
        typeof key.value !== "string" ||
        !key.range ||
        key.anchor ||
        key.tag ||
        /[\r\n]/.test(key.value)
      )
        throw Error("Edit complex property names in source mode.");
      const val = value as Node;
      const name = key.value,
        raw = record[name];
      const kind: Kind = Array.isArray(raw)
        ? "List"
        : typeof raw === "boolean"
          ? "Checkbox"
          : typeof raw === "number"
            ? "Number"
            : typeof raw === "string" && /^\d{4}-\d\d-\d\d$/.test(raw)
              ? "Date"
              : "Text";
      const [start, end] = val?.range || [0, 0];
      const span = yaml.slice(start, end);
      const blocked =
        !val?.range ||
        !!val.anchor ||
        !!val.tag ||
        yaml.slice(key.range[1], start).includes("#") ||
        (typeof raw === "string" && /[\r\n]/.test(raw)) ||
        (isSeq(val)
          ? span.includes("#") ||
            val.items.some(
              (x) =>
                !isScalar(x) ||
                x.anchor ||
                x.tag ||
                typeof x.value !== "string" ||
                /[,\r\n]/.test(x.value),
            )
          : !isScalar(val) ||
            span.includes("\n") ||
            ["BLOCK_LITERAL", "BLOCK_FOLDED"].includes(val.type || "") ||
            (typeof raw === "number" && !Number.isFinite(raw)));
      fields.push({
        name,
        value: raw,
        kind,
        keyStart: key.range[0],
        keyEnd: key.range[1],
        start,
        end,
        blocked,
      });
    }
  }
  return { head: bom + prefix, src: yaml, tail, eol, fields };
}
function typed(kind: Kind, text: string) {
  if (kind === "List")
    return text
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  if (kind === "Checkbox") return text === "true";
  if (kind === "Number") {
    const n = Number(text);
    if (
      !text.trim() ||
      !Number.isFinite(n) ||
      (Number.isInteger(n) && !Number.isSafeInteger(n))
    )
      throw Error("Enter a valid number.");
    return n;
  }
  if (
    kind === "Date" &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(text) ||
      !Number.isFinite(Date.parse(text)) ||
      new Date(text + "T00:00:00Z").toISOString().slice(0, 10) !== text)
  )
    throw Error("Enter a valid date.");
  return text;
}
type Mutation = { name: string; kind: Kind; text: string; remove?: boolean };
function change(sheet: Sheet, old: Field | undefined, mut: Mutation) {
  const { head, tail, src, eol, fields } = sheet,
    name = mut.name.trim();
  if (old?.blocked)
    throw Error("Edit this structured value directly in source mode.");
  if (!name || /[\r\n\0]/.test(name)) throw Error("Enter a property name.");
  if (
    !mut.remove &&
    fields.some((f) => f !== old && f.name.toLowerCase() === name.toLowerCase())
  )
    throw Error("This property already exists.");
  const key =
    /^[a-zA-Z_][\w-]*$/.test(name) && !/^(true|false|null)$/i.test(name)
      ? name
      : JSON.stringify(name);
  const value = mut.remove ? undefined : typed(mut.kind, mut.text);
  let out = src;
  if (!old) out += key + ": " + JSON.stringify(value) + eol;
  else if (mut.remove) {
    const start = src.lastIndexOf("\n", old.keyStart - 1) + 1;
    if (src.slice(start, old.keyStart).trim())
      throw Error("Remove complex properties in source mode.");
    const suffix = src.slice(old.end);
    const keep =
      src[old.end - 1] === "\n" || suffix.match(/^[ \t]*#[^\r\n]*/)?.[0];
    out =
      src.slice(0, start) +
      (keep ? suffix : suffix.replace(/^[ \t]*\r?\n/, ""));
  } else {
    const raw = JSON.stringify(value);
    const span = src.slice(old.start, old.end);
    if (old.kind !== mut.kind || show(old.value) !== mut.text) {
      out =
        src.slice(0, old.start) +
        (src[old.start - 1] === ":" ? " " : "") +
        raw +
        (span.endsWith("\n") ? eol : "") +
        src.slice(old.end);
    }
    if (name !== old.name)
      out = out.slice(0, old.keyStart) + key + out.slice(old.keyEnd);
  }
  const result = head + out + tail;
  const after = parse(result);
  const expected = fields.filter((f) => f !== old);
  if (
    after.tail !== tail ||
    after.fields.length !== expected.length + (mut.remove ? 0 : 1) ||
    expected.some(
      (f) =>
        JSON.stringify(after.fields.find((x) => x.name === f.name)?.value) !==
        JSON.stringify(f.value),
    ) ||
    (!mut.remove &&
      JSON.stringify(after.fields.find((x) => x.name === name)?.value) !==
        JSON.stringify(value))
  )
    throw Error("This edit would affect other YAML. Use source mode instead.");
  return result;
}
function FieldInput({
  kind,
  name,
  text,
  update,
}: {
  kind: Kind;
  name: string;
  text: string;
  update: (s: string) => void;
}) {
  return kind === "Checkbox" ? (
    <input
      type="checkbox"
      checked={text === "true"}
      aria-label={name}
      onChange={(e) => update(String(e.target.checked))}
    />
  ) : (
    <input
      aria-label={name}
      type={kind === "Number" ? "number" : kind === "Date" ? "date" : "text"}
      step={kind === "Number" ? "any" : undefined}
      placeholder={kind === "List" ? "Comma-separated values" : "Value"}
      value={text}
      onChange={(e) => update(e.target.value)}
    />
  );
}
function FieldForm({
  field,
  close,
  apply,
  choices,
}: {
  field?: Field;
  close: () => void;
  apply: (mut: Mutation) => boolean;
  choices: Map<string, { count: number; kind: Kind }>;
}) {
  const choicesId = useId();
  const [name, N] = useState(field?.name || ""),
    [kind, K] = useState<Kind>(field?.kind || "Text"),
    [text, T] = useState(show(field?.value));
  return (
    <form
      className="prop-form"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (apply({ name, kind, text })) close();
      }}
    >
      <input
        autoFocus
        aria-label="Property name"
        value={name}
        list={choicesId}
        onChange={(e) => {
          const n = e.target.value;
          N(n);
          if (!field) {
            const item = choices.get(n);
            if (item) K(item.kind);
            else if (["tags", "aliases", "cssclasses"].includes(n)) K("List");
          }
        }}
        required
        placeholder="Property name"
      />
      <datalist id={choicesId}>
        {Array.from(choices.keys())
          .slice(0, 200)
          .map((n) => (
            <option key={n} value={n} />
          ))}
      </datalist>
      <Select
        value={kind}
        aria-label="Property type"
        onValueChange={(value) => {
          K(value as Kind);
          if (value === "Checkbox" && !["true", "false"].includes(text))
            T("false");
        }}
      >
        {Object.keys(icons).map((k) => (
          <option key={k}>{k}</option>
        ))}
      </Select>
      <FieldInput name="Property value" kind={kind} text={text} update={T} />
      <div>
        <button type="button" onClick={close}>
          Cancel
        </button>
        <button className="prop-save" type="submit">
          Save property
        </button>
      </div>
    </form>
  );
}
export function InlineProperty({
  src,
  save,
}: {
  src: string;
  save: (s: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  function close() {
    setOpen(false);
    setError("");
  }
  return (
    <section className="prop-panel inline-property">
      {open ? (
        <FieldForm
          choices={new Map()}
          close={close}
          apply={(mut) => {
            try {
              save(change(parse(src), undefined, mut));
              return true;
            } catch (e) {
              setError((e as Error).message);
              return false;
            }
          }}
        />
      ) : (
        <button aria-label="Add inline property" onClick={() => setOpen(true)}>
          <Plus />
          Add property
        </button>
      )}
      {error && (
        <span role="alert" className="prop-warn">
          {error}
        </span>
      )}
    </section>
  );
}
function Current({
  path,
  src,
  write,
  catalog,
}: {
  path: string;
  src: string;
  write: (s: string) => void;
  catalog: Map<string, { count: number; kind: Kind }>;
}) {
  const [editing, E] = useState<number | null>(null),
    [deleting, D] = useState<number | null>(null),
    [warning, W] = useState("");
  let sheet: Sheet;
  try {
    sheet = parse(src);
  } catch {
    return (
      <div role="alert" className="prop-warn">
        Cannot safely edit this YAML. Check the frontmatter in source mode.
      </div>
    );
  }
  function apply(field: Field | undefined, mut: Mutation) {
    try {
      const next = change(sheet, field, mut);
      if (next !== src) write(next);
      W("");
      return true;
    } catch (e) {
      W((e as Error).message);
      return false;
    }
  }
  function reset() {
    E(null);
    D(null);
    W("");
  }
  return (
    <>
      {warning && (
        <div className="prop-warn" role="alert">
          {warning}
          <button aria-label="Dismiss message" onClick={() => W("")}>
            <X />
          </button>
        </div>
      )}
      {sheet.fields.map((f, i) => {
        const Icon = icons[f.kind],
          value = show(f.value);
        if (editing === i)
          return (
            <FieldForm
              key={f.name + "-form"}
              choices={catalog}
              field={f}
              apply={(mut) => apply(f, mut)}
              close={reset}
            />
          );
        return (
          <div key={f.name} className="prop-field">
            <div className="prop-name">
              <Icon />
              <strong title={f.name}>{f.name}</strong>
              {f.blocked ? (
                <LockKeyhole aria-label="Read-only property" />
              ) : (
                <>
                  <button
                    title="Edit property"
                    aria-label={"Edit property " + f.name}
                    onClick={() => {
                      reset();
                      E(i);
                    }}
                  >
                    <Pencil />
                  </button>
                  <button
                    title="Remove property"
                    aria-label={"Remove property " + f.name}
                    onClick={() => {
                      reset();
                      D(i);
                    }}
                  >
                    <Trash2 />
                  </button>
                </>
              )}
            </div>
            {deleting === i ? (
              <div className="prop-confirm">
                <button onClick={reset}>Cancel</button>
                <button
                  onClick={() => {
                    if (
                      apply(f, {
                        name: f.name,
                        text: value,
                        kind: f.kind,
                        remove: true,
                      })
                    )
                      reset();
                  }}
                >
                  Confirm removal
                </button>
              </div>
            ) : f.blocked ? (
              <div className="prop-locked" title="Edit in source mode">
                {value.slice(0, 160)}
              </div>
            ) : f.kind === "Checkbox" ? (
              <FieldInput
                name={f.name}
                kind={f.kind}
                text={value}
                update={(text) =>
                  apply(f, { name: f.name, text, kind: f.kind })
                }
              />
            ) : (
              <input
                key={value}
                aria-label={f.name}
                defaultValue={value}
                type={
                  f.kind === "Date"
                    ? "date"
                    : f.kind === "Number"
                      ? "number"
                      : "text"
                }
                step={f.kind === "Number" ? "any" : undefined}
                placeholder={
                  f.kind === "List" ? "Comma-separated values" : "Empty"
                }
                onKeyDown={(e) => {
                  if (e.key === "Escape") e.currentTarget.value = value;
                  if (e.key === "Enter" || e.key === "Escape")
                    e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const t = e.target.value;
                  if (
                    t !== value &&
                    !apply(f, { name: f.name, text: t, kind: f.kind })
                  )
                    e.target.value = value;
                }}
              />
            )}
          </div>
        );
      })}
      {editing === -1 ? (
        <FieldForm
          choices={catalog}
          apply={(mut) => apply(undefined, mut)}
          close={reset}
        />
      ) : (
        <button
          className="prop-add"
          onClick={() => {
            reset();
            E(-1);
          }}
        >
          <Plus />
          Add property
        </button>
      )}
    </>
  );
}
export default function Properties({ path, v, edit, search }: Props) {
  const [all, A] = useState(false),
    [q, Q] = useState(""),
    [freq, F] = useState(false);
  const catalog = useMemo(() => {
    const map = new Map<string, { count: number; kind: Kind }>();
    for (const [key, src] of Object.entries(v)) {
      if (!/\.md$/i.test(key) || !/^\ufeff?---/.test(src)) continue;
      try {
        for (const f of parse(src).fields) {
          const prev = map.get(f.name);
          map.set(f.name, {
            kind: prev?.kind || f.kind,
            count: (prev?.count || 0) + 1,
          });
        }
      } catch {}
    }
    return map;
  }, [v]);
  const items = [...catalog]
    .filter(([name]) => name.toLowerCase().includes(q.toLowerCase()))
    .sort(([a, x], [b, y]) =>
      freq && x.count !== y.count ? y.count - x.count : a.localeCompare(b),
    );
  return (
    <div className="prop-panel">
      <div className="prop-tabs">
        <button aria-pressed={!all} onClick={() => A(false)}>
          File
        </button>
        <button aria-pressed={all} onClick={() => A(true)}>
          All properties
        </button>
      </div>
      {all ? (
        <>
          <div className="prop-query">
            <input
              autoFocus
              placeholder="Find a property…"
              aria-label="Find a property"
              value={q}
              onChange={(e) => Q(e.target.value)}
            />
            <button
              title={freq ? "Sort by name" : "Sort by frequency"}
              onClick={() => F(!freq)}
            >
              {freq ? <ArrowDownWideNarrow /> : <ArrowDownAZ />}
            </button>
          </div>
          {!items.length && (
            <div className="prop-empty">No properties found</div>
          )}
          {items.map(([name, { count, kind }]) => {
            const Icon = icons[kind];
            return (
              <button
                key={name}
                className="prop-item"
                title={"Search for " + name}
                onClick={() => search("[" + JSON.stringify(name) + "]")}
              >
                <Icon />
                <span>{name}</span>
                <small>{count}</small>
                <Search />
              </button>
            );
          })}
        </>
      ) : path.toLowerCase().endsWith(".md") && Object.hasOwn(v, path) ? (
        <Current
          key={path}
          path={path}
          src={v[path]}
          write={(s) => edit(path, s)}
          catalog={catalog}
        />
      ) : (
        <div className="prop-empty">
          Open a Markdown note to edit its properties.
        </div>
      )}
    </div>
  );
}
