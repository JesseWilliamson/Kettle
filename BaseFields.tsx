import { useState } from "react";
import { Popover } from "radix-ui";
import { ArrowUpRight, Check, ChevronDown } from "lucide-react";
import { fieldKinds, fieldSpec, patch, Ref, show } from "./BaseModel";
import type { Tools } from "./BaseTools";
import type { Vault } from "./vault";
import "./baseFields.css";

export function FieldTools({
  active,
  cfg,
  s,
  save,
  fail,
}: Pick<Tools, "cfg" | "s" | "save"> & {
  active: string;
  fail: (s: string) => void;
}) {
  const { kind, options, key } = fieldSpec(cfg, active);
  if (!active.startsWith("note.")) return null;
  function set(name: string, value: unknown) {
    try {
      save(patch(s, [{ path: ["properties", key, name], value }]));
      fail("");
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <>
      <label>
        Property type
        <select
          aria-label="Property type"
          value={kind}
          onChange={(e) => set("kettleType", e.target.value)}
        >
          {fieldKinds.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      {["Status", "Select", "Multi-select"].includes(kind) && (
        <form
          className="bRow"
          key={JSON.stringify([active, kind, options])}
          onSubmit={(e) => {
            e.preventDefault();
            const items = [
              ...new Set(
                String(new FormData(e.currentTarget).get("choices"))
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              ),
            ];
            if (!items.length) return fail("Add at least one option.");
            set("kettleOptions", items);
          }}
        >
          <input
            name="choices"
            aria-label="Options, separated by commas"
            placeholder="Options, separated by commas"
            defaultValue={options.join(", ")}
          />
          <button>Save options</button>
        </form>
      )}
      <p style={{ color: "var(--dim)", fontSize: 12 }}>
        Applies to all views in this Base. Existing notes change only when you
        edit a value.
      </p>
    </>
  );
}

export function FieldCell({
  spec,
  value,
  label,
  change,
  open,
  v,
}: {
  spec: ReturnType<typeof fieldSpec>;
  value: any;
  label: string;
  change: (s: string) => boolean;
  open: (s: string) => void;
  v: Vault;
}) {
  const { kind, options } = spec;
  const [visible, toggle] = useState(false),
    [query, search] = useState("");
  const text = show(value),
    relation = kind === "Relation",
    multi = kind === "Multi-select";
  const chosen: string[] =
    value instanceof Ref
      ? [value.path]
      : Array.isArray(value)
        ? value.map(show)
        : text
          ? [text]
          : [];
  if (["Status", "Select", "Multi-select", "Relation"].includes(kind)) {
    const choices = visible
      ? [
          ...new Set([
            ...chosen,
            ...(relation
              ? Object.keys(v).filter(
                  (x) => /\.md$/i.test(x) && !/[#|\[\]%]/.test(x),
                )
              : options),
          ]),
        ]
          .filter((x) => x.toLowerCase().includes(query.toLowerCase()))
          .slice(0, 100)
      : [];
    return (
      <div className="baseField">
        {relation && value instanceof Ref && Object.hasOwn(v, value.path) && (
          <button title={"Open " + value.path} onClick={() => open(value.path)}>
            <ArrowUpRight size={15} />
          </button>
        )}
        <Popover.Root
          open={visible}
          onOpenChange={(x) => {
            toggle(x);
            search("");
          }}
        >
          <Popover.Trigger className="baseChoice" aria-label={label}>
            {chosen.length ? (
              chosen.map((x) => (
                <span
                  className="baseChip"
                  key={x}
                  data-color={options.indexOf(x) % 5}
                >
                  {relation ? text : x}
                </span>
              ))
            ) : (
              <span>Choose…</span>
            )}
            <ChevronDown size={13} />
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              align="start"
              collisionPadding={12}
              className="baseOptions"
              sideOffset={4}
              onKeyDown={(e) => e.stopPropagation()}
              onPaste={(e) => e.stopPropagation()}
              onCopy={(e) => e.stopPropagation()}
            >
              <input
                autoFocus
                aria-label="Filter choices"
                placeholder={relation ? "Search notes…" : "Filter options…"}
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              {!choices.length && (
                <p>
                  {!relation && !options.length
                    ? "Add options in Properties."
                    : "No matches"}
                </p>
              )}
              {choices.map((x) => (
                <button
                  key={x}
                  aria-pressed={chosen.includes(x)}
                  onClick={() => {
                    const next = multi
                      ? (chosen.includes(x)
                          ? chosen.filter((n) => n !== x)
                          : [...chosen, x]
                        ).join(", ")
                      : x;
                    if (change(next) && !multi) toggle(false);
                  }}
                >
                  {x}
                  {chosen.includes(x) && <Check size={14} />}
                </button>
              ))}
              {!!chosen.length && (
                <button
                  onClick={() => {
                    if (change("")) toggle(false);
                  }}
                >
                  Clear
                </button>
              )}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    );
  }
  if (
    kind === "Checkbox" &&
    [null, undefined, true, false, "true", "false"].includes(value)
  )
    return (
      <input
        aria-label={label}
        type="checkbox"
        checked={String(value) === "true"}
        onChange={(e) => change(String(e.target.checked))}
      />
    );
  const type =
    kind === "Date" && (!text || /^\d{4}-\d\d-\d\d$/.test(text))
      ? "date"
      : kind === "Number" && (!text || Number.isFinite(Number(text)))
        ? "number"
        : kind === "URL"
          ? "url"
          : "text";
  return (
    <div className="baseField">
      <input
        key={JSON.stringify([type, text])}
        type={type}
        step={type === "number" ? "any" : undefined}
        defaultValue={text}
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key === "Escape") e.currentTarget.value = text;
          if (["Escape", "Enter"].includes(e.key)) e.currentTarget.blur();
        }}
        onBlur={(e) => {
          if (text !== e.target.value && !change(e.target.value))
            e.target.value = text;
        }}
      />
      {kind === "URL" && /^https?:\/\//i.test(text) && (
        <a
          title="Open link"
          rel="noopener noreferrer"
          href={text}
          target="_blank"
        >
          <ArrowUpRight size={15} />
        </a>
      )}
    </div>
  );
}
