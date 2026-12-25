import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Group, Library, Maximize, Minus, Plus, Search, SquarePen, X } from "lucide-react";
import { preferences } from "../../account";
import { api, parseOrigin, type Proposition } from "./api";
import { useAppearance, resolvedTheme } from "./appearance";
import { GraphEngine, groupColor, type GraphInput } from "./graphEngine";
import { NodeDetail } from "./NodeDetail";
import { href, navigate } from "./route";
import { startChat } from "./sessions";
import { ViewHeader } from "./shell";
import { ensureGraph, loadGraph, rememberAll, useApp, watchGraph, working } from "./store";
import { EmptyState, Spinner, plural, useMedia } from "./ui";

const clusterKey = "fillament:graph-groups";

export function GraphView({ nodeId }: { nodeId?: string }) {
  const graph = useApp((s) => s.graph);
  const index = useApp((s) => s.index);
  const error = useApp((s) => s.graphError);
  const chats = useApp((s) => s.chats);
  const appearance = useAppearance();
  const theme = resolvedTheme(appearance);
  const [cluster, setCluster] = useState(() => preferences.getItem(clusterKey) !== "off");
  const [settling, setSettling] = useState(false);
  const [matches, setMatches] = useState<Set<string> | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<GraphEngine>(null);
  // Picking a node on the canvas shouldn't fly the camera to it.
  const clicked = useRef<string | null>(null);
  const phone = useMedia("(max-width: 639px)");
  const overlayPanel = useMedia("(max-width: 1099px)");
  const hint = useId();
  useEffect(() => {
    void ensureGraph(8000);
    watchGraph(true);
    return () => watchGraph(false);
  }, []);
  // Each proposition is grouped by the source it first came from.
  const input = useMemo<GraphInput | undefined>(() => {
    if (!graph) return;
    const sizes = new Map<string, number>();
    const first = (n: Proposition) => n.provenance[0]?.source || "";
    for (const n of graph.nodes) sizes.set(first(n), (sizes.get(first(n)) || 0) + 1);
    const order = [...sizes.keys()].sort((a, b) => sizes.get(b)! - sizes.get(a)! || a.localeCompare(b));
    const slot = new Map(order.map((k, i) => [k, i]));
    const name = (key: string) => {
      const origin = parseOrigin(key);
      if (!origin) return "Unknown source";
      if (origin.kind === "source") return index?.sources.get(origin.id)?.name || "Deleted source";
      return chats?.find((c) => c.id === origin.id)?.title || "Chat";
    };
    return {
      nodes: graph.nodes.map((n) => ({ id: n.id, name: n.name, group: slot.get(first(n))! })),
      chains: graph.chains,
      groups: order.map(name),
    };
  }, [graph, index, chats]);
  useEffect(() => {
    if (!canvas.current || !input?.nodes.length) return;
    const e = new GraphEngine(canvas.current, {
      select: (id) => {
        clicked.current = id;
        navigate(id ? { view: "graph", nodeId: id } : { view: "graph" }, { replace: !id });
      },
      settle: setSettling,
    });
    engine.current = e;
    return () => {
      e.destroy();
      engine.current = null;
    };
  }, [!!input?.nodes.length]);
  useEffect(() => {
    if (input?.nodes.length) engine.current?.setData(input, cluster);
  }, [input, cluster]);
  useEffect(() => {
    engine.current?.setMatches(matches);
  }, [matches]);
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    e.setInset({ right: nodeId && overlayPanel && !phone ? 380 : 0, bottom: nodeId && phone ? innerHeight * 0.55 : 0 });
    e.setSelected(nodeId ?? null);
    if (nodeId) {
      const local = clicked.current === nodeId;
      clicked.current = null;
      // Wait a frame so a fresh layout has positions to fly to.
      const t = setTimeout(() => (local ? e.reveal(nodeId) : e.focus(nodeId)), 60);
      return () => clearTimeout(t);
    }
  }, [nodeId, input, overlayPanel, phone]);
  const empty = graph && !graph.nodes.length;
  const legend = input && cluster && input.groups.length > 1 ? input.groups.slice(0, 8) : [];
  return (
    <section className="fa-graph" data-detail={nodeId ? "open" : undefined}>
      <div className="fa-graph-stage">
        <ViewHeader overlay title={<h1>Graph</h1>}>
          {!empty && graph && <GraphSearch onMatches={setMatches} />}
        </ViewHeader>
        {!graph && !error && (
          <div className="fa-center" role="status">
            <Spinner /> Loading your graph…
          </div>
        )}
        {!graph && error && (
          <EmptyState
            title="Couldn’t load your graph"
            actions={
              <button className="fa-btn" onClick={() => void loadGraph()}>
                Try again
              </button>
            }
          >
            {error}
          </EmptyState>
        )}
        {empty && (
          <EmptyState
            icon={<GraphMark />}
            title={working(graph) ? "Your graph is on its way" : "Your graph is empty"}
            actions={
              <>
                <button className="fa-btn fa-btn-primary" onClick={() => startChat()}>
                  <SquarePen /> New chat
                </button>
                <a className="fa-btn" href={href({ view: "sources" })}>
                  <Library /> Import sources
                </a>
              </>
            }
          >
            {working(graph)
              ? "Your files and answers are being read. Anything added will appear here."
              : "Answer questions in a chat, and the ideas you show you understand appear here. So do the key claims in files you import, linked to the reasons that support them."}
          </EmptyState>
        )}
        {!!input?.nodes.length && (
          <>
            <canvas
              ref={canvas}
              className="fa-graph-canvas"
              tabIndex={0}
              role="img"
              aria-label={
                "Knowledge graph with " +
                plural(graph!.nodes.length, "proposition") +
                " and " +
                plural(graph!.chains.length, "chain") +
                "."
              }
              aria-describedby={hint}
              data-nodes={graph!.nodes.length}
              data-chains={graph!.chains.length}
            />
            <p id={hint} className="fa-sr">
              Search to find a proposition. With the graph focused, arrow keys pan, plus and minus zoom, and 0 fits
              everything in view.
            </p>
            <div className="fa-graph-tools" role="toolbar" aria-label="Graph view">
              <button
                className="fa-tool"
                aria-pressed={cluster}
                onClick={() => {
                  setCluster(!cluster);
                  preferences.setItem(clusterKey, cluster ? "off" : "on");
                }}
                title="Group propositions by the source they came from"
              >
                <Group />
                <span>Group by source</span>
              </button>
              <span className="fa-tool-sep" />
              <button className="fa-tool" aria-label="Zoom out" title="Zoom out (−)" onClick={() => engine.current?.zoomBy(1 / 1.4)}>
                <Minus />
              </button>
              <button className="fa-tool" aria-label="Zoom in" title="Zoom in (+)" onClick={() => engine.current?.zoomBy(1.4)}>
                <Plus />
              </button>
              <button className="fa-tool" aria-label="Fit graph to view" title="Fit to view (0)" onClick={() => engine.current?.fit()}>
                <Maximize />
              </button>
            </div>
            <div className="fa-graph-foot">
              {legend.length > 0 && !phone && (
                <ul className="fa-legend" aria-label="Sources">
                  {legend.map((name, g) => (
                    <li key={g}>
                      <i style={{ background: groupColor(g, theme) }} />
                      <span>{name}</span>
                    </li>
                  ))}
                  {input.groups.length > 8 && (
                    <li>
                      <i style={{ background: groupColor(99, theme) }} />
                      <span>{plural(input.groups.length - 8, "more source")}</span>
                    </li>
                  )}
                </ul>
              )}
              <p className="fa-graph-stats" aria-live="polite">
                {settling && (
                  <>
                    <Spinner /> Arranging ·{" "}
                  </>
                )}
                {plural(graph!.nodes.length, "proposition")} · {plural(graph!.chains.length, "chain")}
                {working(graph) && " · Adding more…"}
              </p>
            </div>
          </>
        )}
      </div>
      {nodeId && <NodeDetail id={nodeId} onClose={() => navigate({ view: "graph" }, { replace: true })} />}
    </section>
  );
}

function GraphMark() {
  return (
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" className="fa-graph-mark">
      <path d="M14 46 L30 30 M14 18 L30 30 M30 30 L50 22 M30 30 L46 48" />
      <circle cx="14" cy="46" r="5" />
      <circle cx="14" cy="18" r="4" />
      <circle cx="30" cy="30" r="2.5" className="fa-junction" />
      <circle cx="50" cy="22" r="6" />
      <circle cx="46" cy="48" r="4" />
    </svg>
  );
}

/** Finds propositions: names and statements in the loaded graph, then the server's search. */
function GraphSearch({ onMatches }: { onMatches: (ids: Set<string> | null) => void }) {
  const id = useId();
  const graph = useApp((s) => s.graph);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [remote, setRemote] = useState<Proposition[]>([]);
  const input = useRef<HTMLInputElement>(null);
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
  const results = useMemo(() => {
    const seen = new Set<string>();
    return [...local.slice(0, 6), ...remote].filter((n) => !seen.has(n.id) && seen.add(n.id)).slice(0, 8);
  }, [local, remote]);
  useEffect(() => setActive(0), [results]);
  const pick = (n?: Proposition) => {
    if (!n) return;
    setOpen(false);
    navigate({ view: "graph", nodeId: n.id });
  };
  const showList = open && !!q;
  return (
    <div className="fa-graph-search" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <Search aria-hidden="true" />
      <input
        ref={input}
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
            if (query) setQuery("");
            else input.current?.blur();
          }
        }}
      />
      {query && (
        <button
          className="fa-icon-btn"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            input.current?.focus();
          }}
        >
          <X />
        </button>
      )}
      {showList && (
        <div className="fa-popover fa-search-results">
          {results.length > 0 ? (
            <ul role="listbox" id={id} aria-label="Matching propositions">
              {results.map((n, i) => (
                <li
                  key={n.id}
                  id={id + "-" + i}
                  role="option"
                  aria-selected={i === active}
                  onPointerMove={() => setActive(i)}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => pick(n)}
                >
                  <strong>{n.name}</strong>
                  <span>{n.statement}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="fa-picker-note" role="status">
              No propositions match “{query.trim()}”.
            </p>
          )}
          {local.length > 0 && (
            <p className="fa-picker-foot">{plural(local.length, "match", "matches")} highlighted in the graph</p>
          )}
        </div>
      )}
    </div>
  );
}
