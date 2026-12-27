"use client";

import { useEffect, useId, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref } from "react";
import { ChartSpline, ChevronLeft, ChevronRight, PenLine, Waypoints } from "lucide-react";
import { cn } from "cn";
import { Spinner } from "@/components/spinner";
import { api, failure, type Proposition } from "@/lib/api";
import type { Tool } from "@/lib/draw/panel";
import { rememberAll, useApp } from "@/lib/store";

/** An @ that starts a word, and what is typed after it, up to the caret. */
export function mentionAt(text: string, caret: number) {
  const m = /(?:^|\s)@((?:[^\s@][^@\n]{0,60})?)$/.exec(text.slice(0, caret));
  return m ? { start: caret - m[1].length - 1, end: caret, query: m[1] } : undefined;
}

export type MenuKeys = { onKey: (e: KeyboardEvent) => boolean };
type Row = { key: string; label: string; icon?: typeof PenLine; more?: boolean; disabled?: boolean; run: () => void };

const contains = (n: Proposition, needle: string) =>
  n.name.toLowerCase().includes(needle) || n.statement.toLowerCase().includes(needle);

/** What can go with a message. Opened by its button it takes the keyboard;
    opened by typing @, the message box keeps it, passes its keys on through
    `keys`, and what follows the @ (`typed`) finds propositions. */
export function AttachMenu({
  keys,
  typed,
  attached,
  onPick,
  onPad,
  onActive,
}: {
  keys?: Ref<MenuKeys>;
  typed?: string;
  attached: Proposition[];
  onPick: (node: Proposition) => void;
  /** Opens the pad to draw or plot. Left out where there is none. */
  onPad?: (tool: Tool) => void;
  /** The list and the row the keyboard is on, for the message box to name. */
  onActive?: (list: string, row?: string) => void;
}) {
  const id = useId();
  const inline = typed !== undefined;
  const [inside, setInside] = useState(false);
  const [query, setQuery] = useState("");
  const q = (inline ? typed : query).trim();
  const finding = inside || (inline && !!q);
  const { nodes, searching, error } = useFound(q, attached, inline, finding);
  const full = attached.length >= 10;
  const rows: Row[] = finding
    ? full
      ? []
      : nodes.map((n) => ({ key: n.id, label: n.name, run: () => onPick(n) }))
    : [
        { key: "propositions", label: "Propositions", icon: Waypoints, more: true, disabled: full, run: () => setInside(true) },
        ...(onPad
          ? [
              { key: "drawing", label: "Drawing", icon: PenLine, run: () => onPad("draw") },
              { key: "plot", label: "Plot", icon: ChartSpline, run: () => onPad("plot") },
            ]
          : []),
      ];
  const [at, setAt] = useState(0);
  const active = Math.min(at, rows.length - 1);
  useEffect(() => setAt(0), [q, finding]);
  const list = useRef<HTMLUListElement>(null);
  const row = rows[active] && id + "-" + active;
  useEffect(() => {
    list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active]);
  useEffect(() => onActive?.(id + "-list", row), [onActive, id, row]);
  // Back on the first list, the keyboard goes with it.
  useEffect(() => {
    if (!inline && !inside) list.current?.focus();
  }, [inline, inside]);

  const onKey = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return false;
    const go = (to: number) => (setAt((to + rows.length) % rows.length), true);
    if (rows.length) {
      if (e.key === "ArrowDown") return go(active + 1);
      if (e.key === "ArrowUp") return go(active - 1);
      if ((e.key === "Enter" && !e.shiftKey) || (e.key === "Tab" && inline && !e.shiftKey) || (e.key === "ArrowRight" && rows[active].more)) {
        if (!rows[active].disabled) rows[active].run();
        return true;
      }
    }
    if (inside && !q && (e.key === "ArrowLeft" || (e.key === "Backspace" && !inline))) return (setInside(false), true);
    return false;
  };
  useImperativeHandle(keys, () => ({ onKey }));
  const own = inline ? undefined : (e: KeyboardEvent) => onKey(e) && e.preventDefault();

  // Words after an @ that find nothing are just words.
  const nothing = finding && !rows.length;
  return (
    <div className={cn("flex flex-col p-1", finding ? "w-[min(300px,calc(100vw-20px))]" : "w-48")}>
      {finding && !inline && (
        <div className="mb-1 flex items-center gap-1 border-b pr-2 pb-1">
          <button
            type="button"
            className="grid size-7 flex-none place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground pointer-coarse:size-10"
            aria-label="Back"
            onClick={() => setInside(false)}
          >
            <ChevronLeft className="size-4" />
          </button>
          <input
            className="h-7 min-w-0 flex-1 text-[13.5px] outline-none placeholder:text-faint max-sm:text-base"
            autoFocus
            role="combobox"
            aria-expanded={rows.length > 0}
            aria-controls={id + "-list"}
            aria-activedescendant={row}
            aria-autocomplete="list"
            aria-label="Search propositions to attach"
            placeholder="Search propositions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={own}
          />
          {searching && <Spinner />}
        </div>
      )}
      <ul
        ref={list}
        className="max-h-[min(232px,40dvh)] overflow-y-auto outline-none"
        role="listbox"
        id={id + "-list"}
        aria-label={finding ? "Propositions" : "Attach"}
        aria-activedescendant={finding ? undefined : row}
        tabIndex={finding ? undefined : -1}
        onKeyDown={finding ? undefined : own}
      >
        {rows.map((r, i) => (
          <li
            key={r.key}
            id={id + "-" + i}
            className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[13.5px] aria-disabled:opacity-50 aria-selected:bg-accent pointer-coarse:min-h-11"
            role="option"
            aria-selected={i === active}
            aria-disabled={r.disabled || undefined}
            onPointerMove={() => setAt(i)}
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => !r.disabled && r.run()}
          >
            {r.icon && <r.icon className="size-4 flex-none text-muted-foreground" aria-hidden="true" />}
            <span className="min-w-0 flex-1 truncate">{r.label}</span>
            {r.more && <ChevronRight className="size-4 flex-none text-faint" aria-hidden="true" />}
          </li>
        ))}
      </ul>
      {nothing && !searching && (
        <p className="px-2.5 py-1.5 text-[13px] text-muted-foreground" role={error ? "alert" : "status"}>
          {full
            ? "Ten propositions are attached, the most a message can take."
            : error || (q ? `No propositions match “${q}”.` : "No propositions to attach yet.")}
        </p>
      )}
    </div>
  );
}

/** Propositions matching `q`, or the newest. Those in the loaded graph show at
    once; a search field also asks the server, which finds by meaning. */
function useFound(q: string, attached: Proposition[], inline: boolean, on: boolean) {
  const graph = useApp((s) => s.graph);
  const [found, setFound] = useState<Proposition[]>();
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setFound(undefined);
    setError("");
    setSearching(false);
    if (!q || inline || !on) return;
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
  }, [q, inline, on]);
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
