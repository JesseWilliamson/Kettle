import { useRef, useState, type HTMLAttributes } from "react";
import {
  fieldSpec,
  writeField,
  editCell,
  setGroup,
  show,
  Ref,
} from "./BaseModel";
type Row = { path: string; get: (c: string) => any; issue?: string };
type Pos = { y: number; x: number };
type Range = { id: string; a: Pos; b: Pos };
type Changes = { path: string; before: string; after: string }[];
type Cell = HTMLAttributes<HTMLTableCellElement>;
const between = (v: number, a: number, b: number) =>
  v >= Math.min(a, b) && v <= Math.max(a, b);
const clamp = (x: number, n: number) => Math.max(0, Math.min(n - 1, x));
const quote = (s: string) =>
  /["\r\n\t]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s;
function matrix(text: string) {
  if (text.length > 1e6) throw Error("Paste fewer cells at once.");
  const lines: string[][] = [[]];
  let field = "",
    quoted = false;
  text = text.replace(/\r\n?/g, "\n").replace(/\n$/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && (quoted || !field)) {
      if (quoted && text[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "\t" || c === "\n")) {
      lines.at(-1)!.push(field);
      field = "";
      if (c === "\n") lines.push([]);
    } else field += c;
  }
  if (quoted) throw Error("Unclosed quote in clipboard data.");
  lines.at(-1)!.push(field);
  return lines;
}
export function useBaseGrid(
  v: Record<string, string>,
  edit: (k: string, t: string) => void,
  err: (msg: string) => void,
  cfg: Record<string, any>,
) {
  const [range, R] = useState<Range | null>(null);
  const undo = useRef<Changes[]>([]),
    redo = useRef<Changes[]>([]);
  function apply(changes: Changes) {
    if (!changes.length) return;
    undo.current.push(changes);
    if (undo.current.length > 40) undo.current.shift();
    redo.current = [];
    for (const change of changes) edit(change.path, change.after);
    err("");
  }
  function restore(forward: boolean) {
    const from = forward ? redo : undo,
      to = forward ? undo : redo;
    const changes = from.current.at(-1);
    if (!changes) return;
    if (changes.some((x) => v[x.path] !== x[forward ? "before" : "after"])) {
      err("A note changed since the last edit. Undo stopped to preserve it.");
      return;
    }
    from.current.pop();
    to.current.push(changes);
    for (const x of changes) edit(x.path, x[forward ? "after" : "before"]);
    err("");
  }
  function grid(rows: Row[], cols: string[], scope: string) {
    const id = JSON.stringify([scope, rows.map((r) => r.path), cols]);
    const selected = range?.id === id ? range : null;
    const many =
      selected &&
      (selected.a.x !== selected.b.x || selected.a.y !== selected.b.y);
    function props(y: number, x: number): Cell {
      const at = { x, y },
        a = selected?.a || at,
        b = selected?.b || at;
      const inside = !!selected && between(x, a.x, b.x) && between(y, a.y, b.y);
      const x0 = inside ? Math.min(a.x, b.x) : x,
        y0 = inside ? Math.min(a.y, b.y) : y,
        x1 = inside ? Math.max(a.x, b.x) : x,
        y1 = inside ? Math.max(a.y, b.y) : y;
      function paste(data: string[][]) {
        const fill = data.length === 1 && data[0].length === 1;
        const height = fill ? y1 - y0 + 1 : data.length,
          width = fill ? x1 - x0 + 1 : data[0].length;
        if (
          !data.every((row) => row.length === data[0].length) ||
          height + y0 > rows.length ||
          width + x0 > cols.length
        )
          throw Error("Paste a rectangular range that fits in this group.");
        if (height * width > 5000)
          throw Error("Select fewer than 5,000 cells.");
        const changes: Changes = [];
        for (let j = 0; j < height; j++) {
          const row = rows[y0 + j],
            path = row.path,
            before = v[path];
          if (!/\.md$/i.test(path) || row.issue) continue;
          let after = before;
          for (let i = 0; i < width; i++) {
            const c = cols[x0 + i],
              old = row.get(c);
            if (
              !c.startsWith("note.") ||
              (old instanceof Ref && fieldSpec(cfg, c).kind !== "Relation") ||
              (Array.isArray(old) && old.some((x) => x instanceof Ref))
            )
              continue;
            const value = data[fill ? 0 : j][fill ? 0 : i],
              key = c.slice(5);
            if (show(old) === value && fieldSpec(cfg, c).kind === "Automatic")
              continue;
            if (fieldSpec(cfg, c).kind !== "Automatic")
              after = writeField(after, c, value, cfg, v);
            else if (value === "" && !Array.isArray(old))
              after = setGroup(after, key, null);
            else if (old == null && value !== "" && key !== "tags") {
              const exemplar = rows.find((r) => r.get(c) != null)?.get(c);
              if (typeof exemplar === "number") {
                if (!value.trim() || !Number.isFinite(Number(value)))
                  throw Error("Enter a valid number.");
                after = setGroup(after, key, Number(value));
              } else if (typeof exemplar === "boolean") {
                if (!/^(true|false)$/i.test(value))
                  throw Error("Enter true or false.");
                after = setGroup(after, key, value.toLowerCase() === "true");
              } else after = editCell(after, key, value);
            } else after = editCell(after, key, value);
          }
          if (after !== before) changes.push({ path, before, after });
        }
        apply(changes);
        R({
          id,
          a: { x: x0, y: y0 },
          b: { x: x0 + width - 1, y: y0 + height - 1 },
        });
      }
      return {
        "aria-selected": inside,
        onPointerDownCapture: (e) => {
          if (!e.currentTarget.contains(e.target as Node)) return;
          if (e.button !== 0) return;
          if (e.shiftKey) {
            e.preventDefault();
            R({ id, a, b: at });
            e.currentTarget.focus();
          } else R({ id, a: at, b: at });
        },
        onClickCapture: (e) => {
          if (!e.currentTarget.contains(e.target as Node)) return;
          if (e.shiftKey) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        onCopyCapture: (e) => {
          if (!e.currentTarget.contains(e.target as Node)) return;
          if (
            !many &&
            e.target instanceof HTMLInputElement &&
            e.target.selectionStart !== e.target.selectionEnd
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          e.clipboardData.setData(
            "text/plain",
            rows
              .slice(y0, y1 + 1)
              .map((r) =>
                cols
                  .slice(x0, x1 + 1)
                  .map((c) => {
                    const value = r.get(c);
                    return quote(
                      fieldSpec(cfg, c).kind === "Relation" &&
                        value instanceof Ref
                        ? value.path
                        : show(value),
                    );
                  })
                  .join("\t"),
              )
              .join("\n"),
          );
        },
        onPasteCapture: (e) => {
          if (!e.currentTarget.contains(e.target as Node)) return;
          const data = e.clipboardData.getData("text/plain");
          if (!data) return;
          if (
            !many &&
            e.target instanceof HTMLInputElement &&
            e.target.type === "text" &&
            !/[\t\r\n]/.test(data)
          )
            return;
          e.preventDefault();
          e.stopPropagation();
          try {
            paste(matrix(data));
          } catch (ex) {
            err((ex as Error).message);
          }
        },
        onKeyDownCapture: (e) => {
          if (
            e.nativeEvent.isComposing ||
            e.altKey ||
            !e.currentTarget.contains(e.target as Node) ||
            (e.target instanceof HTMLInputElement &&
              ["date", "number", "url"].includes(e.target.type))
          )
            return;
          const ctrl = e.ctrlKey || e.metaKey,
            k = e.key.toLowerCase(),
            td = e.currentTarget;
          const input =
            e.target instanceof HTMLInputElement && e.target.type === "text"
              ? e.target
              : null;
          const changed = input && input.value !== input.defaultValue;
          function stop() {
            e.preventDefault();
            e.stopPropagation();
          }
          function focus(pos: Pos, extend = false, origin = at) {
            const dest = (td.closest("tbody") as HTMLTableSectionElement)?.rows[
              pos.y
            ]?.cells[pos.x];
            if (!dest) return;
            stop();
            R({ id, a: extend ? origin : pos, b: pos });
            dest.focus();
            dest.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
          if (ctrl && (k === "z" || k === "y") && !changed) {
            stop();
            restore(k === "y" || e.shiftKey);
            return;
          }
          if (ctrl && k === "a" && !changed)
            return focus({ x: cols.length - 1, y: rows.length - 1 }, true, {
              x: 0,
              y: 0,
            });
          if (k === " " && ctrl)
            return focus({ x, y: rows.length - 1 }, true, { x, y: 0 });
          if (k === " " && e.shiftKey)
            return focus({ x: cols.length - 1, y }, true, { x: 0, y });
          if (k === "escape" && !changed) {
            stop();
            R(null);
            td.focus();
            return;
          }
          if ((k === "delete" || k === "backspace") && (many || !input)) {
            stop();
            try {
              paste([[""]]);
            } catch (ex) {
              err((ex as Error).message);
            }
            return;
          }
          if (k === "enter" && !input) {
            const target = td.querySelector<HTMLInputElement>("input");
            if (!target) {
              if (e.target === td)
                td.querySelector<HTMLButtonElement>(
                  "button.baseChoice",
                )?.click();
              return;
            }
            stop();
            R({ id, a: at, b: at });
            if (target.type === "checkbox") target.click();
            else {
              target.focus();
              target.select();
            }
            return;
          }
          if (k === "tab") {
            const i = y * cols.length + x + (e.shiftKey ? -1 : 1);
            if (i >= 0 && i < rows.length * cols.length)
              return focus({
                x: i % cols.length,
                y: Math.floor(i / cols.length),
              });
          }
          const dx = k === "arrowright" ? 1 : k === "arrowleft" ? -1 : 0,
            dy = k === "arrowdown" ? 1 : k === "arrowup" ? -1 : 0;
          const page = k === "pageup" ? -1 : k === "pagedown" ? 1 : 0;
          if (page || k === "home" || k === "end") {
            if (changed && !ctrl) return;
            const step = Math.max(
              1,
              Math.floor(
                (td.closest(".baseGrid")?.clientHeight || 300) /
                  td.clientHeight,
              ) - 1,
            );
            return focus(
              {
                x: page ? x : k === "home" ? 0 : cols.length - 1,
                y: page
                  ? clamp(y + page * step, rows.length)
                  : ctrl
                    ? k === "home"
                      ? 0
                      : rows.length - 1
                    : y,
              },
              e.shiftKey,
              a,
            );
          }
          if ((dx || dy) && (e.shiftKey || ctrl || !input)) {
            if (changed) return;
            return focus(
              {
                x: clamp(x + dx * (ctrl ? cols.length : 1), cols.length),
                y: clamp(y + dy * (ctrl ? rows.length : 1), rows.length),
              },
              e.shiftKey,
              a,
            );
          }
          if (dx || dy) R(null);
        },
      };
    }
    return props;
  }
  return { grid, apply, clear: () => R(null) };
}
