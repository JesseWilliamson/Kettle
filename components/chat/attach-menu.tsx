"use client";

import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from "react";
import { Camera, ChevronLeft, ChevronRight, Paperclip, Waypoints, type LucideIcon } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { api, failure, type Proposition } from "@/lib/api";
import { rememberAll, useApp } from "@/lib/store";

/** An @ that starts a word, and what is typed after it, up to the caret. */
export function mentionAt(text: string, caret: number) {
  const m = /(?:^|\s)@((?:[^\s@][^@\n]{0,60})?)$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[1].length - 1, end: caret, query: m[1] } : undefined;
}

export type MenuKeys = { onKey: (e: KeyboardEvent) => boolean };
type Row = { key: string; label: string; icon?: LucideIcon; more?: boolean; disabled?: boolean; run: () => void };

const contains = (n: Proposition, needle: string) =>
  n.name.toLowerCase().includes(needle) || n.statement.toLowerCase().includes(needle);

/** Beside the menu there is room for a second one, and a mouse to open it by pointing. */
const beside = () => matchMedia("(hover: hover) and (min-width: 640px)").matches;
/** How long a submenu waits, once the mouse is on another row, for it to come back. */
const GRACE = 300;

type Props = {
  keys?: Ref<MenuKeys>;
  typed?: string;
  attached: Proposition[];
  onPick: (node: Proposition) => void;
  /** Opens the browser's own window to choose files. */
  onFiles: () => void;
  /** Opens the camera, where there is one at hand. */
  onPhoto?: () => void;
  onClose: () => void;
  /** The list and the row the keyboard is on, for the message box to name. */
  onActive?: (list: string, row?: string) => void;
};
/** What can go with a message. Opened by its button it takes the keyboard, and
    the propositions open beside it. Opened by typing @ it offers only those; the
    message box keeps the keyboard, passes its keys on through `keys`, and what
    follows the @ (`typed`) finds them. */
export function AttachMenu({ keys, typed, attached, onPick, onFiles, onPhoto, onClose, onActive }: Props) {
  const inline = typed !== undefined;
  const [inside, setInside] = useState(false);
  const [submenu] = useState(() => !inline && beside());
  const full = attached.length >= 10;
  const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stay = () => {
    clearTimeout(leaving.current);
    leaving.current = undefined;
  };
  useEffect(() => () => clearTimeout(leaving.current), []);
  const open = () => (stay(), setInside(true));
  const rows: Row[] = [
    ...(inline
      ? []
      : [
          { key: "files", label: "Files and images", icon: Paperclip, run: onFiles },
          ...(onPhoto ? [{ key: "photo", label: "Take a photo", icon: Camera, run: onPhoto }] : []),
        ]),
    { key: "propositions", label: "Propositions", icon: Waypoints, more: true, disabled: full, run: open },
  ];
  const menu = useRows(rows, { onActive: inside ? undefined : onActive });
  const { setAt } = menu;
  const find = { attached, onPick, onActive, onBack: () => setInside(false) };
  const q = typed?.trim();
  const finding = !!q || (inside && !submenu);
  useImperativeHandle(finding ? undefined : keys, () => ({ onKey: menu.onKey }));
  // Back on the first list, the keyboard goes with it.
  useEffect(() => {
    if (!inline && !inside) menu.list.current?.focus();
  }, [inline, inside]);
  if (finding) return <Find {...find} keys={keys} typed={typed} />;
  const at = rows.findIndex((r) => r.more);
  const list = (
    <div className="flex w-52 flex-col p-1">
      <Rows
        {...menu}
        rows={rows}
        label="Attach"
        active={inside ? at : menu.active}
        opened={inside}
        onKeyDown={inline ? undefined : (e) => menu.onKey(e) && e.preventDefault()}
        onPoint={(i, e) => {
          if (!submenu || e.pointerType !== "mouse") return setAt(i);
          if (i === at) return (setAt(i), full ? undefined : open());
          if (!inside) return setAt(i);
          // Moving on towards the submenu, over the other rows, puts it off.
          if (leaving.current && e.movementX <= 0) return;
          stay();
          leaving.current = setTimeout(() => {
            setAt(i);
            setInside(false);
          }, GRACE);
        }}
      />
    </div>
  );
  if (!submenu) return list;
  return (
    <Popover open={inside} onOpenChange={setInside}>
      <PopoverAnchor asChild>{list}</PopoverAnchor>
      <PopoverContent
        className="w-auto p-0"
        side="right"
        align="start"
        sideOffset={4}
        collisionPadding={10}
        aria-label="Propositions"
        onPointerEnter={stay}
        // The menu beside it decides when it closes.
        onInteractOutside={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          onClose();
        }}
      >
        <Find {...find} submenu />
      </PopoverContent>
    </Popover>
  );
}

/** The propositions, and the field that finds them. */
function Find({ keys, typed, attached, onPick, onActive, onBack, submenu }: Pick<Props, "keys" | "typed" | "attached" | "onPick" | "onActive"> & { onBack: () => void; submenu?: boolean }) {
  const inline = typed !== undefined;
  const [query, setQuery] = useState("");
  const q = (typed ?? query).trim();
  const { nodes, searching, error } = useFound(q, attached, inline);
  const full = attached.length >= 10;
  const rows: Row[] = full ? [] : nodes.map((n) => ({ key: n.id, label: n.name, run: () => onPick(n) }));
  const menu = useRows(rows, { onActive, tab: inline });
  useEffect(() => menu.setAt(0), [q]);
  const onKey = (e: KeyboardEvent) => {
    if (menu.onKey(e)) return true;
    if (q || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return false;
    return (e.key === "ArrowLeft" || (e.key === "Backspace" && !inline)) && (onBack(), true);
  };
  useImperativeHandle(keys, () => ({ onKey }));
  return (
    <div className="flex w-[min(300px,calc(100vw-20px))] flex-col p-1">
      {!inline && (
        <div className={cn("mb-1 flex items-center gap-1 border-b pr-2 pb-1", submenu && "pl-2.5")}>
          {!submenu && (
            <button
              type="button"
              className="grid size-7 flex-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:size-10"
              aria-label="Back"
              onClick={onBack}
            >
              <ChevronLeft className="size-4" />
            </button>
          )}
          <input
            className="h-7 min-w-0 flex-1 text-[13.5px] outline-none placeholder:text-faint max-sm:text-base"
            autoFocus
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls={menu.id + "-list"}
            aria-activedescendant={menu.row}
            aria-autocomplete="list"
            aria-label="Search propositions to attach"
            placeholder="Search propositions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => onKey(e) && e.preventDefault()}
          />
          {searching && <Spinner />}
        </div>
      )}
      <Rows {...menu} rows={rows} label="Propositions" />
      {/* Words after an @ that find nothing are just words. */}
      {!rows.length && !searching && (
        <p className="px-2.5 py-1.5 text-[13px] text-muted-foreground" role={error ? "alert" : "status"}>
          {full
            ? "Ten propositions are attached, the most a message can take."
            : error || (q ? `No propositions match “${q}”.` : "No propositions to attach yet.")}
        </p>
      )}
    </div>
  );
}

/** Which row the keyboard is on, and what its keys do. */
function useRows(rows: Row[], { onActive, tab }: { onActive?: Props["onActive"]; tab?: boolean }) {
  const id = useId();
  const [at, setAt] = useState(0);
  const active = Math.min(at, rows.length - 1);
  const list = useRef<HTMLUListElement>(null);
  const row = rows[active] && id + "-" + active;
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  useEffect(() => onActive?.(id + "-list", row), [onActive, id, row]);
  const onKey = (e: KeyboardEvent) => {
    if (!rows.length || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return false;
    const go = (to: number) => (setAt((to + rows.length) % rows.length), true);
    if (e.key === "ArrowDown") return go(active + 1);
    if (e.key === "ArrowUp") return go(active - 1);
    if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && tab && !e.shiftKey) || (e.key === "ArrowRight" && rows[active].more)) {
      if (!rows[active].disabled) rows[active].run();
      return true;
    }
    return false;
  };
  return { id, active, setAt, list, row, onKey };
}
function Rows({
  rows,
  label,
  id,
  active,
  row,
  list,
  setAt,
  opened,
  onKeyDown,
  onPoint,
}: Omit<ReturnType<typeof useRows>, "onKey"> & {
  rows: Row[];
  label: string;
  /** The row that leads on has its submenu open. */
  opened?: boolean;
  /** For a list that has the keyboard itself. */
  onKeyDown?: (e: KeyboardEvent) => void;
  onPoint?: (i: number, e: PointerEvent) => void;
}) {
  return (
    <ul
      ref={list}
      className="max-h-[min(232px,40dvh)] overflow-y-auto outline-none"
      role="listbox"
      id={id + "-list"}
      aria-label={label}
      aria-activedescendant={onKeyDown && row}
      tabIndex={onKeyDown && -1}
      onKeyDown={onKeyDown}
    >
      {rows.map((r, i) => (
        <li
          key={r.key}
          id={id + "-" + i}
          className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13.5px] aria-disabled:opacity-50 aria-selected:bg-accent pointer-coarse:min-h-11"
          role="option"
          aria-selected={i === active}
          aria-disabled={r.disabled || undefined}
          aria-expanded={r.more ? !!opened : undefined}
          onPointerMove={(e) => (onPoint ? onPoint(i, e) : setAt(i))}
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => !r.disabled && r.run()}
        >
          {r.icon && <r.icon className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
          <span className="min-w-0 flex-1 truncate">{r.label}</span>
          {r.more && <ChevronRight className="size-4 flex-none text-faint" aria-hidden="true" />}
        </li>
      ))}
    </ul>
  );
}

/** Propositions matching `q`, or the newest. Those in the loaded graph show at
    once; a search field also asks the server, which finds by meaning. */
function useFound(q: string, attached: Proposition[], inline: boolean) {
  const graph = useApp((s) => s.graph);
  const [found, setFound] = useState<Proposition[]>();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setFound(undefined);
    setError("");
    setSearching(false);
    if (!q || inline) return;
    setSearching(true);
    let live = true;
    const t = setTimeout(() => {
      api
        .search(q, 8)
        .then(
          (nodes) => {
            if (!live) return;
            rememberAll(nodes);
            setFound(nodes);
          },
          (e) => live && setError(failure(e, "Search isn’t available right now.")),
        )
        .finally(() => live && setSearching(false));
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, inline]);
  const nodes = useMemo(() => {
    const all = graph?.nodes ?? [];
    const needle = q.toLowerCase();
    const local = q ? all.filter((n) => contains(n, needle)) : [...all].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    // Names that start with the words come first.
    if (q) local.sort((a, b) => rank(a, needle) - rank(b, needle));
    const seen = new Set(attached.map((a) => a.id));
    return [...local.slice(0, 8), ...(found ?? [])].filter((n) => !seen.has(n.id) && seen.add(n.id)).slice(0, 8);
  }, [found, graph, q, attached]);
  return { nodes, searching, error };
}

const rank = (n: Proposition, needle: string) => {
  const i = n.name.toLowerCase().indexOf(needle);
  return i === 0 ? 0 : i > 0 ? 1 : 2;
};

/** Whether typing this after an @ finds anything to offer. */
export const offers = (nodes: Proposition[] | undefined, attached: Proposition[], query: string) => {
  const needle = query.trim().toLowerCase();
  return !needle || (attached.length < 10 && !!nodes?.some((n) => contains(n, needle) && !attached.some((a) => a.id === n.id)));
};
