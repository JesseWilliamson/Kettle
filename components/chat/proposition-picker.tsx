"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Statement } from "@/components/statement";
import { api, failure, type Proposition } from "@/lib/api";
import { getApp, rememberAll, useApp } from "@/lib/store";

/** Finds propositions in the graph to attach to a message. */
export function PropositionPicker({ attached, onPick }: { attached: Proposition[]; onPick: (node: Proposition) => void }) {
  const id = useId();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<Proposition[]>();
  const [status, setStatus] = useState<"idle" | "searching" | "error">("idle");
  const [error, setError] = useState("");
  const [active, setActive] = useState(0);
  const graph = useApp((s) => s.graph);
  const q = query.trim();
  useEffect(() => {
    setFound(undefined);
    if (!q) return setStatus("idle");
    setStatus("searching");
    let live = true;
    const t = setTimeout(() => {
      api.search(q, 8).then(
        (nodes) => {
          if (!live) return;
          rememberAll(nodes);
          setFound(nodes);
          setStatus("idle");
        },
        (e) => {
          if (!live) return;
          setError(failure(e, "Search isn’t available right now."));
          setStatus("error");
        },
      );
    }, 220);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  // Instant matches from the loaded graph fill in while the server searches.
  const results = useMemo(() => {
    const taken = new Set(attached.map((a) => a.id));
    const nodes = graph?.nodes || [];
    let local: Proposition[];
    if (!q) local = [...nodes].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6);
    else {
      const needle = q.toLowerCase();
      local = nodes
        .filter((n) => n.name.toLowerCase().includes(needle) || n.statement.toLowerCase().includes(needle))
        .slice(0, 8);
    }
    const merged = [...(found || []), ...local];
    const seen = new Set<string>();
    return merged.filter((n) => !taken.has(n.id) && !seen.has(n.id) && seen.add(n.id)).slice(0, 8);
  }, [found, graph, q, attached]);
  useEffect(() => setActive(0), [results]);
  const pick = (n?: Proposition) => n && onPick(n);
  const empty = !getApp().graph?.nodes.length && !q;
  return (
    <>
      <div className="flex items-center gap-2 border-b px-2 pt-1 pb-2.5">
        <Search className="size-4 text-muted-foreground" aria-hidden="true" />
        <input
          className="h-[30px] min-w-0 flex-1 text-[14.5px] outline-none"
          autoFocus
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={id + "-list"}
          aria-activedescendant={results.length ? id + "-" + active : undefined}
          aria-autocomplete="list"
          aria-label="Search propositions to attach"
          placeholder="Search your graph"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(results.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(results[active]);
            }
          }}
        />
        {status === "searching" && <Spinner />}
      </div>
      {!q && results.length > 0 && <p className="mx-2.5 mt-2.5 mb-0.5 text-xs font-[550] text-faint">Recently added</p>}
      <ul className="my-1 max-h-[min(320px,50vh)] overflow-y-auto" role="listbox" id={id + "-list"} aria-label="Propositions">
        {results.map((n, i) => (
          <li
            key={n.id}
            id={id + "-" + i}
            className="flex cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-2 aria-selected:bg-accent"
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
      {status === "error" && (
        <p className="p-2.5 text-[13px] text-muted-foreground" role="alert">
          {error}
        </p>
      )}
      {q && status === "idle" && !results.length && (
        <p className="p-2.5 text-[13px] text-muted-foreground" role="status">
          No propositions match “{q}”.
        </p>
      )}
      {empty && (
        <p className="p-2.5 text-[13px] text-muted-foreground">Your graph is empty. It fills as you answer questions in chats and import files.</p>
      )}
      <p className="mt-1 border-t px-2.5 pt-2 pb-1 text-xs text-faint">Replies take attached propositions into account.</p>
    </>
  );
}
