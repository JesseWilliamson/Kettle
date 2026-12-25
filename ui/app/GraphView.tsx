import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ContextMenu, Dialog } from "radix-ui";
import {
  ArrowUp,
  ChevronDown,
  Group,
  Library,
  Maximize,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scan,
  Search,
  Settings,
  Square,
  SquarePen,
  WandSparkles,
  X,
} from "lucide-react";
import { api, parseOrigin, type Proposition } from "./api";
import { accents, resolvedTheme, useAppearance } from "./appearance";
import {
  defaults,
  filter,
  loadSettings,
  network,
  orderSources,
  palette,
  saveSettings,
  type ColourGroup,
  type GraphSettings,
} from "./graphData";
import { graphEngine, narrowQuery, type GraphEngine } from "./graphEngine";
import { NodeDetail } from "./NodeDetail";
import { href, navigate } from "./route";
import { startChat } from "./sessions";
import { ViewHeader } from "./shell";
import { ensureGraph, loadGraph, rememberAll, useApp, watchGraph, working } from "./store";
import { EmptyState, Spinner, plural, useMedia } from "./ui";

export function GraphView({ nodeId }: { nodeId?: string }) {
  const graph = useApp((s) => s.graph);
  const error = useApp((s) => s.graphError);
  const [matches, setMatches] = useState<Set<string> | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const appearance = useAppearance();
  useEffect(() => {
    void ensureGraph(8000);
    watchGraph(true);
    return () => watchGraph(false);
  }, []);
  const empty = graph && !graph.nodes.length;
  // The default accent is darker on white, where thin lines need the contrast.
  const deep = resolvedTheme(appearance) === "light" && appearance.accent === accents[0][1];
  return (
    <section className="fa-graph" data-detail={nodeId ? "open" : undefined} data-deep-accent={deep || undefined}>
      <div className="fa-graph-stage">
        <ViewHeader title={<h1>Graph</h1>}>
          {!empty && graph && <GraphSearch onMatches={setMatches} input={search} />}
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
        {graph && !empty && <GraphCanvas nodeId={nodeId} matches={matches} search={search} />}
      </div>
      {nodeId && <NodeDetail id={nodeId} onClose={() => navigate({ view: "graph" }, { replace: true })} />}
    </section>
  );
}

type Held = { key?: string };

function GraphCanvas({
  nodeId,
  matches,
  search,
}: {
  nodeId?: string;
  matches: Set<string> | null;
  search: RefObject<HTMLInputElement | null>;
}) {
  const graph = useApp((s) => s.graph)!;
  const index = useApp((s) => s.index);
  const chats = useApp((s) => s.chats);
  const compact = useMedia(narrowQuery);
  const phone = useMedia("(max-width: 639px)");
  const overlayPanel = useMedia("(max-width: 1099px)");
  const [o, setSettings] = useState(loadSettings);
  const [panel, setPanel] = useState(false);
  const [sections, expand] = useState<Record<string, boolean>>({ Filters: true });
  const [menu, setMenu] = useState<string>();
  const [held, setHeld] = useState<Held>();
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<GraphEngine>(null);
  const order = useRef<string[]>([]);
  // The proposition the camera has already gone to, or one picked on the
  // canvas, which needn't move.
  const seen = useRef<string>(undefined);
  const hint = useId();
  const open = (key: string | undefined) => {
    seen.current = key;
    navigate(key ? { view: "graph", nodeId: key } : { view: "graph" }, { replace: !key });
    if (key) engine.current?.reveal(key);
  };
  const { all, sources } = useMemo(() => {
    const name = (key: string) => {
      const origin = parseOrigin(key);
      if (!origin) return "Unknown source";
      if (origin.kind === "source") return index?.sources.get(origin.id)?.name || "Deleted source";
      return chats?.find((c) => c.id === origin.id)?.title || "Chat";
    };
    order.current = orderSources(graph.nodes, order.current);
    return { all: network(graph.nodes, graph.chains, order.current, name), sources: order.current.map(name) };
  }, [graph, index, chats]);
  const data = useMemo(() => filter(all, o, nodeId), [all, o.search, o.orphans, nodeId]);
  const count = Math.ceil(data.items.length * progress);

  const activate = useRef<(key: string | undefined, tab: boolean) => void>(null);
  activate.current = (key, tab) => {
    if (key && tab)
      window.open(location.pathname + location.search + href({ view: "graph", nodeId: key }), "_blank", "noopener");
    else if (key || nodeId) open(key);
  };
  useEffect(() => {
    const e = (engine.current = graphEngine(
      canvas.current!,
      (key, tab) => activate.current?.(key, tab),
      (key) => {
        setHeld({ key });
        setPlaying(false);
      },
    ));
    return () => {
      e.dispose();
      engine.current = null;
    };
  }, []);
  useEffect(() => {
    engine.current?.cover(nodeId && overlayPanel && !phone ? 380 : 0, nodeId && phone ? innerHeight * 0.55 : 0);
  }, [nodeId, overlayPanel, phone]);
  const drawn = useRef(false);
  useEffect(() => {
    const e = engine.current!;
    e.update(data, o, nodeId || "");
    // Go to a proposition opened from outside the canvas once it's here.
    if (nodeId && seen.current !== nodeId && e.has(nodeId)) {
      e.centre(nodeId, !drawn.current);
      seen.current = nodeId;
    }
    if (!nodeId) seen.current = undefined;
    drawn.current = true;
  }, [data, o, nodeId]);
  useEffect(() => engine.current?.match(matches), [matches]);
  useEffect(() => engine.current?.show(progress < 1 ? count : Infinity), [count, progress]);
  useEffect(() => saveSettings(o), [o]);
  useEffect(() => {
    // The settings and the details take the same corner.
    if (nodeId && overlayPanel && !compact) setPanel(false);
  }, [nodeId, overlayPanel, compact]);
  useEffect(() => {
    if (!playing) return;
    const duration = Math.max(3000, Math.min(55000, data.items.length * 135)),
      start = performance.now() - progress * duration;
    const timer = window.setInterval(() => {
      const f = Math.min(1, (performance.now() - start) / duration);
      setProgress(f);
      if (f === 1) setPlaying(false);
    }, 50);
    return () => clearInterval(timer);
  }, [playing, data.items.length]);

  // A chosen action runs once its menu is gone, or closing would take the
  // focus back from what it opened.
  const chosen = useRef<() => void>(undefined);
  const runChosen = (e: Event) => {
    if (!chosen.current) return;
    e.preventDefault();
    chosen.current();
    chosen.current = undefined;
  };
  const patch = (changes: Partial<GraphSettings>) => setSettings((s) => ({ ...s, ...changes }));
  const animate = () => {
    if (progress === 1) setProgress(0);
    setPlaying(!playing);
    setPanel(false);
  };
  const browse = () => {
    setPanel(false);
    setPlaying(false);
    search.current?.focus();
  };
  const actions = (key?: string): [string, () => void][] => {
    const node = key && index?.nodes.get(key);
    return node
      ? [
          ["Open", () => open(node.id)],
          ["Ask about this", () => startChat([node])],
        ]
      : [
          ["Search propositions", browse],
          ["Fit graph to view", () => engine.current?.fit()],
          ["Graph settings", () => setPanel(true)],
        ];
  };
  // Beyond the palette, sources share the plain colour.
  const legend = o.sources && sources.length > 1 ? sources.slice(0, palette.length) : [];
  const groupButton = (
    <button
      aria-label="Group by source"
      aria-pressed={o.sources}
      onClick={() => patch({ sources: !o.sources })}
      title="Group propositions by the source they came from"
    >
      <Group />
    </button>
  );
  const settings = panel && (
    <SettingsPanel
      o={o}
      patch={patch}
      reset={() => {
        setSettings(defaults);
        setPlaying(false);
        setProgress(1);
      }}
      sections={sections}
      expand={expand}
      playing={playing}
      animate={data.items.length ? animate : undefined}
      compact={compact}
      close={() => setPanel(false)}
    />
  );
  return (
    <div className="fa-graph-area" data-compact={compact || undefined}>
      <ContextMenu.Root>
        <ContextMenu.Trigger asChild>
          <canvas
            ref={canvas}
            className="fa-graph-canvas"
            tabIndex={0}
            role="img"
            aria-label={
              "Knowledge graph with " +
              plural(graph.nodes.length, "proposition") +
              " and " +
              plural(graph.chains.length, "chain") +
              "."
            }
            aria-describedby={hint}
            aria-keyshortcuts="Enter /"
            data-nodes={count}
            data-chains={data.chains.length}
            onKeyDown={(e) => {
              if (e.ctrlKey || e.metaKey || e.altKey) return;
              if (e.key === "Enter" || e.key === "/") {
                e.preventDefault();
                browse();
              } else if (e.key === "Escape" && nodeId) open(undefined);
            }}
            onContextMenuCapture={(e) => {
              if ((e.nativeEvent as unknown as PointerEvent).pointerType === "touch" || held) {
                e.preventDefault();
                e.stopPropagation();
                return;
              }
              const r = e.currentTarget.getBoundingClientRect();
              setMenu(engine.current?.hit(e.clientX - r.left, e.clientY - r.top)?.key);
            }}
          />
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content className="fa-menu" onCloseAutoFocus={runChosen}>
            {actions(menu).map(([name, run]) => (
              <ContextMenu.Item key={name} className="fa-menu-item" onSelect={() => (chosen.current = run)}>
                {name}
              </ContextMenu.Item>
            ))}
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      <p id={hint} className="fa-sr">
        Search to find a proposition. With the graph focused, arrow keys pan, plus and minus zoom, and 0 fits everything
        in view.
      </p>
      {!data.items.length && <p className="fa-graph-none">No propositions match the filter</p>}
      <p className="fa-graph-stats" aria-live="polite">
        <span>{plural(playing || progress < 1 ? count : data.items.length, "proposition")}</span> <b>·</b>{" "}
        {plural(data.chains.length, "chain")}
        {working(graph) && " · Adding more…"}
      </p>
      {!compact && !playing && (
        <div className="fa-graph-controls" role="toolbar" aria-label="Graph view">
          <button aria-label="Zoom out" title="Zoom out (−)" onClick={() => engine.current?.magnify(1 / 1.4)}>
            <Minus />
          </button>
          <button aria-label="Zoom in" title="Zoom in (+)" onClick={() => engine.current?.magnify(1.4)}>
            <Plus />
          </button>
          <span className="fa-graph-rule" />
          <button aria-label="Fit graph to view" title="Fit to view (0)" onClick={() => engine.current?.fit()}>
            <Scan />
          </button>
          {groupButton}
        </div>
      )}
      {compact && (
        <div className="fa-graph-zoom">
          <button aria-label="Zoom in" onClick={() => engine.current?.magnify(1.4)}>
            <Plus />
          </button>
          <button aria-label="Zoom out" onClick={() => engine.current?.magnify(1 / 1.4)}>
            <Minus />
          </button>
        </div>
      )}
      {(!panel || compact) && (
        <div className="fa-graph-tools">
          <button title="Graph settings" aria-label="Graph settings" onClick={() => setPanel(!panel)}>
            <Settings />
          </button>
          {compact ? (
            <>
              <button title="Fit to view" aria-label="Fit graph to view" onClick={() => engine.current?.fit()}>
                <Maximize />
              </button>
              {groupButton}
            </>
          ) : (
            <button title="Start timelapse animation" aria-label="Start timelapse animation" onClick={animate}>
              <WandSparkles />
            </button>
          )}
        </div>
      )}
      {legend.length > 0 && !phone && (
        <ul className="fa-legend" aria-label="Sources">
          {legend.map((name, i) => (
            <li key={i}>
              <i style={{ background: palette[i] }} />
              <span>{name}</span>
            </li>
          ))}
          {sources.length > legend.length && (
            <li>
              <i />
              <span>{plural(sources.length - legend.length, "more source")}</span>
            </li>
          )}
        </ul>
      )}
      {(playing || progress < 1) && (
        <div className="fa-graph-player">
          <button aria-label={playing ? "Pause animation" : "Resume animation"} onClick={animate}>
            {playing ? <Pause /> : <Play />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.001}
            value={progress}
            aria-label="Graph timeline"
            onChange={(e) => {
              setPlaying(false);
              setProgress(+e.target.value);
            }}
          />
          <span>
            {count} / {data.items.length}
          </span>
          <button
            aria-label="Stop animation"
            onClick={() => {
              setPlaying(false);
              setProgress(1);
            }}
          >
            <Square />
          </button>
        </div>
      )}
      {compact && settings ? (
        <Sheet title="Graph settings" kind="settings" close={() => setPanel(false)}>
          {settings}
        </Sheet>
      ) : (
        settings
      )}
      {held && (
        <Sheet
          title={(held.key && index?.nodes.get(held.key)?.name) || "Graph"}
          kind="actions"
          close={() => setHeld(undefined)}
          closed={runChosen}
        >
          <div className="fa-graph-actions">
            {held.key && <p>{index?.nodes.get(held.key)?.statement}</p>}
            {actions(held.key).map(([name, run]) => (
              <button
                key={name}
                onClick={() => {
                  chosen.current = run;
                  setHeld(undefined);
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}

/** Filters, colour groups, display and forces. */
function SettingsPanel({
  o,
  patch,
  reset,
  sections,
  expand,
  playing,
  animate,
  compact,
  close,
}: {
  o: GraphSettings;
  patch: (changes: Partial<GraphSettings>) => void;
  reset: () => void;
  sections: Record<string, boolean>;
  expand: (sections: Record<string, boolean>) => void;
  playing: boolean;
  animate?: () => void;
  compact: boolean;
  close: () => void;
}) {
  const toggle = (name: string, k: "orphans" | "sources" | "arrows") => (
    <label>
      {name}
      <input type="checkbox" role="switch" checked={o[k]} onChange={(e) => patch({ [k]: e.target.checked })} />
    </label>
  );
  const slider = (
    name: string,
    k: "fade" | "size" | "thickness" | "center" | "repel" | "link" | "distance",
    min: number,
    max: number,
    step: number | "any",
  ) => (
    <label>
      <span>{name}</span>
      <input
        type="range"
        aria-label={name}
        title={String(o[k])}
        value={o[k]}
        min={min}
        max={max}
        step={step}
        onChange={(e) => patch({ [k]: +e.target.value })}
        onDoubleClick={() => patch({ [k]: defaults[k] })}
      />
    </label>
  );
  const section = (label: string, content: ReactNode) => (
    <section>
      <button
        className="fa-graph-section"
        aria-expanded={!!sections[label]}
        onClick={() => expand({ ...sections, [label]: !sections[label] })}
      >
        <ChevronDown />
        {label}
      </button>
      {sections[label] && <div className="fa-graph-body">{content}</div>}
    </section>
  );
  const group = (i: number, change: Partial<ColourGroup>) =>
    patch({ groups: o.groups.map((g, j) => (i === j ? { ...g, ...change } : g)) });
  return (
    <div
      className="fa-graph-panel"
      role={compact ? undefined : "region"}
      aria-label={compact ? undefined : "Graph settings"}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      {section(
        "Filters",
        <>
          <input
            type="text"
            aria-label="Filter propositions"
            placeholder="Filter propositions…"
            value={o.search}
            onChange={(e) => patch({ search: e.target.value })}
          />
          {toggle("Orphans", "orphans")}
        </>,
      )}
      {section(
        "Groups",
        <>
          {o.groups.map((g, i) => (
            <div className="fa-graph-group" key={i}>
              <input
                type="text"
                aria-label={"Group " + (i + 1) + " search"}
                placeholder="Search propositions…"
                value={g.query}
                onChange={(e) => group(i, { query: e.target.value })}
              />
              <input
                type="color"
                aria-label={"Group " + (i + 1) + " color"}
                value={g.color}
                onChange={(e) => group(i, { color: e.target.value })}
              />
              {i > 0 && (
                <button
                  title="Move group up"
                  onClick={() => {
                    const groups = [...o.groups];
                    groups.splice(i, 1);
                    groups.splice(i - 1, 0, g);
                    patch({ groups });
                  }}
                >
                  <ArrowUp />
                </button>
              )}
              <button title="Remove group" onClick={() => patch({ groups: o.groups.filter((_, j) => i !== j) })}>
                <X />
              </button>
            </div>
          ))}
          <button
            className="fa-graph-action"
            onClick={() =>
              patch({ groups: [...o.groups, { query: "", color: palette[o.groups.length % palette.length] }] })
            }
          >
            <Plus />
            New group
          </button>
          {toggle("Colour by source", "sources")}
        </>,
      )}
      {section(
        "Display",
        <>
          {toggle("Arrows", "arrows")}
          {slider("Text fade threshold", "fade", -3, 3, 0.1)}
          {slider("Node size", "size", 0.1, 5, "any")}
          {slider("Link thickness", "thickness", 0.1, 5, "any")}
          <button className="fa-graph-action" onClick={animate} disabled={!animate}>
            {playing ? <Pause /> : <Play />}
            {playing ? "Pause" : "Animate"}
          </button>
        </>,
      )}
      {section(
        "Forces",
        <>
          {slider("Center force", "center", 0, 1, "any")}
          {slider("Repel force", "repel", 0, 20, "any")}
          {slider("Link force", "link", 0, 1, "any")}
          {slider("Link distance", "distance", 30, 500, 1)}
        </>,
      )}
      <div className="fa-graph-top">
        <button title="Restore default settings" aria-label="Restore default settings" onClick={reset}>
          <RotateCcw />
          {compact && "Restore default settings"}
        </button>
        {!compact && (
          <button aria-label="Close graph settings" onClick={close}>
            <X />
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * A bottom sheet for narrow screens. Only its grip drags, so scrolling and
 * sliders never dismiss it.
 */
function Sheet({
  title,
  close,
  closed,
  children,
  kind,
}: {
  title: string;
  close: () => void;
  closed?: (e: Event) => void;
  children: ReactNode;
  kind: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; time: number; pointer: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    function place() {
      const el = box.current;
      if (!el || !viewport) return;
      el.style.setProperty("--graph-vh", viewport.height + "px");
      el.style.setProperty("--graph-bottom", Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + "px");
    }
    place();
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, []);
  function end(e: PointerEvent) {
    const drag = start.current;
    if (!drag || drag.pointer !== e.pointerId) return;
    const dy = e.clientY - drag.y;
    start.current = null;
    if (box.current) box.current.style.removeProperty("transform");
    if (e.type === "pointerup" && (dy > 82 || (dy > 38 && dy / (e.timeStamp - drag.time) > 0.55))) close();
  }
  return (
    <Dialog.Root open onOpenChange={(v) => !v && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fa-graph-scrim" />
        <Dialog.Content
          ref={box}
          className="fa-graph-sheet"
          data-kind={kind}
          aria-describedby={undefined}
          onKeyDown={(e: KeyboardEvent) => e.stopPropagation()}
          onCloseAutoFocus={closed}
          onOpenAutoFocus={(e) => {
            // Focusing a field would bring up the keyboard.
            e.preventDefault();
            (e.target as HTMLElement).focus({ preventScroll: true });
          }}
        >
          <div
            className="fa-graph-grip"
            aria-hidden="true"
            onPointerDown={(e) => {
              if (start.current) return;
              start.current = { y: e.clientY, time: e.timeStamp, pointer: e.pointerId };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (box.current && start.current?.pointer === e.pointerId)
                box.current.style.transform = "translateY(" + Math.max(0, e.clientY - start.current.y) + "px)";
            }}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
          />
          <div className="fa-graph-sheet-head">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close aria-label={kind === "settings" ? "Close graph settings" : "Close graph actions"}>
              <X />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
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
function GraphSearch({
  onMatches,
  input,
}: {
  onMatches: (ids: Set<string> | null) => void;
  input: RefObject<HTMLInputElement | null>;
}) {
  const id = useId();
  const graph = useApp((s) => s.graph);
  const [query, setQuery] = useState("");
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
