"use client";

// The graph view: its canvas (lib/graph-engine.ts) and the controls around it.
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import {
  Group,
  Library,
  Maximize,
  Minus,
  Pause,
  Play,
  Plus,
  Scan,
  Settings,
  Square,
  SquarePen,
  WandSparkles,
} from "lucide-react";
import { cn } from "cn";
import { EmptyState } from "@/components/empty-state";
import { ViewHeader } from "@/components/shell/view-header";
import { Spinner } from "@/components/spinner";
import { Statement } from "@/components/statement";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { ViewLink } from "@/components/view-link";
import { parseOrigin } from "@/lib/api";
import { accents, resolvedTheme, useAppearance } from "@/lib/appearance";
import { plural } from "@/lib/format";
import {
  bands,
  colouring,
  defaults,
  filter,
  isNote,
  loadSettings,
  network,
  orderSources,
  palette,
  saveSettings,
  withNotes,
  type GraphSettings as Options,
} from "@/lib/graph-data";
import { graphEngine, narrowQuery, type GraphEngine } from "@/lib/graph-engine";
import { href, navigate } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { linkToNote } from "@/lib/library";
import { ensureGraph, loadGraph, useApp, watchGraph, working } from "@/lib/store";
import { GraphButton } from "./graph-button";
import { GraphSearch } from "./graph-search";
import { GraphSettings } from "./graph-settings";
import { GraphSheet } from "./graph-sheet";
import { HoverCard } from "./hover-card";
import { NodeDetail } from "./node-detail";
import { useMedia } from "./use-media";
import "./graph.css";

const barButton = "size-8 rounded-[7px] p-1.5";
/** Large touch targets, on the side of the thumb. */
const compactBar =
  "absolute right-2.5 flex items-center overflow-hidden rounded-[13px] border border-(--graph-hair) bg-(--graph-side) shadow-[0_2px_10px_#0002]";

export default function GraphView({ nodeId }: { nodeId?: string }) {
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
  const empty = graph && !graph.nodes.length && !graph.notes?.length;
  // The default accent is darker on white, where thin lines need the contrast.
  const deep = resolvedTheme(appearance) === "light" && appearance.accent === accents[0][1];
  return (
    <section
      className="graph-theme relative flex overflow-hidden max-sm:[&_header>div:has(>h1)]:sr-only max-sm:[&_header>div:has([role=combobox])]:flex-1"
      data-deep-accent={deep || undefined}
    >
      <div className="relative flex min-w-0 flex-1 flex-col">
        <ViewHeader title={<h1>Graph</h1>}>
          {!empty && graph && <GraphSearch onMatches={setMatches} input={search} />}
        </ViewHeader>
        {!graph && !error && (
          <div className="m-auto flex items-center justify-center gap-2.5 p-10 text-muted-foreground" role="status">
            <Spinner /> Loading your graph…
          </div>
        )}
        {!graph && error && (
          <EmptyState
            title="Couldn’t load your graph"
            actions={
              <Button variant="outline" onClick={() => void loadGraph()}>
                Try again
              </Button>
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
                <Button onClick={() => startChat()}>
                  <SquarePen /> New chat
                </Button>
                <Button variant="outline" asChild>
                  <ViewLink to={{ view: "sources" }}>
                    <Library /> Open Library
                  </ViewLink>
                </Button>
              </>
            }
          >
            {working(graph)
              ? "Your notes and answers are being read. Anything added will appear here."
              : "Answer questions in a chat, and the ideas you show you understand appear here. So do your notes, linked to the claims they make."}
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
  const [o, setSettings] = useState(loadSettings);
  const [panel, setPanel] = useState(false);
  const [sections, expand] = useState<Record<string, boolean>>({ Filters: true });
  const [menu, setMenu] = useState<string>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [held, setHeld] = useState<Held>();
  const [over, setOver] = useState<string>();
  const pointer = useRef({ x: 0, y: 0 });
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<GraphEngine>(null);
  const mounted = useRef(false);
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
      if (origin.kind === "note") return graph.notes?.find((n) => n.id === origin.id)?.name || "Deleted note";
      if (origin.kind === "source") return index?.sources.get(origin.id)?.name || "Deleted note";
      return chats?.find((c) => c.id === origin.id)?.title || "Chat";
    };
    order.current = orderSources(graph.nodes, order.current);
    const propositions = network(graph.nodes, graph.chains, order.current, name);
    return { all: withNotes(propositions, graph, order.current), sources: order.current.map(name) };
  }, [graph, index, chats]);
  const data = useMemo(() => filter(all, o, nodeId), [all, o.search, o.orphans, o.notes, nodeId]);
  const count = Math.ceil(data.items.length * progress);
  const notes = data.items.filter((n) => n.note).length;
  const arguments_ = data.chains.filter((c) => !isNote(c.premises[0])).length;
  // Like paper: quieter than any proposition, whatever colours those have.
  const theme = resolvedTheme(useAppearance());
  const drawnWith = useMemo(() => colouring(o, theme === "light" ? "#c9c5bb" : "#5d5a54"), [o, theme]);

  const activate = useRef<(key: string | undefined, tab: boolean) => void>(null);
  activate.current = (key, tab) => {
    if (key && tab) window.open(href(isNote(key) ? linkToNote(key) : { view: "graph", nodeId: key }), "_blank", "noopener");
    else if (isNote(key)) navigate(linkToNote(key!));
    else if (key || nodeId) open(key);
  };
  useEffect(() => {
    // In development React runs this, its cleanup and this again. The engine
    // goes only if the canvas really has, so it never starts over.
    mounted.current = true;
    engine.current ??= graphEngine(
      canvas.current!,
      (key, tab) => activate.current?.(key, tab),
      (key) => {
        setHeld({ key });
        setPlaying(false);
      },
      setOver,
    );
    return () => {
      mounted.current = false;
      queueMicrotask(() => {
        if (mounted.current) return;
        engine.current?.dispose();
        engine.current = null;
      });
    };
  }, []);
  useEffect(() => {
    engine.current?.cover(nodeId && !phone ? 384 : 0, nodeId && phone ? innerHeight * 0.55 : 0);
  }, [nodeId, phone]);
  const drawn = useRef(false);
  useEffect(() => {
    const e = engine.current!;
    e.update(data, drawnWith, nodeId || "");
    // Go to a proposition opened from outside the canvas once it's here.
    if (nodeId && seen.current !== nodeId && e.has(nodeId)) {
      e.centre(nodeId, !drawn.current);
      seen.current = nodeId;
    }
    if (!nodeId) seen.current = undefined;
    drawn.current = true;
  }, [data, drawnWith, nodeId]);
  useEffect(() => engine.current?.match(matches), [matches]);
  useEffect(() => engine.current?.show(progress < 1 ? count : Infinity), [count, progress]);
  useEffect(() => saveSettings(o), [o]);
  useEffect(() => {
    // The settings and the details take the same corner.
    if (nodeId && !compact) setPanel(false);
  }, [nodeId, compact]);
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
  const showSettings = (show: boolean) => {
    if (show && nodeId && !compact) open(undefined);
    setPanel(show);
  };
  const patch = (changes: Partial<Options>) => setSettings((s) => ({ ...s, ...changes }));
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
    if (isNote(key)) return [["Open note", () => navigate(linkToNote(key!))]];
    return node
      ? [
          ["Open", () => open(node.id)],
          ["Ask about this", () => startChat([node])],
        ]
      : [
          ["Search propositions", browse],
          ["Fit graph to view", () => engine.current?.fit()],
          ["Graph settings", () => showSettings(true)],
        ];
  };
  const icon = compact ? "size-[19px]" : "size-6 w-[17px]";
  const barTool = "size-11 touch-manipulation rounded-none p-0";
  const zoomButton = cn(
    barTool,
    "not-first:border-(--graph-hair) [@media(height>520px)]:not-first:border-t",
  );
  const cornerButton = compact ? barTool : "size-[30px] rounded-[7px] p-1 not-aria-pressed:text-(--graph-dim)";
  const cornerIcon = compact ? "size-[19px]" : "size-4";
  // Beyond the palette, sources share the plain colour.
  const legend = o.sources && !o.recall && sources.length > 1 ? sources.slice(0, palette.length) : [];
  const groupButton = (
    <GraphButton
      className={compact ? barTool : barButton}
      aria-label="Group by source"
      aria-pressed={o.sources && !o.recall}
      onClick={() => patch({ sources: o.recall || !o.sources, recall: false })}
      title="Group propositions by the source they came from"
    >
      <Group className={icon} />
    </GraphButton>
  );
  const settings = panel && (
    <GraphSettings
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
  const noteName = (key: string) => index?.sources.get(key)?.name ?? graph.notes?.find((n) => n.id === key)?.name;
  const player = playing || progress < 1;
  return (
    <div className="graph-surface @container relative min-h-0 flex-1 text-[13px] leading-[normal] text-(--graph-ink) select-none">
      <ContextMenu onOpenChange={setMenuOpen}>
        <ContextMenuTrigger asChild>
          <canvas
            ref={canvas}
            className="absolute inset-0 block size-full cursor-grab touch-none outline-none [-webkit-touch-callout:none] focus-visible:shadow-[inset_0_0_0_1px_var(--graph-accent)]"
            tabIndex={0}
            role="img"
            aria-label={
              "Knowledge graph with " +
              plural(graph.nodes.length, "proposition") +
              (notes ? ", " + plural(notes, "note") : "") +
              " and " +
              plural(graph.chains.length, "chain") +
              "."
            }
            aria-describedby={hint}
            aria-keyshortcuts="Enter /"
            data-nodes={progress < 1 ? count : data.items.length - notes}
            data-chains={arguments_}
            data-notes={notes}
            onKeyDown={(e) => {
              if (e.ctrlKey || e.metaKey || e.altKey) return;
              if (e.key === "Enter" || e.key === "/") {
                e.preventDefault();
                browse();
              } else if (e.key === "Escape" && nodeId) open(undefined);
            }}
            onPointerMove={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              pointer.current = { x: e.clientX - r.left, y: e.clientY - r.top };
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
        </ContextMenuTrigger>
        <ContextMenuContent onCloseAutoFocus={runChosen}>
          {actions(menu).map(([name, run]) => (
            <ContextMenuItem key={name} onSelect={() => (chosen.current = run)}>
              {name}
            </ContextMenuItem>
          ))}
        </ContextMenuContent>
      </ContextMenu>
      <HoverCard text={over && over !== nodeId && !menuOpen ? index?.nodes.get(over)?.statement : undefined} at={pointer.current} />
      <p id={hint} className="sr-only">
        Search to find a proposition or a note. With the graph focused, arrow keys pan, plus and minus zoom, and 0 fits everything
        in view.
      </p>
      {!data.items.length && (
        <p className="pointer-events-none absolute top-1/2 w-full px-[18px] text-center text-(--graph-dim)">
          No propositions match the filter
        </p>
      )}
      <p
        className="pointer-events-none absolute top-[18px] left-[17px] text-[11.5px] tracking-[0.005em] whitespace-nowrap text-(--graph-dim) tabular-nums [@container(width<=240px)]:hidden"
        aria-live="polite"
      >
        <span className="text-(--graph-muted)">
          {playing || progress < 1
            ? plural(count, notes ? "item" : "proposition")
            : plural(data.items.length - notes, "proposition")}
        </span>{" "}
        <b className="mx-[5px]">·</b> {plural(arguments_, "chain")}
        {notes > 0 && (
          <>
            {" "}
            <b className="mx-[5px]">·</b> {plural(notes, "note")}
          </>
        )}
        {working(graph) && " · Adding more…"}
      </p>
      {!compact && !playing && (
        <div
          className="absolute bottom-[41px] left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-[12px] border border-(--graph-edge) bg-(--graph-pop) p-1 shadow-(--graph-shadow)"
          role="toolbar"
          aria-label="Graph view"
        >
          <GraphButton
            className={barButton}
            aria-label="Zoom out"
            title="Zoom out (−)"
            onClick={() => engine.current?.magnify(1 / 1.4)}
          >
            <Minus className={icon} />
          </GraphButton>
          <GraphButton
            className={barButton}
            aria-label="Zoom in"
            title="Zoom in (+)"
            onClick={() => engine.current?.magnify(1.4)}
          >
            <Plus className={icon} />
          </GraphButton>
          <span className="mx-[5px] h-[15px] w-px bg-(--graph-hair)" />
          <GraphButton
            className={barButton}
            aria-label="Fit graph to view"
            title="Fit to view (0)"
            onClick={() => engine.current?.fit()}
          >
            <Scan className={icon} />
          </GraphButton>
          {groupButton}
        </div>
      )}
      {compact && !player && !(nodeId && phone) && (
        <div
          className={cn(
            compactBar,
            "bottom-[calc(36px+env(safe-area-inset-bottom))] flex-col [@media(max-height:520px)]:bottom-7 [@media(max-height:520px)]:flex-row",
          )}
        >
          <GraphButton className={zoomButton} aria-label="Zoom in" onClick={() => engine.current?.magnify(1.4)}>
            <Plus className={icon} />
          </GraphButton>
          <GraphButton className={zoomButton} aria-label="Zoom out" onClick={() => engine.current?.magnify(1 / 1.4)}>
            <Minus className={icon} />
          </GraphButton>
        </div>
      )}
      {(!panel || compact) && (
        <div className={cn(compact ? compactBar : "absolute right-3 flex gap-[3px]", "top-2.5")}>
          <GraphButton
            className={cornerButton}
            title="Graph settings"
            aria-label="Graph settings"
            onClick={() => showSettings(!panel)}
          >
            <Settings className={cornerIcon} />
          </GraphButton>
          {compact ? (
            <>
              <GraphButton
                className={cornerButton}
                title="Fit to view"
                aria-label="Fit graph to view"
                onClick={() => engine.current?.fit()}
              >
                <Maximize className={cornerIcon} />
              </GraphButton>
              {groupButton}
            </>
          ) : (
            <GraphButton
              className={cornerButton}
              title="Start timelapse animation"
              aria-label="Start timelapse animation"
              onClick={animate}
            >
              <WandSparkles className={cornerIcon} />
            </GraphButton>
          )}
        </div>
      )}
      {legend.length > 0 && !phone && !nodeId && (
        <ul
          className="absolute right-3 bottom-3 grid max-w-[calc(50%-130px)] gap-[5px] rounded-[12px] border border-(--graph-edge) bg-(--graph-pop) px-[11px] py-2 text-xs leading-[normal] [@container(width<=560px)]:hidden"
          aria-label="Sources"
        >
          {legend.map((name, i) => (
            <LegendRow key={i} color={palette[i]} name={name} />
          ))}
          {sources.length > legend.length && <LegendRow name={plural(sources.length - legend.length, "more source")} />}
        </ul>
      )}
      {o.recall && !phone && !nodeId && (
        <ul
          className="absolute right-3 bottom-3 grid gap-[5px] rounded-[12px] border border-(--graph-edge) bg-(--graph-pop) px-[11px] py-2 text-xs leading-[normal] [@container(width<=560px)]:hidden"
          aria-label="How well you know it"
        >
          {bands.map(({ band, color, label }) => (
            <LegendRow key={band} color={color} name={label} />
          ))}
        </ul>
      )}
      {player && (
        <div
          className={cn(
            "absolute left-1/2 flex w-[min(338px,94%)] -translate-x-1/2 items-center gap-1.5 rounded-[9px] border border-(--graph-hair) bg-(--graph-side) text-xs leading-[normal] text-(--graph-muted) shadow-[0_2px_17px_#0003]",
            compact ? "bottom-[calc(35px+env(safe-area-inset-bottom))] px-0.5" : "bottom-[42px] px-1.5 py-1",
          )}
        >
          <GraphButton
            className={compact ? barTool : undefined}
            aria-label={playing ? "Pause animation" : "Resume animation"}
            onClick={animate}
          >
            {playing ? <Pause className={icon} /> : <Play className={icon} />}
          </GraphButton>
          <input
            className="m-0.5 min-w-0 flex-1 accent-(--graph-accent)"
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
          <GraphButton
            className={compact ? barTool : undefined}
            aria-label="Stop animation"
            onClick={() => {
              setPlaying(false);
              setProgress(1);
            }}
          >
            <Square className={icon} />
          </GraphButton>
        </div>
      )}
      {compact && settings ? (
        <GraphSheet title="Graph settings" closeLabel="Close graph settings" close={() => setPanel(false)}>
          {settings}
        </GraphSheet>
      ) : (
        settings
      )}
      {held && (
        <GraphSheet
          title={(held.key && (index?.nodes.get(held.key)?.name ?? noteName(held.key))) || "Graph"}
          closeLabel="Close graph actions"
          close={() => setHeld(undefined)}
          closed={runChosen}
        >
          <div className="overflow-auto overscroll-contain">
            {held.key && (
              <p className="mb-2.5 wrap-anywhere text-(--graph-muted)">
                <Statement text={index?.nodes.get(held.key)?.statement ?? ""} />
              </p>
            )}
            {actions(held.key).map(([name, run]) => (
              <GraphButton
                key={name}
                className="min-h-11 w-full touch-manipulation justify-start rounded-none border-t border-(--graph-hair) px-1.5 text-[15px] text-(--graph-ink)"
                onClick={() => {
                  chosen.current = run;
                  setHeld(undefined);
                }}
              >
                {name}
              </GraphButton>
            ))}
          </div>
        </GraphSheet>
      )}
    </div>
  );
}

const LegendRow = ({ color, name }: { color?: string; name: string }) => (
  <li className="flex min-w-0 items-center gap-2">
    <i className="size-[9px] flex-none rounded-full bg-(--graph-node)" style={{ background: color }} />
    <span className="max-w-60 truncate text-(--graph-muted)">{name}</span>
  </li>
);

function GraphMark() {
  return (
    <svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true" className="inline align-baseline">
      <path
        className="fill-none stroke-current stroke-2 opacity-60"
        d="M14 46 L30 30 M14 18 L30 30 M30 30 L50 22 M30 30 L46 48"
      />
      <circle cx="14" cy="46" r="5" className="fill-brand" />
      <circle cx="14" cy="18" r="4" className="fill-brand" />
      <circle cx="30" cy="30" r="2.5" className="fill-current" />
      <circle cx="50" cy="22" r="6" className="fill-brand" />
      <circle cx="46" cy="48" r="4" className="fill-brand" />
    </svg>
  );
}
