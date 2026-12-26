import { useEffect, useId, useMemo, useState, type RefObject } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Statement } from "@/components/statement";
import { api, type Proposition } from "@/lib/api";
import { plural } from "@/lib/format";
import { linkToNote } from "@/lib/library";
import { navigate } from "@/lib/route";
import { rememberAll, useApp } from "@/lib/store";

type Found = Pick<Proposition, "id" | "name" | "statement"> & { note?: true };
/**
 * Finds notes by name, and propositions: names and statements in the loaded
 * graph, then the server's search. A button until it is asked for.
 */
export function GraphSearch({
  unfolded,
  unfold,
  fold,
  leave,
  onMatches,
  input,
  button,
}: {
  unfolded: boolean;
  /** Opens it with the cursor in it. */
  unfold: () => void;
  fold: () => void;
  /** Hands the focus back to the graph. */
  leave: () => void;
  onMatches: (ids: Set<string> | null) => void;
  input: RefObject<HTMLInputElement | null>;
  /** The button's looks. */
  button: string;
}) {
  const id = useId();
  const graph = useApp((s) => s.graph);
  const [query, setQuery] = useState("");
  const sources = useApp((s) => s.graph?.sources);
  const notes = useApp((s) => s.graph?.notes);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Proposition[]>([]);
  const q = query.trim().toLowerCase();
  const local = useMemo(() => {
    if (!q || !graph) return [];
    const scored: [number, Proposition][] = [];
    for (const n of graph.nodes) {
      const name = n.name.toLowerCase();
      const score = name.startsWith(q)
        ? 3
        : name.includes(q)
          ? 2
          : n.aliases.some((a) => a.toLowerCase().includes(q)) || n.statement.toLowerCase().includes(q)
            ? 1
            : 0;
      if (score) scored.push([score, n]);
    }
    return scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)).map((s) => s[1]);
  }, [q, graph]);
  useEffect(() => {
    onMatches(q ? new Set(local.map((n) => n.id)) : null);
  }, [local, q]);
  useEffect(() => {
    setRemote([]);
    if (q.length < 3) return;
    let live = true;
    const t = setTimeout(
      () =>
        api.search(query.trim(), 8).then(
          (nodes) => {
            if (!live) return;
            rememberAll(nodes);
            setRemote(nodes);
          },
          () => {},
        ),
      260,
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  const results = useMemo((): Found[] => {
    const seen = new Set<string>();
    const written = q ? [...(notes ?? []), ...(sources ?? [])].filter((n) => n.name.toLowerCase().includes(q)).slice(0, 2) : [];
    return [
      ...[...local.slice(0, 6), ...remote].filter((n) => !seen.has(n.id) && seen.add(n.id)).slice(0, 8 - written.length),
      ...written.map((n): Found => ({ id: n.id, name: n.name, statement: "Note", note: true })),
    ];
  }, [local, remote, q, notes, sources]);
  useEffect(() => setActive(0), [results]);
  const pick = (n?: Found) => {
    if (!n) return;
    if (n.note) return navigate(linkToNote(n.id));
    setOpen(false);
    navigate({ view: "graph", nodeId: n.id });
  };
  const showList = open && !!q;
  const end = () => {
    setQuery("");
    setOpen(false);
    fold();
  };
  if (!unfolded)
    return (
      <Button variant="ghost" size="icon" className={button} title="Search (/)" aria-label="Search propositions" onClick={unfold}>
        <Search />
      </Button>
    );
  return (
    <div
      // Over the whole width of a phone.
      className="graph-unfold pointer-events-auto relative flex h-full w-full max-w-[340px] flex-[0_1_340px] items-center gap-1.5 rounded-lg border border-(--graph-edge) bg-(--graph-pop) pr-1 pl-[11px] shadow-(--graph-shadow) focus-within:border-(--graph-accent) max-sm:absolute max-sm:right-0 max-sm:max-w-full max-sm:rounded-[13px]"
      onBlur={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setOpen(false);
        if (!q) end();
      }}
    >
      <Search className="size-4 text-(--graph-dim)" aria-hidden="true" />
      <input
        ref={input}
        className="h-full min-w-0 flex-1 px-0.5 text-sm outline-none placeholder:text-(--graph-dim) max-sm:text-base"
        role="combobox"
        aria-expanded={showList && results.length > 0}
        aria-controls={id}
        aria-activedescendant={showList && results.length ? id + "-" + active : undefined}
        aria-autocomplete="list"
        aria-label="Search propositions"
        placeholder="Search propositions"
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(results.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(results[active]);
          } else if (e.key === "Escape") {
            end();
            leave();
          }
        }}
      />
      <Button
        variant="ghost"
        size="icon"
        className="size-7 max-sm:-mr-1 max-sm:size-11"
        aria-label={query ? "Clear search" : "Close search"}
        onClick={() => {
          if (query) {
            setQuery("");
            input.current?.focus();
          } else {
            end();
            leave();
          }
        }}
      >
        <X />
      </Button>
      {showList && (
        <div className="absolute top-[calc(100%+8px)] right-0 w-[min(400px,calc(100cqw-272px))] animate-pop rounded-[12px] border border-(--graph-edge) bg-(--graph-pop) p-1.5 text-sm shadow-pop max-sm:w-full">
          {results.length > 0 ? (
            <ul
              className="my-1 max-h-[min(320px,50vh)] overflow-y-auto"
              role="listbox"
              id={id}
              aria-label="Matches"
            >
              {results.map((n, i) => (
                <li
                  key={n.id}
                  id={id + "-" + i}
                  className="flex cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-2 aria-selected:bg-(--graph-hover)"
                  role="option"
                  aria-selected={i === active}
                  onPointerMove={() => setActive(i)}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => pick(n)}
                >
                  <strong className="text-[13.5px] font-semibold">{n.name}</strong>
                  <span className="line-clamp-2 text-[12.5px] text-muted-foreground"><Statement text={n.statement} /></span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="p-2.5 text-[13px] text-muted-foreground" role="status">
              No propositions match “{query.trim()}”.
            </p>
          )}
          {local.length > 0 && (
            <p className="mt-1 border-t px-2.5 pt-2 pb-1 text-xs text-faint">
              {plural(local.length, "match", "matches")} highlighted in the graph
            </p>
          )}
        </div>
      )}
    </div>
  );
}
