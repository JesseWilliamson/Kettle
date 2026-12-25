"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "cn";
import {
  AlertTriangle,
  Check,
  CircleX,
  Clock,
  FileText,
  Files,
  FolderOpen,
  MessageSquare,
  RotateCw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { Confirm } from "@/components/confirm";
import { Card, Page } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { ViewLink } from "@/components/view-link";
import { failure, type Job, type Source } from "@/lib/api";
import { plural, when } from "@/lib/format";
import {
  acceptedFiles,
  cancelImport,
  clearQueue,
  enqueue,
  fromDrop,
  fromInput,
  readFiles,
  retryFailed,
  useQueue,
  type Item,
  type Picked,
} from "@/lib/imports";
import { deleteSource, ensureGraph, loadGraph, onlyFrom, useApp, watchGraph } from "@/lib/store";

export default function SourcesView({ sourceId }: { sourceId?: string }) {
  const graph = useApp((s) => s.graph);
  const error = useApp((s) => s.graphError);
  useEffect(() => {
    void ensureGraph(5000);
    watchGraph(true);
    return () => watchGraph(false);
  }, []);
  return (
    <Page
      title="Sources"
      intro={
        <>
          <p className="max-w-[620px] text-[14.5px] leading-[1.55] text-pretty text-muted-foreground">
            Your graph grows from two places: what your imported files say, and what you show you understand by
            answering questions in chats.
          </p>
          {graph && (
            <p className="mt-3 max-w-[620px] text-[13px] leading-[1.55] text-pretty text-faint tabular-nums">
              {plural(graph.sources.length, "source")} · {plural(graph.nodes.length, "proposition")} ·{" "}
              {plural(graph.chains.length, "chain")}
            </p>
          )}
        </>
      }
    >
      <Importer />
      <Queue />
      {graph && <Activity jobs={graph.jobs} />}
      {!graph && !error && (
        <p className="flex items-center justify-center gap-2.5 p-10 text-muted-foreground" role="status">
          <Spinner /> Loading sources…
        </p>
      )}
      {!graph && error && (
        <p className="text-danger" role="alert">
          {error}{" "}
          <Button variant="link" size="text" onClick={() => void loadGraph()}>
            Try again
          </Button>
        </p>
      )}
      {graph && <SourceList sources={graph.sources} highlight={sourceId} />}
    </Page>
  );
}

const status = "col-span-full mt-1.5 flex items-center gap-2 text-[13.5px]";
function Importer() {
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  const [dragging, setDragging] = useState(false);
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  useEffect(() => folder.current?.setAttribute("webkitdirectory", ""), []);
  async function read(picked: Picked[]) {
    if (!picked.length) return;
    setReading(true);
    setProblem("");
    try {
      const { files, skipped } = await readFiles(picked);
      if (!files.length)
        setProblem(
          skipped.length
            ? "Nothing to import: " + plural(skipped.length, "file") + " skipped. Choose Markdown or text files."
            : "Nothing to import. Choose Markdown or text files.",
        );
      else enqueue(files, skipped);
    } catch (e) {
      setProblem(failure(e, "Couldn’t read those files."));
    } finally {
      setReading(false);
    }
  }
  return (
    <div
      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-xl border-[1.5px] border-dashed border-input bg-raised/55 py-5 pr-5 pl-[22px] transition-colors duration-140 data-dragging:border-brand data-dragging:bg-brand-soft max-sm:grid-cols-1 max-sm:justify-items-center max-sm:px-4 max-sm:text-center"
      data-dragging={dragging || undefined}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void fromDrop(e.dataTransfer).then(read, () => setProblem("Couldn’t read the dropped files."));
      }}
    >
      <Upload className="size-[26px] text-muted-foreground" aria-hidden="true" />
      <div>
        <strong className="text-[14.5px] font-semibold">Import Markdown or text files</strong>
        <p className="mt-[3px] text-[13px] leading-normal text-muted-foreground">
          Drop files, a folder or a ZIP here. Hidden and empty files are skipped. Up to 2 MB each.
        </p>
      </div>
      <div className="flex flex-wrap gap-2 max-sm:justify-center max-sm:*:h-10">
        <Button variant="outline" disabled={reading} onClick={() => files.current?.click()}>
          <Files /> Choose files
        </Button>
        <Button variant="outline" disabled={reading} onClick={() => folder.current?.click()}>
          <FolderOpen /> Choose folder
        </Button>
      </div>
      <input
        ref={files}
        type="file"
        multiple
        hidden
        accept={acceptedFiles}
        aria-label="Choose files to import"
        onChange={(e) => {
          void read(fromInput(e.currentTarget.files));
          e.currentTarget.value = "";
        }}
      />
      <input
        ref={folder}
        type="file"
        multiple
        hidden
        aria-label="Choose a folder to import"
        onChange={(e) => {
          void read(fromInput(e.currentTarget.files));
          e.currentTarget.value = "";
        }}
      />
      {reading && (
        <p className={status} role="status">
          <Spinner /> Reading files…
        </p>
      )}
      {problem && (
        <p className={cn(status, "text-danger")} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

const size = (bytes: number) =>
  bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";

const itemStates = {
  waiting: "Waiting",
  uploading: "Uploading…",
  added: "Added",
  updated: "Updated",
  cancelled: "Not imported",
};
function ItemIcon({ state }: { state: Item["state"] }) {
  switch (state) {
    case "uploading":
      return <Spinner className="size-[13px] text-brand" />;
    case "waiting":
      return <Clock className="size-[15px] text-faint" aria-hidden="true" />;
    case "failed":
      return <CircleX className="size-[15px] text-danger" aria-hidden="true" />;
    case "cancelled":
      return <CircleX className="size-[15px] text-faint" aria-hidden="true" />;
    default:
      return <Check className="size-[15px] text-ok" aria-hidden="true" />;
  }
}

function Queue() {
  const { items, skipped, running } = useQueue();
  if (!items.length && !skipped.length) return null;
  const done = items.filter((i) => i.state === "added" || i.state === "updated").length;
  const failed = items.filter((i) => i.state === "failed").length;
  const cancelled = items.filter((i) => i.state === "cancelled").length;
  const finished = items.length - items.filter((i) => i.state === "waiting" || i.state === "uploading").length;
  const label = running
    ? "Importing " + Math.min(finished + 1, items.length) + " of " + items.length
    : failed
      ? plural(done, "file") + " imported, " + failed + " failed"
      : cancelled
        ? plural(done, "file") + " imported, " + cancelled + " cancelled"
        : plural(done, "file") + " imported";
  return (
    <Card className="mt-4 px-4 pt-3.5 pb-3" aria-labelledby="queue-title">
      <div className="flex items-center gap-2">
        <div role="status" className="flex-1">
          <h2 id="queue-title" className="text-[14.5px] font-semibold tabular-nums">
            {label}
          </h2>
        </div>
        {running ? (
          <Button variant="outline" size="sm" onClick={cancelImport}>
            Stop
          </Button>
        ) : (
          <>
            {failed > 0 && (
              <Button variant="outline" size="sm" onClick={retryFailed}>
                <RotateCw /> Retry failed
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={clearQueue}>
              Done
            </Button>
          </>
        )}
      </div>
      <progress
        className="mt-3 mb-1.5 block h-1.5 w-full appearance-none overflow-hidden rounded-[3px] bg-border [&::-moz-progress-bar]:bg-brand [&::-webkit-progress-bar]:bg-border [&::-webkit-progress-value]:bg-brand [&::-webkit-progress-value]:transition-[width] [&::-webkit-progress-value]:duration-200"
        max={items.length || 1}
        value={finished}
        aria-label="Import progress"
      />
      {!running && done > 0 && (
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          They’re being read now. Each source shows its progress below.
        </p>
      )}
      <ul className="mt-2 max-h-[280px] overflow-y-auto">
        {items.map((i) => (
          <li
            key={i.key}
            className="grid grid-cols-[16px_minmax(0,1fr)_auto_auto] items-center gap-2.5 border-t px-0.5 py-[7px] text-[13px] max-sm:grid-cols-[16px_minmax(0,1fr)_auto]"
          >
            <ItemIcon state={i.state} />
            <span className="truncate">{i.path}</span>
            <small className={cn("text-[12.5px] text-muted-foreground", i.state === "failed" && "text-danger")}>
              {i.state === "failed" ? i.error : itemStates[i.state]}
            </small>
            <small className="min-w-12 text-right text-[12.5px] text-faint tabular-nums max-sm:hidden">
              {size(i.bytes)}
            </small>
          </li>
        ))}
      </ul>
      {skipped.length > 0 && (
        <details className="mt-2 text-[13px]">
          <summary className="cursor-pointer py-1 text-muted-foreground">
            Skipped {plural(skipped.length, "file")}
          </summary>
          <ul className="mt-1 max-h-[180px] overflow-y-auto">
            {skipped.slice(0, 100).map((s, k) => (
              <li key={k} className="flex justify-between gap-3 border-t py-1">
                <span className="truncate">{s.path}</span>{" "}
                <small className="text-[0.8333em] whitespace-nowrap text-faint">{s.reason}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

const activity =
  "flex items-center gap-2 text-[13.5px] [&>svg]:size-[15px] [&>svg:not(.text-warn)]:text-muted-foreground";
/** Chats whose answers are being read for what they show. Imported files show progress in their own rows. */
function Activity({ jobs }: { jobs: Job[] }) {
  const chats = useApp((s) => s.chats);
  const active = jobs.filter((j) => j.kind === "chat" && (j.state === "queued" || j.state === "running"));
  const failed = jobs.filter(
    (j) => j.kind === "chat" && j.state === "failed" && Date.now() - Date.parse(j.updatedAt) < 86400000,
  );
  if (!active.length && !failed.length) return null;
  const title = (id: string) => chats?.find((c) => c.id === id)?.title || "a chat";
  return (
    <Card className="mt-4 px-4 py-3" aria-label="Answers being checked">
      <ul className="grid gap-2">
        {active.map((j) => (
          <li key={j.id} className={activity}>
            {j.state === "running" ? <Spinner className="size-[13px] text-brand" /> : <Clock aria-hidden="true" />}
            <MessageSquare aria-hidden="true" />
            <span>
              {j.state === "running" ? "Checking" : "Waiting to check"} your answers in{" "}
              <ViewLink className="text-brand-ink underline" to={{ view: "chat", chatId: j.target }}>
                {title(j.target)}
              </ViewLink>
            </span>
          </li>
        ))}
        {failed.map((j) => (
          <li key={j.id} className={activity}>
            <AlertTriangle className="text-warn" aria-hidden="true" />
            <MessageSquare aria-hidden="true" />
            <span>
              Couldn’t check your answers in{" "}
              <ViewLink className="text-brand-ink underline" to={{ view: "chat", chatId: j.target }}>
                {title(j.target)}
              </ViewLink>
              . {j.error || "It will be tried again after your next answer there."}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

const statuses = {
  queued: { label: "Waiting", icon: <Clock aria-hidden="true" />, look: "border-input text-muted-foreground" },
  extracting: {
    label: "Reading",
    icon: <Spinner className="size-[11px] border-[1.5px]" />,
    look: "border-brand-line text-brand-ink",
  },
  done: { label: "Added", icon: <Check aria-hidden="true" />, look: "border-ok/40 text-ok" },
  partial: { label: "Partly added", icon: <AlertTriangle aria-hidden="true" />, look: "border-warn/45 text-warn" },
  failed: { label: "Couldn’t read", icon: <CircleX aria-hidden="true" />, look: "border-danger/45 text-danger" },
};
function Status({ source }: { source: Source }) {
  const { label, icon, look } = statuses[source.status];
  return (
    <span
      className={cn(
        "inline-flex h-[26px] items-center gap-1.5 rounded-full border pr-2.5 pl-2 text-xs font-[550] whitespace-nowrap max-sm:col-start-2 max-sm:row-start-2 max-sm:mt-1 max-sm:justify-self-start [&_svg]:size-[13px]",
        look,
      )}
    >
      {icon} {label}
    </span>
  );
}

const emptyList = "rounded-xl border border-dashed border-input px-5 py-7 text-center text-sm text-muted-foreground";
function SourceList({ sources, highlight }: { sources: Source[]; highlight?: string }) {
  const [filter, setFilter] = useState("");
  const [removing, setRemoving] = useState<Source>();
  const [flash, setFlash] = useState<string>();
  const sorted = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return [...sources]
      .filter((s) => !q || s.path.toLowerCase().includes(q) || s.name.toLowerCase().includes(q))
      .sort((a, b) => b.importedAt.localeCompare(a.importedAt));
  }, [sources, filter]);
  useEffect(() => {
    if (!highlight) return;
    const el = document.getElementById("source-" + highlight);
    if (!el) return;
    el.scrollIntoView({ block: "center" });
    setFlash(highlight);
    const t = setTimeout(() => setFlash(undefined), 2600);
    return () => clearTimeout(t);
  }, [highlight, sources.length > 0]);
  const unique = removing ? onlyFrom(removing.id).length : 0;
  return (
    <section className="mt-[30px]" aria-labelledby="list-title">
      <div className="mb-2.5 flex min-h-[34px] items-center justify-between gap-3 max-sm:flex-wrap">
        <h2 id="list-title" className="text-[15px] font-semibold">
          Imported files
        </h2>
        {sources.length > 6 && (
          <label className="flex h-[34px] items-center gap-1.5 rounded-[9px] border border-input bg-raised px-2.5 focus-within:border-brand max-sm:flex-1">
            <Search className="size-[15px] text-muted-foreground" aria-hidden="true" />
            <input
              className="w-[190px] min-w-0 text-[13.5px] outline-none max-sm:w-full"
              type="search"
              placeholder="Filter sources"
              aria-label="Filter sources"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
        )}
      </div>
      {!sources.length ? (
        <p className={emptyList}>
          No files yet. Import notes, articles or transcripts to add what they say to your graph.
        </p>
      ) : !sorted.length ? (
        <p className={emptyList}>No sources match “{filter.trim()}”.</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border">
          {sorted.map((s) => (
            <li
              key={s.id}
              id={"source-" + s.id}
              data-highlight={flash === s.id || undefined}
              className="grid scroll-m-20 grid-cols-[18px_minmax(0,1fr)_auto_auto] items-center gap-x-3.5 gap-y-1 py-3 pr-2.5 pl-4 data-highlight:animate-flash max-sm:grid-cols-[18px_minmax(0,1fr)_auto] max-sm:pr-1.5 max-sm:pl-3.5"
            >
              <FileText className="mt-0.5 size-[17px] self-start text-muted-foreground" aria-hidden="true" />
              <div className="flex min-w-0 flex-col gap-0.5 *:truncate [&>small]:text-[12.5px] [&>small]:text-muted-foreground [&>small]:tabular-nums">
                <strong className="text-sm font-[550]">{s.name}</strong>
                <small>
                  {s.path !== s.name && <>{s.path} · </>}
                  {plural(s.chars, "character")} · {when(s.importedAt)}
                </small>
                {s.stats && (s.status === "done" || s.status === "partial") && (
                  <small>
                    {plural(s.stats.propositions, "proposition")} · {plural(s.stats.chains, "chain")}
                    {s.stats.linked > 0 && <> · {s.stats.linked.toLocaleString()} already in your graph</>}
                  </small>
                )}
                {(s.status === "partial" || s.status === "failed") && (
                  <small className="text-danger! whitespace-normal!">
                    {s.error || "Some parts couldn’t be read."} Import the file again to retry.
                  </small>
                )}
              </div>
              <Status source={s} />
              <Button
                variant="ghost"
                size="icon"
                className="max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1"
                aria-label={"Delete " + s.name}
                title="Delete source"
                onClick={() => setRemoving(s)}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Confirm
        open={!!removing}
        onOpenChange={(open) => !open && setRemoving(undefined)}
        title={"Delete “" + (removing?.name || "") + "”?"}
        action="Delete source"
        run={async () => {
          await deleteSource(removing!.id);
          toast("Source deleted.");
        }}
      >
        <p>
          {unique
            ? plural(unique, "proposition") +
              " came only from this source and will be deleted, with the chains that use them. "
            : "Everything found here also came from other sources or chats, so your graph keeps it. "}
          {unique ? "Propositions also found elsewhere stay in your graph. " : ""}
          This can’t be undone.
        </p>
      </Confirm>
    </section>
  );
}
