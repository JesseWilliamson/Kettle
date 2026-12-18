import { FieldCell } from "./BaseFields";
import { Button } from "./ui/button";
import { useBaseGrid } from "./BaseGrid";
import {
  FormulaTools,
  GroupTools,
  SortTools,
  ColumnTools,
  FilterTools,
  Cover,
  swap,
} from "./BaseTools";
import { Sigma, ChevronRight } from "lucide-react";
import { folder, resolve } from "./vault";
import { stringify } from "yaml";
import { patch, shiftView, Ref, VaultFile, setGroup } from "./BaseModel";
import { useMemo, useState } from "react";
import {
  FileText,
  Tags,
  Hash,
  CalendarDays,
  Text,
  SearchX,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  CodeXml,
  Columns3,
  Download,
  Filter,
  Group,
  List,
  Plus,
  Search,
  Table,
  LayoutGrid,
  SquareKanban,
  X,
} from "lucide-react";
import { Popover, ContextMenu as Menu } from "radix-ui";
import { type Vault } from "./vault";
import {
  aggregate,
  appendView,
  canonical,
  configure,
  fieldSpec,
  writeField,
  parseConfig,
  project,
  rowsFor,
  show,
} from "./BaseModel";
import "./views.css";
export { Board } from "./CanvasBoard";
export type Args = {
  s: string;
  v: Vault;
  attachments?: string[];
  save: (s: string) => void;
  open: (s: string) => void;
  edit: (id: string, s: string) => void;
};
type Data = Record<string, any>;
function ColumnGlyph({ column, value }: { column: string; value: unknown }) {
  const Icon =
    column === "file.name"
      ? FileText
      : column.startsWith("formula.")
        ? Sigma
        : column.endsWith("tags")
          ? Tags
          : typeof value === "number"
            ? Hash
            : /[.](mtime|ctime|date)$/.test(column)
              ? CalendarDays
              : Text;
  return <Icon aria-hidden="true" className="baseGlyph" />;
}
function SearchResults({
  value,
  onChange,
}: {
  value: string;
  onChange: (s: string) => void;
}) {
  return (
    <div className="baseSearch">
      <Search aria-hidden="true" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Search"
        aria-label="Search base"
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            e.stopPropagation();
            onChange("");
          }
        }}
      />
      {value && (
        <Button
          variant="ghost"
          size="icon"
          aria-label="Clear base search"
          onClick={(e) => {
            e.currentTarget.parentElement?.querySelector("input")?.focus();
            onChange("");
          }}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
function popup(name: string, icon: React.ReactNode, body: React.ReactNode) {
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="sm" aria-label={name} title={name}>
          {icon}
          {["Sort", "Group", "Filter"].includes(name) && (
            <span className="baseActionText">{name}</span>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          className="basePop"
          aria-label={name}
          align="end"
          sideOffset={5}
          collisionPadding={10}
        >
          <div className="basePopHeader">
            <strong>{name}</strong>
            <Popover.Close asChild>
              <Button size="icon" variant="ghost" aria-label={"Close " + name}>
                <X />
              </Button>
            </Popover.Close>
          </div>
          {body}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
function csv(rows: string[][]) {
  const data = rows
    .map((row) =>
      row
        .map(
          (c) =>
            '"' +
            (/^[=+@\-\t\r]/.test(c) ? "'" : "") +
            c.replaceAll('"', '""') +
            '"',
        )
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob([data], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "Results.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function Base({
  s,
  v,
  save,
  open,
  edit,
  attachments,
  path = "",
  created,
  modified,
  createNote,
}: Args & {
  path?: string;
  created?: Record<string, number>;
  modified?: Record<string, number>;
  createNote?: (path: string, body: string) => void;
}) {
  const [collapsed, Collapse] = useState<Set<string>>(new Set()),
    [newRow, NewRow] = useState<string | null>(null),
    [remove, Remove] = useState(false);

  const [count, Show] = useState(250);
  const [which, I] = useState(0),
    [query, Q] = useState(""),
    [error, Err] = useState(""),
    [raw, Raw] = useState<string | null>(null);
  const entries = useMemo(
    () => rowsFor(v, attachments, created, modified),
    [v, attachments, created, modified],
  );
  let cfg: Data = {},
    view: Data = {},
    rows: ReturnType<typeof project> = [],
    warning = "",
    cols: string[] = [],
    group = "",
    mode = "table";
  const known = new Set([
    "file.name",
    "file.basename",
    "file.mtime",
    "file.ctime",
    "file.backlinks",
    "file.embeds",
    "file.properties",
    "file.path",
    "file.folder",
    "file.ext",
    "file.tags",
    "file.size",
    "file.links",
    "note.tags",
    "note.status",
    ...entries.flatMap((r) => Object.keys(r.note).map((k) => "note." + k)),
  ]);
  const display = (k: string) =>
    String(
      cfg.properties?.[k]?.displayName ||
        cfg.properties?.[k.replace(/^note\./, "")]?.displayName ||
        (k === "file.name" ? "File" : k.replace(/^note\./, "")),
    );
  try {
    cfg = parseConfig(s);
    view = cfg.views[which] || cfg.views[0];
    mode = view.type;
    Object.keys(cfg.formulas || {}).forEach((k) => known.add("formula." + k));
    if (!["table", "cards", "list", "kanban"].includes(mode))
      throw Error(
        "Unsupported view type. Select a different view or edit the YAML.",
      );
    cols = view.order?.length
      ? [...new Set<string>(view.order.map(canonical))]
      : [...known].filter((k) => k === "file.name" || !k.startsWith("file."));
    group = view.groupBy?.property || "";
    if (
      typeof group !== "string" ||
      (view.groupOrder !== undefined && !Array.isArray(view.groupOrder))
    )
      throw Error("Invalid group property");
    if (mode === "kanban" && !group)
      throw Error("Select a property under Group to build columns.");
    rows = project(entries, cfg, view, query, v, path, cols);
    for (const r of rows) {
      for (const c of cols) show(r.get(c));
      if (group) show(r.get(group));
      if (view.image) show(r.get(view.image));
    }
  } catch (err) {
    warning = (err as Error).message;
    rows = [];
  }
  const update = (change: Data) => {
    try {
      save(configure(s, which, change));
      Err("");
    } catch (e) {
      Err((e as Error).message);
    }
  };
  const tools = {
    view,
    cfg,
    s,
    save,
    which,
    update,
    display,
    cols,
    entries,
    known: [...known],
    path,
    v,
  };
  const sort = (c: string) =>
    update({
      sort: [
        {
          property: c,
          direction:
            canonical(String(view.sort?.[0]?.property)) === c &&
            view.sort?.[0]?.direction !== "DESC"
              ? "DESC"
              : "ASC",
        },
      ],
    });
  const options = [...known].map((c) => (
    <option key={c} value={c}>
      {display(c)}
    </option>
  ));
  const groups = new Map<string, typeof rows>();
  const actual = new Map<string, any>();
  const groupKey = group ? canonical(group) : "";
  const movable = groupKey.startsWith("note.");
  const canNew =
    createNote && (!group || movable || groupKey === "file.folder");
  function startNew(g: string) {
    if (!createNote) return;
    NewRow(g);
  }
  function append(name: string, g: string) {
    if (!createNote || !name.trim()) return;
    const base = groupKey === "file.folder" ? (g ? g + "/" : "") : folder(path);
    const key = base + name.trim().replace(/\.md$/i, "") + ".md";
    if (Object.hasOwn(v, key)) return Err("Choose a different file name.");
    const props =
      movable && g ? { [groupKey.slice(5)]: actual.get(g) ?? g } : {};
    const body = Object.keys(props).length
      ? "---\n" + stringify(props) + "---\n"
      : "";
    NewRow(null);
    createNote(key, body);
  }
  function reordered(from: string, to: string) {
    const keys = [...groups.keys()];
    if (!keys.includes(from) || !keys.includes(to) || from === to) return;
    update({
      groupOrder: swap(keys, keys.indexOf(from), keys.indexOf(to)).map(
        (k) => actual.get(k) ?? (k || null),
      ),
    });
  }
  function moveCard(key: string, g: string) {
    if (!movable || !key.endsWith(".md") || !Object.hasOwn(v, key)) return;
    try {
      const next =
        fieldSpec(cfg, groupKey).kind === "Automatic"
          ? setGroup(v[key], groupKey.slice(5), actual.get(g) ?? null)
          : writeField(v[key], groupKey, show(actual.get(g)), cfg, v);
      if (next !== v[key]) edit(key, next);
      Err("");
    } catch (e) {
      Err((e as Error).message);
    }
  }

  if (!warning && group && Array.isArray(view.groupOrder))
    for (const k of view.groupOrder) {
      groups.set(show(k), []);
      actual.set(show(k), k);
    }
  for (const r of rows) {
    const k = group ? show(r.get(group)) : "";
    if (!groups.has(k)) {
      groups.set(k, []);
      if (group) actual.set(k, r.get(group));
    }
    groups.get(k)!.push(r);
  }
  const grid = useBaseGrid(v, edit, Err, cfg);
  function change(path: string, c: string, value: string) {
    try {
      const next = writeField(v[path], c, value, cfg, v);
      if (v[path] !== next)
        grid.apply([{ path, before: v[path], after: next }]);
      Err("");
      return true;
    } catch (e) {
      Err(path + " · " + (e as Error).message);
      return false;
    }
  }
  function cell(r: (typeof rows)[number], c: string) {
    const value = r.get(c),
      text = show(value);
    const spec = fieldSpec(cfg, c);
    if (
      spec.kind !== "Automatic" &&
      !r.issue &&
      /\.md$/i.test(r.path) &&
      (value == null ||
        typeof value !== "object" ||
        (spec.kind === "Relation" && value instanceof Ref) ||
        (spec.kind === "Multi-select" &&
          Array.isArray(value) &&
          value.every((x) => typeof x === "string")))
    )
      return (
        <FieldCell
          spec={spec}
          value={value}
          label={display(c) + " for " + r.path}
          v={v}
          open={open}
          change={(next) => change(r.path, c, next)}
        />
      );
    if (value instanceof Ref || value instanceof VaultFile) {
      if (value instanceof Ref && value.image)
        return <Cover value={value} view={view} />;
      if (/^https?:\/\//i.test(value.path))
        return (
          <a href={value.path} target="_blank" rel="noopener noreferrer">
            {text}
          </a>
        );
      const target =
        resolve(v, value.path, r.path) ||
        attachments?.find((x) => x === value.path);
      return target ? (
        <button className="baseName" onClick={() => open(target)}>
          {text}
        </button>
      ) : (
        <span>{text}</span>
      );
    }
    if (c === "file.name" || c === "file.path")
      return (
        <button
          className="baseName"
          title={r.path}
          onClick={() => open(r.path)}
        >
          {r.issue && <AlertTriangle />}
          {text}
        </button>
      );
    if (
      (Array.isArray(value) && value.some((x) => x instanceof Ref)) ||
      !c.startsWith("note.") ||
      r.issue ||
      !r.path.toLowerCase().endsWith(".md") ||
      (typeof value === "object" && value !== null && !Array.isArray(value))
    )
      return <span title={r.issue || text}>{text}</span>;
    if (typeof value === "boolean")
      return (
        <input
          type="checkbox"
          aria-label={c}
          checked={value}
          onChange={(e) => change(r.path, c, String(e.target.checked))}
        />
      );
    return (
      <input
        aria-label={display(c) + " for " + r.path}
        key={text}
        defaultValue={text}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.value = text;
          if (["Escape", "Enter"].includes(e.key)) e.currentTarget.blur();
        }}
        onBlur={(e) => {
          if (text !== e.target.value && !change(r.path, c, e.target.value))
            e.target.value = text;
        }}
      />
    );
  }
  function navigateCell(e: React.KeyboardEvent<HTMLTableCellElement>) {
    const dx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0,
      dy = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if ((!dx && !dy) || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey)
      return;
    const target = e.target;
    if (
      target instanceof HTMLInputElement &&
      ["date", "number", "url"].includes(target.type)
    )
      return;
    if (
      dx &&
      target instanceof HTMLInputElement &&
      target.type === "text" &&
      ((dx > 0 && target.selectionEnd !== target.value.length) ||
        (dx < 0 && target.selectionStart !== 0))
    )
      return;
    const row = e.currentTarget.parentElement as HTMLTableRowElement;
    const body = row.parentElement as HTMLTableSectionElement;
    const dest =
      body.rows[row.sectionRowIndex + dy]?.cells[
        e.currentTarget.cellIndex + dx
      ];
    if (!dest) return;
    e.preventDefault();
    const next = dest.querySelector<HTMLElement>("input,button") || dest;
    next.focus();
    if (next instanceof HTMLInputElement && next.type === "text") next.select();
  }
  const [selection, setSelection] = useState<{ path: string; c: string }>();
  function table(list: typeof rows) {
    const cellProps = grid.grid(list.slice(0, count), cols, String(which));
    const r = selection && list.find((row) => row.path === selection.path);
    const c = selection?.c ?? "";
    return (
      <table>
        <thead>
          <tr>
            {cols.map((c) => (
              <th
                key={c}
                style={{ minWidth: Number(view.columnSize?.[c]) || 145 }}
              >
                <button onClick={() => sort(c)}>
                  <ColumnGlyph column={c} value={list[0]?.get(c)} />
                  {display(c)}
                  {canonical(String(view.sort?.[0]?.property)) === c &&
                    (view.sort?.[0]?.direction === "DESC" ? (
                      <ArrowDown />
                    ) : (
                      <ArrowUp />
                    ))}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <Menu.Root>
          <Menu.Trigger asChild>
            <tbody>
              {list.slice(0, count).map((r, ri) => (
                <tr key={r.path}>
                  {cols.map((c, ci) => (
                    <td
                      {...cellProps(ri, ci)}
                      key={c}
                      tabIndex={-1}
                      onKeyDown={navigateCell}
                      onContextMenuCapture={() =>
                        setSelection({ path: r.path, c })
                      }
                    >
                      {cell(r, c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Menu.Trigger>
          {r && (
            <Menu.Portal>
              <Menu.Content className="menu" collisionPadding={10}>
                <Menu.Item onSelect={() => open(r.path)}>Open file</Menu.Item>
                <Menu.Item
                  onSelect={() =>
                    navigator.clipboard
                      .writeText(r.path)
                      .catch(() => Err("Clipboard access unavailable."))
                  }
                >
                  Copy file path
                </Menu.Item>
                <Menu.Item
                  onSelect={() =>
                    navigator.clipboard
                      .writeText(show(r.get(c)))
                      .catch(() => Err("Clipboard access unavailable."))
                  }
                >
                  Copy value
                </Menu.Item>
                <Menu.Item onSelect={() => sort(c)}>
                  Sort by {display(c)}
                </Menu.Item>
                <Menu.Item
                  onSelect={() =>
                    update({
                      groupBy: { property: c, direction: "ASC" },
                      groupOrder: undefined,
                    })
                  }
                >
                  Group by {display(c)}
                </Menu.Item>
                {cols.length > 1 && (
                  <Menu.Item
                    onSelect={() =>
                      update({ order: cols.filter((k) => k !== c) })
                    }
                  >
                    Hide column
                  </Menu.Item>
                )}
              </Menu.Content>
            </Menu.Portal>
          )}
        </Menu.Root>
        {view.summaries && (
          <tfoot>
            <tr>
              {cols.map((c) => {
                const n =
                  view.summaries[c] || view.summaries[c.replace(/^note\./, "")];
                return (
                  <td key={c}>
                    {typeof n === "string" && (
                      <>
                        {String(n)}{" "}
                        {show(
                          aggregate(
                            String(n),
                            list.map((r) => r.get(c)),
                            cfg.summaries,
                          ),
                        )}
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          </tfoot>
        )}
      </table>
    );
  }

  return (
    <div className="base slateBase">
      <div className="baseBar row" inert={raw !== null}>
        <div className="baseViewPicker">
          <select
            aria-label="View"
            value={which}
            onChange={(e) => {
              I(+e.target.value);
              Collapse(new Set());
              NewRow(null);
              Remove(false);
              setSelection(undefined);
              Err("");
            }}
          >
            {Array.isArray(cfg.views) &&
              cfg.views.map((item: Data, i: number) => (
                <option key={i} value={i}>
                  {String(item.name || item.type)}
                </option>
              ))}
          </select>
          <ChevronDown aria-hidden="true" />
        </div>
        {popup(
          "Results",
          <>
            {rows.length}
            <span className="baseResultText">
              {rows.length === 1 ? "result" : "results"}
            </span>{" "}
            <ChevronDown />
          </>,
          <>
            <label>
              Limit
              <input
                type="number"
                min={1}
                defaultValue={view.limit || ""}
                onBlur={(e) => {
                  const n = +e.target.value;
                  if (n !== view.limit)
                    update({ limit: n > 0 ? Math.floor(n) : undefined });
                }}
              />
            </label>
            <button
              onClick={() =>
                csv([
                  cols.map(display),
                  ...rows.map((r) => cols.map((c) => show(r.get(c)))),
                ])
              }
            >
              <Download /> Export CSV
            </button>
          </>,
        )}
        <span aria-hidden="true" className="baseRule" />
        {popup(
          "Sort",
          <ArrowUpDown className={view.sort ? "applied" : ""} />,
          <SortTools {...tools} />,
        )}
        {popup(
          "Group",
          <Group className={group ? "applied" : ""} />,
          <GroupTools {...tools} />,
        )}
        {popup(
          "Filter",
          <Filter className={view.filters || cfg.filters ? "applied" : ""} />,
          <FilterTools {...tools} />,
        )}
        {popup("Properties", <Columns3 />, <ColumnTools {...tools} />)}
        {popup("Formulas", <Sigma />, <FormulaTools {...tools} />)}
        {popup(
          "Layout",
          mode === "cards" ? (
            <LayoutGrid />
          ) : mode === "list" ? (
            <List />
          ) : mode === "kanban" ? (
            <SquareKanban />
          ) : (
            <Table />
          ),
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = e.currentTarget,
                  data = new FormData(f),
                  name = String(data.get("name") || "").trim();
                if (!name) return;
                try {
                  const action = (
                    e.nativeEvent as SubmitEvent
                  ).submitter?.getAttribute("value");
                  if (action === "rename") update({ name });
                  else {
                    const next = appendView(
                      s,
                      name,
                      action === "duplicate" ? view : undefined,
                    );
                    save(next);
                    I(cfg.views.length);
                    Err("");
                  }
                  f.reset();
                } catch (err) {
                  Err((err as Error).message);
                }
              }}
            >
              <input
                aria-label="View name"
                name="name"
                placeholder="View name"
                required
              />
              <button value="new">
                <Plus /> New view
              </button>
              <button value="duplicate">Duplicate current view</button>
              <button value="rename">Rename current view</button>
            </form>
            <hr />
            {["table", "cards", "list", "kanban"].map((m) => (
              <button
                className={mode === m ? "active" : ""}
                key={m}
                onClick={() =>
                  update({
                    type: m,
                    ...(m === "kanban" && !group
                      ? {
                          groupBy: {
                            property: "note.status",
                            direction: "ASC",
                          },
                        }
                      : {}),
                  })
                }
              >
                {m}
              </button>
            ))}

            <hr />
            {["cards", "kanban"].includes(mode) && (
              <>
                <label>
                  Width{" "}
                  <input
                    type="number"
                    min={120}
                    max={600}
                    defaultValue={view.cardSize || view.columnWidth || 240}
                    onBlur={(e) =>
                      update({
                        [mode === "cards" ? "cardSize" : "columnWidth"]:
                          Math.max(120, Math.min(600, Number(e.target.value))),
                      })
                    }
                  />
                </label>
                <label>
                  Cover{" "}
                  <select
                    aria-label="Cover property"
                    value={view.image || ""}
                    onChange={(e) =>
                      update({ image: e.target.value || undefined })
                    }
                  >
                    <option value="">None</option>
                    {options}
                  </select>
                </label>
                <label>
                  Image fit{" "}
                  <select
                    value={view.imageFit || "cover"}
                    onChange={(e) => update({ imageFit: e.target.value })}
                  >
                    <option value="cover">Cover</option>
                    <option value="contain">Contain</option>
                  </select>
                </label>
                <label>
                  Aspect ratio{" "}
                  <input
                    type="number"
                    min={0.3}
                    max={4}
                    step={0.1}
                    defaultValue={view.imageAspectRatio || 1}
                    onBlur={(e) =>
                      update({
                        imageAspectRatio: Math.max(
                          0.3,
                          Math.min(4, Number(e.target.value)),
                        ),
                      })
                    }
                  />
                </label>
              </>
            )}
            {mode === "list" && (
              <>
                <label>
                  Markers
                  <select
                    value={view.markers || "bullets"}
                    onChange={(e) => update({ markers: e.target.value })}
                  >
                    <option value="bullets">Bullet</option>
                    <option value="numbers">Number</option>
                    <option value="none">None</option>
                  </select>
                </label>
                <label>
                  Nested properties
                  <input
                    type="checkbox"
                    checked={!!view.indentProperties}
                    onChange={(e) =>
                      update({ indentProperties: e.target.checked })
                    }
                  />
                </label>
                <label>
                  Separator
                  <input
                    defaultValue={view.separator ?? ", "}
                    onBlur={(e) => update({ separator: e.target.value })}
                  />
                </label>
              </>
            )}
            {mode === "table" && (
              <label>
                Row height
                <select
                  value={view.rowHeight || "short"}
                  onChange={(e) => update({ rowHeight: e.target.value })}
                >
                  {["short", "medium", "tall", "extra tall"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
            )}
            {cfg.views?.length > 1 && (
              <>
                <div className="bRow">
                  {[-1, 1].map((by) => (
                    <button
                      key={by}
                      disabled={!cfg.views[which + by]}
                      onClick={() => {
                        try {
                          save(shiftView(s, which, by));
                          I(which + by);
                        } catch (e) {
                          Err((e as Error).message);
                        }
                      }}
                    >
                      {by < 0 ? "Move earlier" : "Move later"}
                    </button>
                  ))}
                </div>
                {remove ? (
                  <div className="bRow">
                    <button onClick={() => Remove(false)}>Cancel</button>
                    <button
                      onClick={() => {
                        try {
                          save(patch(s, [{ path: ["views", which] }]));
                          I(0);
                          Remove(false);
                        } catch (e) {
                          Err((e as Error).message);
                        }
                      }}
                    >
                      Confirm removal
                    </button>
                  </div>
                ) : (
                  <button onClick={() => Remove(true)}>Remove view</button>
                )}
              </>
            )}
          </>,
        )}
        <button
          title="Edit base YAML"
          aria-label="Edit base YAML"
          onClick={() => Raw(raw === null ? s : null)}
        >
          <CodeXml />
        </button>
        <i />
        <SearchResults value={query} onChange={Q} />
        {canNew && (
          <Button
            size="sm"
            className="baseAdd"
            title="Create a note"
            onClick={() => startNew("")}
          >
            <Plus />
            New
          </Button>
        )}
      </div>
      {newRow !== null && (
        <form
          className="bRow bNew"
          onSubmit={(e) => {
            e.preventDefault();
            append(String(new FormData(e.currentTarget).get("name")), newRow);
          }}
        >
          <input
            autoFocus
            name="name"
            required
            aria-label="New note name"
            placeholder={newRow ? "New note in " + newRow : "New note name"}
            onKeyDown={(e) => {
              if (e.key === "Escape") NewRow(null);
            }}
          />
          <button type="button" onClick={() => NewRow(null)}>
            Cancel
          </button>
          <button className="active">Create note</button>
        </form>
      )}
      {(error || warning) && (
        <div role="alert" className="baseWarning">
          {error || warning}
          {error && (
            <button onClick={() => Err("")}>
              <X />
            </button>
          )}
        </div>
      )}
      {raw !== null ? (
        <div className="baseSource">
          <textarea
            spellCheck={false}
            value={raw}
            onChange={(e) => Raw(e.target.value)}
          />
          <div>
            <button
              onClick={() => {
                Raw(null);
                Err("");
              }}
            >
              Cancel
            </button>
            <button
              className="active"
              onClick={() => {
                try {
                  parseConfig(raw);
                  save(raw);
                  Raw(null);
                  I(0);
                  Err("");
                } catch (e) {
                  Err((e as Error).message);
                }
              }}
            >
              Save YAML
            </button>
          </div>
        </div>
      ) : (
        <div
          className={"baseGrid " + mode}
          data-height={view.rowHeight || "short"}
          style={
            {
              "--base-item":
                Math.min(
                  600,
                  Math.max(
                    120,
                    Number(
                      mode === "cards" ? view.cardSize : view.columnWidth,
                    ) || 240,
                  ),
                ) + "px",
            } as React.CSSProperties
          }
        >
          {!warning && !groups.size && (
            <div role="status" className="baseEmpty">
              <SearchX />
              <strong>{query ? "No matches" : "No results"}</strong>
              {query ? (
                <Button size="sm" variant="ghost" onClick={() => Q("")}>
                  Clear search
                </Button>
              ) : (
                <span>Try changing the filters for this view.</span>
              )}
            </div>
          )}
          {!warning &&
            [...groups].map(([g, list]) => (
              <section
                key={g}
                onDragOver={(e) => {
                  if (mode === "kanban") e.preventDefault();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (mode !== "kanban") return;
                  const column = e.dataTransfer.getData(
                    "application/x-base-column",
                  );
                  if (column) {
                    reordered(column.slice(1), g);
                    return;
                  }
                  moveCard(e.dataTransfer.getData("application/x-base-row"), g);
                }}
              >
                {group && (
                  <h3
                    draggable={mode === "kanban"}
                    onDragStart={(e) =>
                      e.dataTransfer.setData(
                        "application/x-base-column",
                        "@" + g,
                      )
                    }
                  >
                    <button
                      className="bCollapse"
                      aria-expanded={!collapsed.has(g)}
                      onClick={() => {
                        const set = new Set(collapsed);
                        if (set.has(g)) set.delete(g);
                        else set.add(g);
                        Collapse(set);
                      }}
                    >
                      {collapsed.has(g) ? <ChevronRight /> : <ChevronDown />}
                      <span>{g || "None"}</span>
                      <small>{list.length}</small>
                    </button>
                    {canNew && (
                      <button
                        aria-label={"New note in " + (g || "None")}
                        onClick={() => startNew(g)}
                      >
                        <Plus />
                      </button>
                    )}
                  </h3>
                )}
                {!collapsed.has(g) && (
                  <>
                    {mode === "table"
                      ? table(list)
                      : list.slice(0, count).map((r, index) => {
                          const titleCol = cols[0] || "file.name",
                            caption = show(r.get(titleCol)) || r.file.name;
                          const data = cols.filter(
                            (c) => c !== titleCol && c !== groupKey,
                          );
                          if (mode === "list")
                            return (
                              <div
                                key={r.path}
                                className={
                                  "baseListItem " +
                                  (view.indentProperties ? "nested" : "")
                                }
                              >
                                <div>
                                  <span>
                                    {view.markers === "none"
                                      ? ""
                                      : view.markers === "numbers"
                                        ? index + 1 + "."
                                        : "•"}
                                  </span>
                                  <button
                                    className="baseName"
                                    onClick={() => open(r.path)}
                                  >
                                    {caption}
                                  </button>
                                </div>
                                <div>
                                  {data
                                    .filter((k) => show(r.get(k)))
                                    .map((k, i) => (
                                      <span key={k}>
                                        {view.indentProperties ? (
                                          <small>{display(k)} </small>
                                        ) : i ? (
                                          String(view.separator ?? ", ")
                                        ) : null}
                                        {show(r.get(k))}
                                      </span>
                                    ))}
                                </div>
                              </div>
                            );
                          const canMove =
                            mode === "kanban" &&
                            movable &&
                            r.path.endsWith(".md") &&
                            !r.issue;
                          return (
                            <div
                              key={r.path}
                              className="baseCard"
                              draggable={canMove}
                              onDragStart={(e) =>
                                e.dataTransfer.setData(
                                  "application/x-base-row",
                                  r.path,
                                )
                              }
                            >
                              {view.image && (
                                <Cover value={r.get(view.image)} view={view} />
                              )}
                              <button
                                className="baseName"
                                onClick={() => open(r.path)}
                              >
                                {caption}
                              </button>
                              {data.map((c) => (
                                <div key={c}>
                                  <small>{display(c)}</small>
                                  {cell(r, c)}
                                </div>
                              ))}
                              {canMove && (
                                <select
                                  aria-label={
                                    "Move " + r.file.name + " to group"
                                  }
                                  className="bMove"
                                  value={g}
                                  onChange={(e) =>
                                    moveCard(r.path, e.target.value)
                                  }
                                >
                                  {[...groups.keys()].map((k) => (
                                    <option key={k} value={k}>
                                      {k || "None"}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          );
                        })}
                    {list.length > count && (
                      <button onClick={() => Show(count + 250)}>
                        Show more · {list.length - count} remaining
                      </button>
                    )}
                    {canNew && mode === "kanban" && (
                      <button onClick={() => startNew(g)}>
                        <Plus />
                        New
                      </button>
                    )}
                  </>
                )}
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
