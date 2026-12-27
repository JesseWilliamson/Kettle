"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { cn } from "cn";
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  CircleX,
  Clock,
  Ellipsis,
  Library,
  MessageSquare,
  NotebookPen,
  Plus,
  RotateCw,
  Search,
  SquareKanban,
  SearchCheck,
  SquarePen,
  Trash2,
  Upload,
} from "lucide-react";
import { useMedia } from "@/components/graph/use-media";
import { EmptyState } from "@/components/empty-state";
import { ViewHeader } from "@/components/shell/view-header";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ViewLink } from "@/components/view-link";
import { failure } from "@/lib/api";
import { isImported } from "@/lib/schema/notes";
import { plural, when } from "@/lib/format";
import { readAgain } from "@/lib/imports";
import { newDatabase } from "@/components/database/make";
import { hasTag, isRow, linkTo, mixed, useChatItems, useNoteItems, useTag, type Item } from "@/lib/library";
import { deleteNote, loadNotes, newNote, useNotes } from "@/lib/notes";
import { navigate, type Tab } from "@/lib/route";
import { startChat } from "@/lib/sessions";
import { deleteChat, ensureGraph, loadChats, loadGraph, useApp, watchGraph } from "@/lib/store";
import { Activity, ImportButton, Queue, useImporter } from "./imports";
import { ItemIcon } from "./item-parts";
import { TagFilter } from "./tag-filter";

type Row = Item & { /** Propositions the graph has from it. */ inGraph: number };
const tags = (row: Item) => (row.kind === "note" && row.note.tags) || [];
const origin = (row: Item) => (row.kind === "chat" ? "chat:" : isImported(row.id) ? "src:" : "note:") + row.id;

const columns = [
  { key: "name", label: "Name", className: "w-[42%]" },
  { key: "tags", label: "Tags", className: "w-[24%]" },
  { key: "graph", label: "In your graph", className: "w-[19%]" },
  { key: "at", label: "Last edited", className: "" },
] as const;
type Column = (typeof columns)[number]["key"];
type Sort = { by: Column; down: boolean };
/** Numbers and dates start from the largest, names from A. */
const starts = (by: Column): Sort => ({ by, down: by === "graph" || by === "at" });
const compare = {
  name: (a: Row, b: Row) => a.name.localeCompare(b.name, undefined, { numeric: true }),
  // Those without come last.
  tags: (a: Row, b: Row) => (tags(a)[0] ?? "\uffff").localeCompare(tags(b)[0] ?? "\uffff"),
  graph: (a: Row, b: Row) => a.inGraph - b.inGraph,
  at: (a: Row, b: Row) => a.at.localeCompare(b.at),
};
/** Rows shown before "Show more". */
const page = 200;

export default function LibraryView({ tab }: { tab?: Tab }) {
  const graph = useApp((s) => s.graph);
  const importer = useImporter();
  const [dragging, setDragging] = useState(false);
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort>(starts("at"));
  const chats = useChatItems();
  const notes = useNoteItems();
  const chatsError = useApp((s) => s.chatsError);
  const graphError = useApp((s) => s.graphError);
  const listError = useNotes((s) => s.listError);
  // Chats have no tags, so choosing one shows notes.
  const tag = useTag((s) => s.tag);
  const tagged = tab === "chats" ? undefined : tag;
  useEffect(() => {
    void ensureGraph(5000);
    watchGraph(true);
    return () => watchGraph(false);
  }, []);
  const counts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of graph?.nodes ?? [])
      for (const origin of new Set(node.provenance.map((p) => p.source))) counts.set(origin, (counts.get(origin) ?? 0) + 1);
    return counts;
  }, [graph]);
  const waiting = (tab !== "notes" && !chats && !chatsError) || (tab !== "chats" && !notes && !listError);
  const items = useMemo(
    () =>
      mixed(tab === "notes" || tagged ? [] : chats, tab === "chats" ? [] : tagged ? notes?.filter((n) => hasTag(n.note, tagged)) : notes).map((item): Row => ({
        ...item,
        inGraph: counts.get(origin(item)) ?? 0,
      })),
    [tab, chats, notes, counts, tagged],
  );
  const query = filter.trim().toLowerCase();
  const rows = useMemo(() => {
    const found = items.filter((i) => !query ? tagged || !isRow(i) : i.name.toLowerCase().includes(query) || tags(i).some((t) => t.toLowerCase().includes(query.replace(/^#/, ""))) || (i.kind === "note" && i.note.path?.toLowerCase().includes(query)));
    // Equal rows stay newest first either way.
    return found.sort((a, b) => (sort.down ? -1 : 1) * compare[sort.by](a, b));
  }, [items, query, sort, tagged]);
  const problems = [
    ...(tab !== "notes" && chatsError && !chats ? [{ error: chatsError, retry: loadChats }] : []),
    ...(tab !== "chats" && listError ? [{ error: listError, retry: loadNotes }] : []),
    ...(graphError && !graph ? [{ error: graphError, retry: loadGraph }] : []),
  ];
  return (
    <section
      className="relative flex min-h-0 flex-col [&>header:not(:has(button))]:h-5"
      aria-labelledby="page-title"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(false);
        void importer.drop(e.dataTransfer);
      }}
    >
      <ViewHeader />
      <div className="min-h-0 flex-1 overflow-y-auto px-10 pt-5 pb-[72px] [scrollbar-gutter:stable] *:mx-auto *:max-w-[1120px] max-desk:px-5 max-desk:pt-1 max-sm:px-4 max-sm:pb-12">
        <header className="mb-4 flex flex-wrap items-center gap-x-2 gap-y-3">
          <h1 id="page-title" className="mr-auto text-[30px] leading-tight font-[680] tracking-[-0.024em] max-sm:text-[26px]">
            Library
          </h1>
          <ImportButton importer={importer} />
          <Button variant="outline" className="max-sm:px-3" aria-label="New database" onClick={newDatabase}>
            <SquareKanban /> <span className="max-sm:hidden">New database</span>
          </Button>
          <Button onClick={newNote}>
            <Plus /> New note
          </Button>
        </header>
        <div className="empty:hidden [&>:first-child]:mt-0 [&>:last-child]:mb-4">
          {importer.problem && (
            <p className="mb-4 text-[13.5px] text-danger" role="alert">
              {importer.problem}
            </p>
          )}
          <Queue />
          {graph && <Activity jobs={graph.jobs} />}
        </div>
        <Tabs
          value={tab ?? "all"}
          onValueChange={(value) =>
            navigate({ view: "library", tab: value === "all" ? undefined : (value as Tab) }, { replace: true })
          }
          className="gap-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2.5 pb-2.5">
            <TabsList aria-label="Show" className="-ml-1 h-auto! gap-1 bg-transparent p-0">
              {[
                ["all", "All", Library],
                ["notes", "Notes", NotebookPen],
                ["chats", "Chats", MessageSquare],
              ].map(([value, label, Icon]: any) => (
                <TabsTrigger
                  key={value}
                  value={value}
                  className="h-[34px] flex-none gap-2 rounded-full border-0! px-3 text-[13.5px] text-muted-foreground transition-none hover:bg-accent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-ring data-[state=active]:bg-secondary! data-[state=active]:shadow-none! max-sm:h-10"
                >
                  <Icon aria-hidden="true" /> {label}
                </TabsTrigger>
              ))}
            </TabsList>
            <div className="flex items-center gap-1 max-sm:w-full">
              {tab !== "chats" && <TagFilter />}
              <label className="flex h-[34px] flex-1 items-center gap-2 rounded-md border border-transparent px-2.5 text-muted-foreground focus-within:border-input focus-within:bg-raised hover:bg-accent max-sm:h-10 max-sm:border-input">
                <Search className="size-4" aria-hidden="true" />
                <input
                  className="w-[150px] min-w-0 text-[13.5px] text-foreground outline-none placeholder:text-faint max-sm:w-full max-sm:text-base"
                  type="search"
                  placeholder="Filter by name"
                  aria-label="Filter library"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              </label>
              <SortMenu sort={sort} onSort={setSort} />
            </div>
          </div>
          <TabsContent value={tab ?? "all"} tabIndex={-1}>
            {problems.map(({ error, retry }) => (
              <p key={error} className="border-t py-3 text-[13.5px] text-danger" role="alert">
                {error}{" "}
                <Button variant="link" size="text" onClick={() => void retry()}>
                  Try again
                </Button>
              </p>
            ))}
            {items.length ? (
              rows.length ? (
                <Rows key={(tab ?? "") + query} rows={rows} sort={sort} onSort={setSort} />
              ) : (
                <p className="border-t py-12 text-center text-sm text-muted-foreground" role="status">
                  {filter.trim() ? <>Nothing matches “{filter.trim()}”.</> : "Nothing here."}
                </p>
              )
            ) : waiting ? (
              <p className="flex items-center justify-center gap-2.5 border-t p-12 text-muted-foreground" role="status">
                <Spinner /> Loading your library…
              </p>
            ) : (
              !problems.length && <Empty tab={tab} />
            )}
          </TabsContent>
        </Tabs>
      </div>
      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 grid place-items-center rounded-xl border-2 border-dashed border-brand bg-[color-mix(in_srgb,var(--brand)_10%,var(--background)_82%)]">
          <p className="flex items-center gap-2.5 text-base font-semibold">
            <Upload className="size-5" aria-hidden="true" /> Drop files, a folder or a ZIP to import
          </p>
        </div>
      )}
    </section>
  );
}

function Empty({ tab }: { tab?: Tab }) {
  const chats = tab === "chats";
  return (
    <div className="border-t pt-6">
      <EmptyState
        icon={chats ? <MessageSquare className="size-7" /> : <Library className="size-7" />}
        title={chats ? "No chats yet" : tab === "notes" ? "No notes yet" : "Your library is empty"}
        actions={
          <>
            {tab !== "notes" && (
              <Button variant="outline" onClick={() => startChat()}>
                <SquarePen /> New chat
              </Button>
            )}
            {!chats && (
              <Button variant="outline" onClick={newNote}>
                <NotebookPen /> New note
              </Button>
            )}
          </>
        }
      >
        {chats
          ? "Ask about something you want to learn, and the chat will be kept here."
          : "Write a note, or import PDF, Markdown and text files. What they say is added to your graph."}
      </EmptyState>
    </div>
  );
}

function SortMenu({ sort, onSort }: { sort: Sort; onSort: (sort: Sort) => void }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={"Sort by: " + columns.find((c) => c.key === sort.by)!.label}
          title="Sort"
        >
          <ArrowDownUp />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8}>
        <DropdownMenuRadioGroup value={sort.by} onValueChange={(by) => onSort(starts(by as Column))}>
          {columns.map(({ key, label }) => (
            <DropdownMenuRadioItem key={key} value={key}>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Rows({ rows, sort, onSort }: { rows: Row[]; sort: Sort; onSort: (sort: Sort) => void }) {
  const phone = useMedia("(max-width: 639px)");
  const [shown, setShown] = useState(page);
  const visible = rows.slice(0, shown);
  return (
    <>
      {phone ? (
        <ul className="divide-y border-y" aria-label="Library">
          {visible.map((row) => (
            <li key={row.id} className="relative flex min-h-[60px] items-center gap-3 py-2.5">
              <ItemIcon item={row} className="size-[18px] text-muted-foreground" />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <NameLink row={row} />
                <small className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-muted-foreground">
                  <span className="flex-none">{when(row.at)}</span>
                  {tags(row).length > 0 && <span className="truncate">· {tags(row).join(", ")}</span>}
                  <GraphState row={row} lead="· " />
                  {row.kind !== "chat" && <DisputedCount id={row.id} />}
                </small>
                <Problem row={row} />
              </div>
              <RowMenu row={row} />
            </li>
          ))}
        </ul>
      ) : (
        <table className="w-full table-fixed border-collapse text-left text-[13.5px]" aria-label="Library">
          <thead>
            <tr className="border-b">
              {columns.map(({ key, label, className }) => {
                const on = sort.by === key;
                const Arrow = sort.down ? ArrowDown : ArrowUp;
                return (
                  <th
                    key={key}
                    className={cn("py-1 font-normal", className)}
                    aria-sort={on ? (sort.down ? "descending" : "ascending") : undefined}
                  >
                    <button
                      type="button"
                      className="-ml-1.5 inline-flex h-[30px] items-center gap-1.5 rounded-sm px-1.5 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground"
                      onClick={() => onSort(on ? { by: key, down: !sort.down } : starts(key))}
                    >
                      {label}
                      {on && <Arrow className="size-3.5" aria-hidden="true" />}
                    </button>
                  </th>
                );
              })}
              <th className="w-11">
                <span className="sr-only">Options</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => (
              <tr key={row.id} className="group/row relative border-b hover:bg-accent/55">
                <td className="py-[7px] pr-4">
                  <div className="flex items-center gap-2.5">
                    <ItemIcon item={row} className="size-[17px] text-muted-foreground" />
                    <NameLink row={row} />
                    {row.kind !== "chat" && <DisputedCount id={row.id} />}
                  </div>
                  <Problem row={row} />
                </td>
                <td className="truncate pr-4 text-muted-foreground" title={tags(row).join(", ") || undefined}>
                  {tags(row).join(", ")}
                </td>
                <td className="truncate pr-4 text-muted-foreground tabular-nums">
                  <GraphState row={row} />
                </td>
                <td className="truncate text-muted-foreground tabular-nums">{when(row.at)}</td>
                <td className="text-right">
                  <RowMenu row={row} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > shown && (
        <Button variant="outline" className="mx-auto mt-4 flex" onClick={() => setShown(shown + page)}>
          Show more
        </Button>
      )}
    </>
  );
}

/** The whole row opens it. */
function NameLink({ row }: { row: Row }) {
  const busy = useApp((s) => row.kind === "chat" && s.busy.includes(row.id));
  return (
    <>
      <ViewLink
        to={linkTo(row)}
        title={row.name}
        className="min-w-0 truncate text-sm font-[530] after:absolute after:inset-0 max-sm:text-[15px]"
      >
        {row.name}
      </ViewLink>
      {busy && <Spinner label="Replying" className="size-3 text-brand" />}
    </>
  );
}

const states: Record<string, { label: string; icon: ReactNode }> = {
  queued: { label: "Waiting", icon: <Clock className="size-3.5" aria-hidden="true" /> },
  extracting: { label: "Reading", icon: <Spinner className="size-3 text-brand" /> },
  partial: { label: "Partly added", icon: <AlertTriangle className="size-3.5 text-warn" aria-hidden="true" /> },
  failed: { label: "Couldn’t read", icon: <CircleX className="size-3.5 text-danger" aria-hidden="true" /> },
};
/** Says calmly that a fact check disputes something in a note. */
function DisputedCount({ id }: { id: string }) {
  const n = useApp((s) => s.graph?.checks?.[id]?.disputed);
  if (!n) return null;
  return (
    <span className="inline-flex flex-none items-center gap-1 text-[12.5px] whitespace-nowrap text-muted-foreground">
      <SearchCheck className="size-3.5 text-warn" aria-hidden="true" /> {n.toLocaleString()} disputed
    </span>
  );
}
const useSource = (id: string) => useApp((s) => s.index?.sources.get(id));
function GraphState({ row, lead }: { row: Row; lead?: string }) {
  const reading = useApp((s) => row.kind === "note" && s.graph?.checks?.[row.id]?.read?.state === "running");
  const source = useSource(row.id);
  const state = reading ? states.extracting : source && states[source.status];
  if (!state) return row.inGraph ? <>{lead}{plural(row.inGraph, "proposition")}</> : null;
  return (
    <span className="inline-flex items-center gap-1.5 align-bottom whitespace-nowrap">
      {state.icon} {state.label}
    </span>
  );
}
function Problem({ row }: { row: Row }) {
  const source = useSource(row.id);
  if (!source || !["partial", "failed"].includes(source.status)) return null;
  return (
    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12.5px] text-danger sm:pl-[27px]">
      {source.error || "Some parts couldn’t be read."}{" "}
      <Button
        variant="link"
        size="text"
        className="relative z-1 text-[12.5px]"
        aria-label={"Try reading " + row.name + " again"}
        onClick={() =>
          void readAgain(source).catch((e) => toast("Couldn’t read it again. " + failure(e), { tone: "error" }))
        }
      >
        <RotateCw /> Try again
      </Button>
    </p>
  );
}

function RowMenu({ row }: { row: Row }) {
  return (
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="relative z-1 size-[30px] opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 data-[state=open]:opacity-100 max-sm:size-10 max-sm:opacity-100 [@media(hover:none)]:opacity-100"
            aria-label={"Options for " + row.name}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8}>
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => {
              if (row.kind === "chat") deleteChat(row.id);
              else deleteNote(row.id);
            }}
          >
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
  );
}
