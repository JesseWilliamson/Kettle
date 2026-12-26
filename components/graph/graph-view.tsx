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
import { Confirm } from "@/components/confirm";
import { Spinner } from "@/components/spinner";
import { Statement } from "@/components/statement";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { ViewLink } from "@/components/view-link";
import { api, parseOrigin } from "@/lib/api";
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
import { graphEngine, narrowQuery, type GraphEngine, type Spot } from "@/lib/graph-engine";
import { href, navigate } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { linkToNote } from "@/lib/library";
import { deleteNode, ensureGraph, loadGraph, useApp, watchGraph, working } from "@/lib/store";
import { GraphButton } from "./graph-button";
import { GraphSearch } from "./graph-search";
import { GraphSettings } from "./graph-settings";
import { GraphSheet } from "./graph-sheet";
import { NodeCard, known, placeCard } from "./node-card";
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
              : "Answer questions in a chat, and the ideas you show you understand appear here, along with ones still to learn. So do ideas you ask to keep, and your notes, linked to the claims they make."}
          </EmptyState>
        )}
        {graph && !empty && <GraphCanvas nodeId={nodeId} matches={matches} search={search} />}
      </div>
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
  const spot = useRef<Spot>(undefined);
  const card = useRef<HTMLDivElement>(null);
  const [deleting, setDeleting] = useState<string>();
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<GraphEngine>(null);
  const mounted = useRef(false);
  const order = useRef<string[]>([]);
  // The proposition the camera has already gone to.
  const seen = useRef<string>(undefined);
  const hint = useId();
  const deselect = () => navigate({ view: "graph" }, { replace: true });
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
    const node = key && index?.nodes.get(key);
    if (isNote(key) && tab) window.open(href(linkToNote(key!)), "_blank", "noopener");
    else if (isNote(key)) navigate(linkToNote(key!));
    else if (node) startChat([node]);
    else if (nodeId) deselect();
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
      (at) => {
        spot.current = at;
        setOver(at?.key);
        // Follows its dot without a render for every frame.
        placeCard(card.current, at);
      },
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
  // An address can name a proposition that's gone, or newer than this graph.
  const missing = !!nodeId && !!index && !index.nodes.has(nodeId);
  // One deleted here is on its way out of the address already.
  const deleted = useRef<string>(undefined);
  useEffect(() => {
    if (!nodeId) deleted.current = undefined;
    if (!missing || deleted.current === nodeId) return;
    let live = true;
    api.node(nodeId!).then(
      (found) => {
        if (!live) return;
        if (found) return void loadGraph();
        toast("That proposition was deleted.");
        navigate({ view: "graph" }, { replace: true });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [missing, nodeId]);
  // Escape lets go of the selection wherever the focus is, unless something
  // open or a field has a use for it.
  useEffect(() => {
    if (!nodeId) return;
    const escape = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement;
      if (e.key !== "Escape" || e.defaultPrevented || at.closest("input, [role=menu], [role=dialog], [role=alertdialog]")) return;
      deselect();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [nodeId]);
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
          ["Ask about this", () => startChat([node])],
          ["Delete", () => setDeleting(node.id)],
        ]
      : [
          ["Search propositions", browse],
          ["Fit graph to view", () => engine.current?.fit()],
          ["Graph settings", () => setPanel(true)],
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
  // Kept while the dialog closes over a proposition that is already gone.
  const doomed = useRef<{ name: string; chains: number }>(undefined);
  const target = deleting && index?.nodes.get(deleting);
  if (target)
    doomed.current = {
      name: target.name,
      chains: (index!.supportedBy.get(target.id)?.length ?? 0) + (index!.supports.get(target.id)?.length ?? 0),
    };
  const pointed = over ? index?.nodes.get(over) : undefined;
  const heldNode = held?.key ? index?.nodes.get(held.key) : undefined;
  const selected = nodeId ? index?.nodes.get(nodeId) : undefined;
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
              }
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
            <ContextMenuItem key={name} variant={name === "Delete" ? "destructive" : "default"} onSelect={() => (chosen.current = run)}>
              {name}
            </ContextMenuItem>
          ))}
        </ContextMenuContent>
      </ContextMenu>
      {pointed && !menuOpen && !held && !player && <NodeCard node={pointed} recall={graph.recall?.[pointed.id]} card={card} spot={spot} />}
      <p className="sr-only" aria-live="polite">
        {selected && `${selected.name}. ${selected.statement} ${known(selected, graph.recall?.[selected.id])}.`}
      </p>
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
      {compact && !player && (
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
            onClick={() => setPanel(!panel)}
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
      {legend.length > 0 && !phone && (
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
      {o.recall && !phone && (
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
      <Confirm
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(undefined)}
        title="Delete this proposition?"
        action="Delete proposition"
        run={async () => {
          const selected = deleting === nodeId;
          if (selected) deleted.current = nodeId;
          try {
            await deleteNode(deleting!);
          } catch (e) {
            deleted.current = undefined;
            throw e;
          }
          if (selected) deselect();
          toast("Proposition deleted.");
        }}
      >
        <p>
          “{doomed.current?.name}” will be removed from your graph
          {doomed.current?.chains ? ", along with " + plural(doomed.current.chains, "chain") + " that use it" : ""}. This can’t be undone.
        </p>
      </Confirm>
      {held && (
        <GraphSheet
          title={(held.key && (index?.nodes.get(held.key)?.name ?? noteName(held.key))) || "Graph"}
          closeLabel="Close graph actions"
          close={() => setHeld(undefined)}
          closed={runChosen}
        >
          <div className="overflow-auto overscroll-contain">
            {heldNode && (
              <p className="mb-2.5 wrap-anywhere text-(--graph-muted)">
                <Statement text={heldNode.statement} />
                <span className="mt-1.5 block text-[13px]">{known(heldNode, graph.recall?.[heldNode.id])}</span>
              </p>
            )}
            {actions(held.key).map(([name, run]) => (
              <GraphButton
                key={name}
                className={cn(
                  "min-h-11 w-full touch-manipulation justify-start rounded-none border-t border-(--graph-hair) px-1.5 text-[15px]",
                  name === "Delete" ? "text-danger" : "text-(--graph-ink)",
                )}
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
