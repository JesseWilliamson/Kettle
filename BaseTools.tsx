import { FieldTools } from "./BaseFields";
import { useState, useEffect } from "react";
import { ArrowUp, ArrowDown, X, Plus } from "lucide-react";
import {
  canonical,
  compile,
  configName,
  expressionName,
  patch,
  predicate,
  show,
  project,
  type Entry,
} from "./BaseModel";
import { getImage, type Vault } from "./vault";
type Data = Record<string, any>;
export type Tools = {
  view: Data;
  cfg: Data;
  cols: string[];
  known: string[];
  display: (k: string) => string;
  update: (change: Data) => void;
  s: string;
  which: number;
  save: (s: string) => void;
  entries: Entry[];
  path: string;
  v: Vault;
};
export function swap<T>(items: T[], i: number, j: number) {
  const out = [...items];
  const [x] = out.splice(i, 1);
  out.splice(j, 0, x);
  return out;
}
function Move({
  i,
  n,
  go,
  label,
}: {
  i: number;
  n: number;
  go: (to: number) => void;
  label: string;
}) {
  return (
    <>
      <button
        type="button"
        title={"Move " + label + " up"}
        disabled={i === 0}
        onClick={() => go(i - 1)}
      >
        <ArrowUp />
      </button>
      <button
        type="button"
        title={"Move " + label + " down"}
        disabled={i === n - 1}
        onClick={() => go(i + 1)}
      >
        <ArrowDown />
      </button>
    </>
  );
}
export function SortTools({ view, update, known, display }: Tools) {
  const rules: Data[] = [view.sort || []]
    .flat()
    .filter((r) => r && typeof r.property === "string");
  function set(sort: Data[]) {
    update({ sort: sort.length ? sort : undefined });
  }
  const available = known.filter(
    (k) => !rules.some((r) => canonical(r.property) === k),
  );
  return (
    <>
      {rules.map((r, i) => (
        <div className="bRow" key={i}>
          <select
            aria-label={i ? "Sort by " + (i + 1) : "Sort by"}
            value={canonical(r.property)}
            onChange={(e) =>
              set(
                rules.map((x, j) =>
                  i === j ? { ...x, property: e.target.value } : x,
                ),
              )
            }
          >
            {[canonical(r.property), ...available].map((k) => (
              <option value={k} key={k}>
                {display(k)}
              </option>
            ))}
          </select>
          <button
            title={r.direction === "DESC" ? "Descending" : "Ascending"}
            onClick={() =>
              set(
                rules.map((x, j) =>
                  i === j
                    ? {
                        ...x,
                        direction: x.direction === "DESC" ? "ASC" : "DESC",
                      }
                    : x,
                ),
              )
            }
          >
            {r.direction === "DESC" ? <ArrowDown /> : <ArrowUp />}
          </button>
          <Move
            i={i}
            n={rules.length}
            go={(j) => set(swap(rules, i, j))}
            label={display(r.property)}
          />
          <button
            title="Remove sort"
            onClick={() => set(rules.filter((_, j) => j !== i))}
          >
            <X />
          </button>
        </div>
      ))}
      <select
        aria-label={rules.length ? "Add sort" : "Sort by"}
        value=""
        onChange={(e) =>
          set([...rules, { property: e.target.value, direction: "ASC" }])
        }
      >
        <option value="" disabled>
          Add sort…
        </option>
        {available.map((k) => (
          <option key={k} value={k}>
            {display(k)}
          </option>
        ))}
      </select>
      {rules.length > 0 && (
        <button onClick={() => set([])}>Clear sorting</button>
      )}
    </>
  );
}
export function GroupTools({
  view,
  update,
  known,
  display,
  entries,
  cfg,
  v,
  path,
}: Tools) {
  const group = view.groupBy?.property,
    manual = Array.isArray(view.groupOrder);
  let vals: any[] = [];
  if (group)
    try {
      const rows = project(
        entries,
        cfg,
        { ...view, limit: undefined, groupOrder: undefined },
        "",
        v,
        path,
      );
      vals = [
        ...new Set(
          rows
            .map((r) => r.get(group) ?? null)
            .filter(
              (x) =>
                x === null ||
                ["string", "number", "boolean"].includes(typeof x),
            ),
        ),
      ];
    } catch {}
  const order: any[] = manual ? view.groupOrder : vals;
  const all = [...new Set([...order, ...vals])];
  return (
    <>
      <select
        aria-label="Group by"
        value={group ? canonical(group) : ""}
        onChange={(e) =>
          update({
            groupBy: e.target.value
              ? { property: e.target.value, direction: "ASC" }
              : undefined,
            groupOrder: undefined,
          })
        }
      >
        <option value="">No grouping</option>
        {known.map((k) => (
          <option key={k} value={k}>
            {display(k)}
          </option>
        ))}
      </select>
      {group && (
        <>
          <select
            aria-label="Group order"
            value={manual ? "manual" : view.groupBy?.direction || "ASC"}
            onChange={(e) =>
              update(
                e.target.value === "manual"
                  ? { groupOrder: vals }
                  : {
                      groupBy: { ...view.groupBy, direction: e.target.value },
                      groupOrder: undefined,
                    },
              )
            }
          >
            <option value="ASC">Ascending</option>
            <option value="DESC">Descending</option>
            <option value="manual">Manual</option>
          </select>
          {all.map((g, i) => (
            <div key={i} className="bRow">
              <label>
                <input
                  type="checkbox"
                  checked={order.includes(g)}
                  onChange={() =>
                    update({
                      groupOrder: order.includes(g)
                        ? order.filter((x) => x !== g)
                        : [...order, g],
                    })
                  }
                />
                {show(g) || "None"}
              </label>
              {order.includes(g) && (
                <Move
                  i={i}
                  n={order.length}
                  go={(j) => update({ groupOrder: swap(order, i, j) })}
                  label={show(g)}
                />
              )}
            </div>
          ))}
          <form
            className="bRow"
            onSubmit={(e) => {
              e.preventDefault();
              const el = e.currentTarget,
                n = String(new FormData(el).get("group")).trim();
              if (n && !order.includes(n))
                update({ groupOrder: [...order, n] });
              el.reset();
            }}
          >
            <input
              name="group"
              aria-label="New group name"
              placeholder="Add group…"
              required
            />
            <button title="Add group">
              <Plus />
            </button>
          </form>
        </>
      )}
    </>
  );
}
function Rule({
  value,
  change,
  depth = 0,
}: {
  value: any;
  change: (v: any) => void;
  depth?: number;
}) {
  if (depth > 16) return <p>Use YAML to edit deep groups.</p>;
  if (typeof value === "string")
    return (
      <input
        aria-label="Filter expression"
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    );
  const op = Object.keys(value || {})[0] || "and",
    xs: any[] = Array.isArray(value?.[op]) ? value[op] : [];
  return (
    <div className="bRule">
      <select
        aria-label="Match conditions"
        value={op}
        onChange={(e) => change({ [e.target.value]: xs })}
      >
        <option value="and">All of these</option>
        <option value="or">Any of these</option>
        <option value="not">None of these</option>
      </select>
      {xs.map((x, i) => (
        <div key={i} className="bRow">
          <Rule
            value={x}
            depth={depth + 1}
            change={(item) =>
              change({ [op]: xs.map((y, j) => (i === j ? item : y)) })
            }
          />
          <button
            title="Remove condition"
            onClick={() => change({ [op]: xs.filter((_, j) => i !== j) })}
          >
            <X />
          </button>
        </div>
      ))}
      <div className="bRow">
        <button onClick={() => change({ [op]: [...xs, ""] })}>
          + Expression
        </button>
        <button onClick={() => change({ [op]: [...xs, { or: [""] }] })}>
          + Group
        </button>
      </div>
    </div>
  );
}
export function FilterTools({
  cfg,
  view,
  known,
  display,
  s,
  which,
  save,
  v,
  path,
  entries,
}: Tools) {
  const [global, G] = useState(false),
    rule = global ? cfg.filters : view.filters;
  const [draft, D] = useState<any>(rule || { and: [] }),
    [key, K] = useState("file.name"),
    [op, O] = useState("contains"),
    [text, T] = useState(""),
    [err, E] = useState("");
  function store(obj: any) {
    try {
      const empty =
        !obj ||
        (typeof obj === "object" && !Object.values<any[]>(obj)[0]?.length);
      const next = empty ? undefined : obj;
      predicate(next);
      project(
        entries,
        global ? { ...cfg, filters: next } : cfg,
        global ? view : { ...view, filters: next },
        "",
        v,
        path,
      );
      save(
        patch(s, [
          {
            path: global ? ["filters"] : ["views", which, "filters"],
            value: next,
          },
        ]),
      );
      E("Saved");
    } catch (e) {
      E((e as Error).message);
    }
  }
  function add() {
    const raw = /^(true|false|null|-?\d+(\.\d+)?)$/.test(text)
      ? text
      : JSON.stringify(text);
    const name = expressionName(key);
    const expr =
      op === "empty"
        ? name + ".isEmpty()"
        : op === "present"
          ? "!" + name + ".isEmpty()"
          : ["contains", "startsWith", "endsWith"].includes(op)
            ? name + "." + op + "(" + raw + ")"
            : name + " " + op + " " + raw;
    const root = typeof draft === "string" ? "and" : Object.keys(draft)[0];
    D({
      [root]: [...(typeof draft === "string" ? [draft] : draft[root]), expr],
    });
    T("");
    E("");
  }
  return (
    <>
      <select
        aria-label="Filter scope"
        value={global ? "global" : "view"}
        onChange={(e) => {
          const g = e.target.value === "global";
          G(g);
          D((g ? cfg : view).filters || { and: [] });
          E("");
        }}
      >
        <option value="view">This view</option>
        <option value="global">All views</option>
      </select>
      <Rule
        value={draft}
        change={(d) => {
          D(d);
          E("");
        }}
      />
      <div className="bRow">
        <select
          aria-label="Filter property"
          value={key}
          onChange={(e) => K(e.target.value)}
        >
          {known.map((k) => (
            <option key={k} value={k}>
              {display(k)}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter operator"
          value={op}
          onChange={(e) => O(e.target.value)}
        >
          {[
            "contains",
            "==",
            "!=",
            ">",
            "<",
            ">=",
            "<=",
            "startsWith",
            "endsWith",
            "empty",
            "present",
          ].map((op) => (
            <option key={op}>{op}</option>
          ))}
        </select>
      </div>
      <div className="bRow">
        {op !== "empty" && op !== "present" && (
          <input
            aria-label="Filter value"
            placeholder="Compare to…"
            value={text}
            onChange={(e) => T(e.target.value)}
          />
        )}
        <button onClick={add}>Add condition</button>
      </div>
      <div className="bRow">
        <button className="active" onClick={() => store(draft)}>
          Apply filters
        </button>
        <button
          onClick={() => {
            D({ and: [] });
            store(undefined);
          }}
        >
          Clear filters
        </button>
      </div>
      {err && <p role="status">{err}</p>}
    </>
  );
}
export function FormulaTools({
  cfg,
  view,
  s,
  which,
  save,
  cols,
  v,
  path,
  entries,
}: Tools) {
  const [active, A] = useState(""),
    [name, N] = useState(""),
    [body, B] = useState(""),
    [msg, M] = useState(""),
    [summary, S] = useState(false);
  const scope = summary ? "summaries" : "formulas";
  const dict = cfg[scope] || {};
  function choose(n: string) {
    A(n);
    N(n);
    B(n ? String(dict[n]) : "");
    M("");
  }
  function saveFormula() {
    try {
      const key = name.trim(),
        col = "formula." + key;
      if (!key || (!active && Object.hasOwn(dict, key)))
        throw Error("Choose a unique name");
      const run = compile(body);
      let ops: { path: (string | number)[]; value: any }[] = [
        { path: [scope, key], value: body },
      ];
      if (summary) run((k) => (k === "values" ? [1, 2, 3] : null));
      else {
        const next = { ...cfg, formulas: { ...dict, [key]: body } };
        const records = project(entries, next, view, "", v, path);
        for (const row of records) row.get(col);
        if (!cols.includes(col))
          ops.push({ path: ["views", which, "order"], value: [...cols, col] });
      }
      save(patch(s, ops));
      A(key);
      N(key);
      M("Saved");
    } catch (e) {
      M((e as Error).message);
    }
  }
  return (
    <>
      <select
        aria-label="Calculation type"
        value={scope}
        onChange={(e) => {
          S(e.target.value === "summaries");
          choose("");
        }}
      >
        <option value="formulas">Formula</option>
        <option value="summaries">Custom summary</option>
      </select>
      <select
        aria-label="Choose formula"
        value={active}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">Create new…</option>
        {Object.keys(dict).map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
      <input
        aria-label="Formula name"
        placeholder="Name"
        value={name}
        disabled={!!active}
        onChange={(e) => N(e.target.value)}
      />
      <textarea
        aria-label="Formula expression"
        rows={4}
        spellCheck={false}
        value={body}
        onChange={(e) => {
          B(e.target.value);
          M("");
        }}
        placeholder={
          summary ? "values.mean().round(2)" : "if(price, price * 1.1, 0)"
        }
      />
      <button className="active" onClick={saveFormula}>
        Save {summary ? "summary" : "formula"}
      </button>
      {msg && <p role="status">{msg}</p>}
      <p>
        {summary
          ? "Choose the summary for a column in Properties."
          : "Use note fields, file metadata or other formulas."}
      </p>
    </>
  );
}
export function ColumnTools({
  cols,
  view,
  cfg,
  known,
  display,
  update,
  save,
  s,
}: Tools) {
  const [active, A] = useState(cols[0] || "file.name"),
    [error, E] = useState("");
  const opts = [...new Set([...cols, ...known])];
  return (
    <>
      <form
        className="bRow"
        onSubmit={(e) => {
          e.preventDefault();
          const f = e.currentTarget,
            n = String(new FormData(f).get("name")).trim();
          if (n) {
            update({ order: [...new Set([...cols, canonical(n)])] });
            A(canonical(n));
            f.reset();
          }
        }}
      >
        <input name="name" placeholder="New property" required />
        <button title="Add property">
          <Plus />
        </button>
      </form>
      <select
        aria-label="Column settings"
        value={active}
        onChange={(e) => A(e.target.value)}
      >
        {opts.map((k) => (
          <option key={k} value={k}>
            {display(k)}
          </option>
        ))}
      </select>
      <form
        key={active}
        className="bRow"
        onSubmit={(e) => {
          e.preventDefault();
          const n = String(new FormData(e.currentTarget).get("name")).trim();
          const key = Object.hasOwn(cfg.properties || {}, configName(active))
            ? configName(active)
            : active;
          try {
            save(
              patch(s, [
                {
                  path: ["properties", key, "displayName"],
                  value: n || undefined,
                },
              ]),
            );
          } catch (e) {
            E((e as Error).message);
          }
        }}
      >
        <input
          name="name"
          aria-label="Display name"
          defaultValue={display(active)}
        />
        <button>Rename</button>
      </form>
      <FieldTools active={active} cfg={cfg} s={s} save={save} fail={E} />
      <label>
        Summary{" "}
        <select
          aria-label="Summary"
          value={
            view.summaries?.[active] ||
            view.summaries?.[configName(active)] ||
            ""
          }
          onChange={(e) => {
            const next = { ...view.summaries };
            delete next[configName(active)];
            delete next[active];
            if (e.target.value) next[active] = e.target.value;
            update({ summaries: Object.keys(next).length ? next : undefined });
          }}
        >
          <option value="">None</option>
          {[
            "Average",
            "Min",
            "Max",
            "Sum",
            "Range",
            "Median",
            "Stddev",
            "Earliest",
            "Latest",
            "Checked",
            "Unchecked",
            "Empty",
            "Filled",
            "Unique",
            ...Object.keys(cfg.summaries || {}),
          ].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      {error && <p>{error}</p>}
      <hr />
      {opts.map((k, i) => (
        <div key={k} className="bRow">
          <label>
            <input
              type="checkbox"
              checked={cols.includes(k)}
              disabled={cols.length === 1 && cols.includes(k)}
              onChange={() =>
                update({
                  order: cols.includes(k)
                    ? cols.filter((x) => x !== k)
                    : [...cols, k],
                })
              }
            />
            {display(k)}
          </label>
          {cols.includes(k) && (
            <Move
              i={i}
              n={cols.length}
              label={display(k)}
              go={(j) => update({ order: swap(cols, i, j) })}
            />
          )}
        </div>
      ))}
    </>
  );
}
export function Cover({ value, view }: { value: any; view: Data }) {
  const src = String(value?.path || show(value))
    .replace(/^!?\[\[|\]\]$/g, "")
    .split("|")[0];
  const color = /^#[0-9a-f]{6}$/i.test(src);
  const [url, U] = useState("");
  useEffect(() => {
    U("");
    if (color || !src || /^https?:/i.test(src)) return;
    let alive = true,
      local = "";
    getImage(src)
      .then((x) => {
        if (!x) return;
        local = x;
        if (alive) U(x);
        else URL.revokeObjectURL(x);
      })
      .catch(() => {});
    return () => {
      alive = false;
      if (local) URL.revokeObjectURL(local);
    };
  }, [src]);
  if (!color && !url) return null;
  return (
    <figure
      style={{
        background: color ? src : "var(--side)",
        aspectRatio: Math.min(
          4,
          Math.max(0.3, Number(view.imageAspectRatio) || 1),
        ),
      }}
    >
      {url && (
        <img
          alt=""
          loading="lazy"
          src={url}
          style={{
            objectFit: view.imageFit === "contain" ? "contain" : "cover",
          }}
        />
      )}
    </figure>
  );
}
