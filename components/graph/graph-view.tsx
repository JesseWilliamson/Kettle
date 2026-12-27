"use client";

// The graph view: its canvas (lib/graph-engine.ts) and the controls around it.
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import {
  Library,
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
import { HeaderAccount, SidebarButtons } from "@/components/shell/view-header";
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
  clouds,
  colouring,
  defaults,
  filter,
  isNote,
  loadSettings,
  network,
  saveSettings,
  withNotes,
  type GraphSettings as Options,
} from "@/lib/graph-data";
import { graphEngine, narrowQuery, type GraphEngine, type Spot } from "@/lib/graph-engine";
import { finding, groupsNow, handOver, useGroups } from "@/lib/groups";
import { atWork } from "@/lib/schema/graph";
import { practise } from "@/lib/practice/home";
import { href, navigate } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { linkToNote } from "@/lib/library";
import { deleteNode, ensureGraph, loadGraph, useApp, watchGraph, working } from "@/lib/store";
import { GraphButton } from "./graph-button";
import { GraphKey } from "./graph-key";
import { GraphSearch } from "./graph-search";
import { GraphSettings } from "./graph-settings";
import { GraphSheet } from "./graph-sheet";
import { NodeCard, known, placeCard } from "./node-card";
import { useMedia } from "./use-media";
import "./graph.css";

/** Large touch targets on a surface of their own. */
const pill =
  "flex items-center overflow-hidden rounded-[13px] border border-(--graph-hair) bg-(--graph-side) shadow-[0_2px_10px_#0002]";
/** Fades what passes under text and buttons without a surface. It can't be seen until something does. */
const veil = "graph-veil rounded-lg";
/** The span is the dot of the agents at work: as close to its icon as on a smaller button. */
const pillButton =
  "size-11 touch-manipulation rounded-none p-0 max-sm:size-11 [&>span]:top-2.5 [&>span]:right-2.5 [&>span]:ring-(--graph-side) [&>svg]:size-[19px]";

/**
 * What floats at the top. The view has no bar, so the buttons of the other
 * views' bar are here, in the same places.
 */
function Top({ compact, children, tools, wide, ref }: {
  compact: boolean;
  children?: ReactNode;
  /** At the right end, before the account. */
  tools?: ReactNode;
  /** Leaves the settings below it a column of their own. */
  wide?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      className={cn(
        "pointer-events-none absolute z-5 flex items-center gap-2 [&_button]:pointer-events-auto",
        compact ? "inset-x-[max(10px,env(safe-area-inset-left),env(safe-area-inset-right))] top-[max(10px,env(safe-area-inset-top))] h-[46px]" : "inset-x-3 top-2 h-9",
      )}
    >
      <SidebarButtons className={compact ? cn(pill, "gap-0") : veil} buttons={compact ? cn(pillButton, "text-(--graph-muted)") : undefined} />
      {children}
      <div className={cn("ml-auto flex justify-end", wide && "min-w-60")}>
        <div className={cn("flex items-center gap-0.5", veil)}>
          {tools}
          <HeaderAccount />
        </div>
      </div>
    </div>
  );
}

export default function GraphView({ nodeId }: { nodeId?: string }) {
  const graph = useApp((s) => s.graph);
  const error = useApp((s) => s.graphError);
  const compact = useMedia(narrowQuery);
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
      className="graph-theme graph-surface @container relative flex flex-col overflow-hidden"
      data-deep-accent={deep || undefined}
    >
      <h1 className="sr-only">Graph</h1>
      {(!graph || empty) && <Top compact={compact} />}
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
      {graph && !empty && <GraphCanvas nodeId={nodeId} compact={compact} />}
    </section>
  );
}

type Held = { key?: string };

function GraphCanvas({ nodeId, compact }: { nodeId?: string; compact: boolean }) {
  const graph = useApp((s) => s.graph)!;
  const index = useApp((s) => s.index);
  const chats = useApp((s) => s.chats);
  const [matches, setMatches] = useState<Set<string> | null>(null);
  const [searching, setSearching] = useState(false);
  const search = useRef<HTMLInputElement>(null);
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
  // What floats over the canvas.
  const top = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const settingsBox = useRef<HTMLDivElement>(null);
  // The proposition the camera has already gone to.
  const seen = useRef<string>(undefined);
  const hint = useId();
  const deselect = () => navigate({ view: "graph" }, { replace: true });
  const all = useMemo(() => {
    const name = (key: string) => {
      const origin = parseOrigin(key);
      if (!origin) return "Unknown source";
      if (origin.kind === "note") return graph.notes?.find((n) => n.id === origin.id)?.name || "Deleted note";
      if (origin.kind === "source") return index?.sources.get(origin.id)?.name || "Deleted note";
      return chats?.find((c) => c.id === origin.id)?.title || "Chat";
    };
    return withNotes(network(graph.nodes, graph.chains, name), graph);
  }, [graph, index, chats]);
  const data = useMemo(() => filter(all, o, nodeId), [all, o.search, o.orphans, o.notes, nodeId]);
  const changes = useGroups();
  const groups = useMemo(() => groupsNow(graph.groups, changes), [graph.groups, changes]);
  const drawnData = useMemo(() => ({ ...data, clouds: clouds(groups, data.items) }), [data, groups]);
  const members = useMemo(() => new Map(clouds(groups, all.items).map((c) => [c.id, c.members])), [all, groups]);
  const grouping = useApp((s) => (finding(s) ? "finding" : s.jobs.some((j) => j.kind === "groups" && atWork(j)) ? "sorting" : undefined));
  const adding = useApp((s) => working(graph) && !(grouping && s.jobs.every((j) => j.kind === "groups" || !atWork(j))));
  const count = Math.ceil(data.items.length * progress);
  const notes = data.items.filter((n) => n.note).length;
  const arguments_ = data.chains.filter((c) => !isNote(c.premises[0])).length;
  const theme = resolvedTheme(useAppearance());
  const drawnWith = useMemo(() => colouring(o, theme), [o, theme]);
  const player = playing || progress < 1;
  // Nothing is on its scale before something was tested.
  const tested = useMemo(() => all.items.some((n) => n.known !== undefined), [all]);
  const legend = o.recall !== "off" && tested && <GraphKey by={o.recall} theme={theme} compact={compact} />;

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
      () => {
        const area = canvas.current!.getBoundingClientRect();
        const at = (el: HTMLElement | null) => el?.getBoundingClientRect();
        return {
          top: at(top.current)!.bottom - area.top,
          right: area.right - (at(settingsBox.current)?.left ?? area.right),
          bottom: area.bottom - (at(bar.current)?.top ?? area.bottom),
        };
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
  // Wherever the focus is, / opens the search and Escape lets go of the
  // selection, unless something open or a field has a use for them.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const at = e.target as HTMLElement;
      if (e.defaultPrevented || at.closest("input, [role=menu], [role=dialog], [role=alertdialog]")) return;
      if (e.key === "Escape" && nodeId) deselect();
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        browse();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [nodeId]);
  useEffect(() => engine.current?.rearrange(), [compact, panel, player]);
  const drawn = useRef(false);
  useEffect(() => {
    const e = engine.current!;
    e.update(drawnData, drawnWith, nodeId || "");
    // Go to a proposition opened from outside the canvas once it's here.
    if (nodeId && seen.current !== nodeId && e.has(nodeId)) {
      e.centre(nodeId, !drawn.current);
      seen.current = nodeId;
    }
    if (!nodeId) seen.current = undefined;
    drawn.current = true;
  }, [drawnData, drawnWith, nodeId]);
  useEffect(() => engine.current?.match(matches), [matches]);
  useEffect(() => engine.current?.show(progress < 1 ? count : Infinity), [count, progress]);
  useEffect(() => saveSettings(o), [o]);
  // Once a graph is open, its account takes over the groups this browser kept.
  useEffect(() => {
    if (o.groups.length) void handOver(o.groups).then((taken) => taken && patch({ groups: [] }));
  }, []);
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
    // At once: a phone brings up its keyboard only during the tap.
    flushSync(() => {
      setPlaying(false);
      setSearching(true);
    });
    search.current?.focus();
  };
  const actions = (key?: string): [string, () => void][] => {
    const node = key && index?.nodes.get(key);
    if (isNote(key)) return [["Open note", () => navigate(linkToNote(key!))]];
    return node
      ? [
          ["Ask about this", () => startChat([node])],
          ["Practise this", () => void practise({ length: 5, node: node.id })],
          ["Delete", () => setDeleting(node.id)],
        ]
      : [
          ["Search propositions", browse],
          ["Fit graph to view", () => engine.current?.fit()],
          ["Graph settings", () => setPanel(true)],
        ];
  };
  const icon = compact ? "size-[19px]" : "size-6 w-[17px]";
  const barButton = compact ? pillButton : "size-8 rounded-[7px] p-1.5";
  const settings = panel && (
    <GraphSettings
      o={o}
      groups={groups.map((g) => ({ ...g, count: members.get(g.id)?.length ?? 0 }))}
      busy={changes.asking ? "finding" : grouping}
      patch={patch}
      reset={() => {
        setSettings((s) => ({ ...defaults, groups: s.groups }));
        setPlaying(false);
        setProgress(1);
      }}
      sections={sections}
      expand={expand}
      playing={playing}
      animate={data.items.length ? animate : undefined}
      compact={compact}
      legend={compact && legend}
      close={() => setPanel(false)}
    />
  );
  const noteName = (key: string) => index?.sources.get(key)?.name ?? graph.notes?.find((n) => n.id === key)?.name;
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
  const groupsOf = (id: string) => {
    const names = groups.filter((g) => members.get(g.id)?.includes(id)).map((g) => g.name);
    return names.length ? " In " + names.join(", ") + "." : "";
  };
  return (
    <div className="relative min-h-0 flex-1 text-[13px] leading-[normal] text-(--graph-ink) select-none">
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
              if (e.key === "Enter") {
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
      {pointed && !menuOpen && !held && !player && <NodeCard node={pointed} recall={graph.recall?.[pointed.id]} greys={drawnWith.greys} card={card} spot={spot} />}
      <p className="sr-only" aria-live="polite">
        {selected && `${selected.name}. ${selected.statement} ${known(selected, graph.recall?.[selected.id])}.${groupsOf(selected.id)}`}
      </p>
      <p id={hint} className="sr-only">
        Search to find a proposition or a note. With the graph focused, arrow keys pan, plus and minus zoom, and 0 fits everything
        in view.
        {groups.length > 0 && " Groups: " + groups.filter((g) => g.name.trim()).map((g) => g.name + ", " + plural(members.get(g.id)?.length ?? 0, "proposition")).join("; ") + "."}
      </p>
      {!data.items.length && (
        <p className="pointer-events-none absolute top-1/2 w-full px-[18px] text-center text-(--graph-dim)">
          No propositions match the filter
        </p>
      )}
      <Top
        ref={top}
        compact={compact}
        wide={panel && searching && !compact}
        tools={
          !compact && (
            <>
              <Button
                variant="ghost"
                size="icon"
                className="aria-expanded:bg-(--graph-sel) aria-expanded:text-(--graph-ink)"
                title="Graph settings"
                aria-label="Graph settings"
                aria-expanded={panel}
                onClick={() => setPanel(!panel)}
              >
                <Settings />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                title="Start timelapse animation"
                aria-label="Start timelapse animation"
                disabled={!data.items.length}
                onClick={animate}
              >
                <WandSparkles />
              </Button>
            </>
          )
        }
      >
        {/* On one line: what has no room is left out, from the end. The empty
            first item lets the first count give way too. */}
        <div className="flex min-w-0 flex-1">
          <p
            className={cn(
              "flex h-[22px] min-w-0 flex-wrap overflow-hidden px-[5px] text-[11.5px] leading-[22px] tracking-[0.005em] whitespace-pre text-(--graph-dim) tabular-nums before:h-full before:content-['']",
              veil,
            )}
            aria-live="polite"
          >
            <span className="text-(--graph-muted)">
              {player ? plural(count, notes ? "item" : "proposition") : plural(data.items.length - notes, "proposition")}
            </span>
            {[plural(arguments_, "chain"), notes > 0 && plural(notes, "note"), adding && "Adding more…"].map(
              (part) =>
                part && (
                  <span key={part}>
                    <span className="px-0.5"> · </span>
                    {part}
                  </span>
                ),
            )}
          </p>
        </div>
        <GraphSearch
          unfolded={searching}
          unfold={browse}
          fold={() => setSearching(false)}
          leave={() => canvas.current?.focus({ preventScroll: true })}
          onMatches={setMatches}
          input={search}
          button={compact ? cn(pill, pillButton, "size-[46px] justify-center rounded-[13px] border border-(--graph-hair) text-(--graph-muted) max-sm:size-[46px]") : cn(veil, "-mr-1.5")}
        />
      </Top>
      {!player && (
        <div
          ref={bar}
          className={cn(
            "absolute left-1/2 -translate-x-1/2",
            compact
              ? [pill, "bottom-[max(10px,env(safe-area-inset-bottom))]"]
              : "bottom-3 flex items-center gap-0.5 rounded-[12px] border border-(--graph-edge) bg-(--graph-pop) p-1 shadow-(--graph-shadow)",
          )}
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
          <span className={cn("w-px bg-(--graph-hair)", compact ? "h-5" : "mx-[5px] h-[15px]")} />
          <GraphButton
            className={barButton}
            aria-label="Fit graph to view"
            title="Fit to view (0)"
            onClick={() => engine.current?.fit()}
          >
            <Scan className={icon} />
          </GraphButton>
          {compact && (
            <GraphButton className={barButton} aria-label="Graph settings" onClick={() => setPanel(true)}>
              <Settings className={icon} />
            </GraphButton>
          )}
        </div>
      )}
      {!compact && (settings || legend) && (
        <div
          className={cn(
            "pointer-events-none absolute top-[52px] right-3 bottom-3 z-4 flex flex-col items-end gap-2",
            // The timeline is wider than the buttons it replaces.
            player && "[@container(width<840px)]:bottom-[62px]",
          )}
        >
          {settings && (
            <div ref={settingsBox} className="pointer-events-auto flex min-h-0 flex-col">
              {settings}
            </div>
          )}
          {legend && (
            // On one line with the buttons in the middle.
            <div className={cn("mt-auto mb-2.5 flex-none", player && "[@container(width<840px)]:hidden")}>{legend}</div>
          )}
        </div>
      )}
      {player && (
        <div
          ref={bar}
          className={cn(
            "absolute left-1/2 flex w-[min(338px,calc(100%-20px))] -translate-x-1/2 items-center gap-1.5 text-xs leading-[normal] text-(--graph-muted)",
            compact
              ? [pill, "bottom-[max(10px,env(safe-area-inset-bottom))]"]
              : "bottom-3 h-[42px] rounded-[12px] border border-(--graph-edge) bg-(--graph-pop) px-1.5 shadow-(--graph-shadow)",
          )}
        >
          <GraphButton
            className={compact ? pillButton : undefined}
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
            className={compact ? pillButton : undefined}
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
      {compact && settings && (
        <GraphSheet title="Graph settings" closeLabel="Close graph settings" close={() => setPanel(false)}>
          {settings}
        </GraphSheet>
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
