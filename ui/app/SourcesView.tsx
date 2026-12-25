import { useEffect, useMemo, useRef, useState } from "react";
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
import type { Job, Source } from "./api";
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
  type Picked,
} from "./imports";
import { href } from "./route";
import { ViewHeader } from "./shell";
import { deleteSource, ensureGraph, failure, loadGraph, onlyFrom, toast, useApp, watchGraph } from "./store";
import { Confirm, Spinner, plural, when } from "./ui";

export function SourcesView({ sourceId }: { sourceId?: string }) {
  const graph = useApp((s) => s.graph);
  const error = useApp((s) => s.graphError);
  useEffect(() => {
    void ensureGraph(5000);
    watchGraph(true);
    return () => watchGraph(false);
  }, []);
  return (
    <section className="fa-page" aria-labelledby="fa-sources-title">
      <ViewHeader />
      <div className="fa-page-body">
        <header className="fa-page-head">
          <h1 id="fa-sources-title">Sources</h1>
          <p>
            Your graph grows from two places: what your imported files say, and what you show you understand by
            answering questions in chats.
          </p>
          {graph && (
            <p className="fa-summary">
              {plural(graph.sources.length, "source")} · {plural(graph.nodes.length, "proposition")} ·{" "}
              {plural(graph.chains.length, "chain")}
            </p>
          )}
        </header>
        <Importer />
        <Queue />
        {graph && <Activity jobs={graph.jobs} />}
        {!graph && !error && (
          <p className="fa-center" role="status">
            <Spinner /> Loading sources…
          </p>
        )}
        {!graph && error && (
          <p className="fa-error" role="alert">
            {error}{" "}
            <button className="fa-link-btn" onClick={() => void loadGraph()}>
              Try again
            </button>
          </p>
        )}
        {graph && <SourceList sources={graph.sources} highlight={sourceId} />}
      </div>
    </section>
  );
}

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
      className="fa-drop"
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
      <Upload aria-hidden="true" />
      <div>
        <strong>Import Markdown or text files</strong>
        <p>Drop files, a folder or a ZIP here. Hidden and empty files are skipped. Up to 2 MB each.</p>
      </div>
      <div className="fa-drop-actions">
        <button className="fa-btn" disabled={reading} onClick={() => files.current?.click()}>
          <Files /> Choose files
        </button>
        <button className="fa-btn" disabled={reading} onClick={() => folder.current?.click()}>
          <FolderOpen /> Choose folder
        </button>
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
        <p className="fa-drop-status" role="status">
          <Spinner /> Reading files…
        </p>
      )}
      {problem && (
        <p className="fa-error fa-drop-status" role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

const size = (bytes: number) =>
  bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";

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
    <section className="fa-card fa-queue" aria-labelledby="fa-queue-title">
      <div className="fa-queue-head">
        <div role="status" className="fa-grow">
          <h2 id="fa-queue-title">{label}</h2>
        </div>
        {running ? (
          <button className="fa-btn fa-btn-small" onClick={cancelImport}>
            Stop
          </button>
        ) : (
          <>
            {failed > 0 && (
              <button className="fa-btn fa-btn-small" onClick={retryFailed}>
                <RotateCw /> Retry failed
              </button>
            )}
            <button className="fa-btn fa-btn-small" onClick={clearQueue}>
              Done
            </button>
          </>
        )}
      </div>
      <progress max={items.length || 1} value={finished} aria-label="Import progress" />
      {!running && done > 0 && (
        <p className="fa-muted">They’re being read now. Each source shows its progress below.</p>
      )}
      <ul className="fa-queue-list">
        {items.map((i) => (
          <li key={i.key} data-state={i.state}>
            {i.state === "uploading" ? (
              <Spinner />
            ) : i.state === "waiting" ? (
              <Clock aria-hidden="true" />
            ) : i.state === "failed" || i.state === "cancelled" ? (
              <CircleX aria-hidden="true" />
            ) : (
              <Check aria-hidden="true" />
            )}
            <span className="fa-queue-path">{i.path}</span>
            <small>
              {i.state === "waiting"
                ? "Waiting"
                : i.state === "uploading"
                  ? "Uploading…"
                  : i.state === "added"
                    ? "Added"
                    : i.state === "updated"
                      ? "Updated"
                      : i.state === "cancelled"
                        ? "Not imported"
                        : i.error}
            </small>
            <small className="fa-queue-size">{size(i.bytes)}</small>
          </li>
        ))}
      </ul>
      {skipped.length > 0 && (
        <details className="fa-skipped">
          <summary>Skipped {plural(skipped.length, "file")}</summary>
          <ul>
            {skipped.slice(0, 100).map((s, k) => (
              <li key={k}>
                <span>{s.path}</span> <small>{s.reason}</small>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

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
    <section className="fa-card fa-activity" aria-label="Answers being checked">
      <ul>
        {active.map((j) => (
          <li key={j.id}>
            {j.state === "running" ? <Spinner /> : <Clock aria-hidden="true" />}
            <MessageSquare aria-hidden="true" />
            <span>
              {j.state === "running" ? "Checking" : "Waiting to check"} your answers in{" "}
              <a href={href({ view: "chat", chatId: j.target })}>{title(j.target)}</a>
            </span>
          </li>
        ))}
        {failed.map((j) => (
          <li key={j.id} data-state="failed">
            <AlertTriangle aria-hidden="true" />
            <MessageSquare aria-hidden="true" />
            <span>
              Couldn’t check your answers in <a href={href({ view: "chat", chatId: j.target })}>{title(j.target)}</a>.{" "}
              {j.error || "It will be tried again after your next answer there."}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Status({ source }: { source: Source }) {
  switch (source.status) {
    case "queued":
      return (
        <span className="fa-status" data-status="queued">
          <Clock aria-hidden="true" /> Waiting
        </span>
      );
    case "extracting":
      return (
        <span className="fa-status" data-status="extracting">
          <Spinner /> Reading
        </span>
      );
    case "done":
      return (
        <span className="fa-status" data-status="done">
          <Check aria-hidden="true" /> Added
        </span>
      );
    case "partial":
      return (
        <span className="fa-status" data-status="partial">
          <AlertTriangle aria-hidden="true" /> Partly added
        </span>
      );
    case "failed":
      return (
        <span className="fa-status" data-status="failed">
          <CircleX aria-hidden="true" /> Couldn’t read
        </span>
      );
  }
}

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
    <section className="fa-sources" aria-labelledby="fa-list-title">
      <div className="fa-list-head">
        <h2 id="fa-list-title">Imported files</h2>
        {sources.length > 6 && (
          <label className="fa-filter">
            <Search aria-hidden="true" />
            <input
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
        <p className="fa-muted fa-list-empty">
          No files yet. Import notes, articles or transcripts to add what they say to your graph.
        </p>
      ) : !sorted.length ? (
        <p className="fa-muted fa-list-empty">No sources match “{filter.trim()}”.</p>
      ) : (
        <ul className="fa-source-list">
          {sorted.map((s) => (
            <li key={s.id} id={"source-" + s.id} data-highlight={flash === s.id || undefined}>
              <FileText className="fa-source-icon" aria-hidden="true" />
              <div className="fa-source-main">
                <strong>{s.name}</strong>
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
                  <small className="fa-source-error">
                    {s.error || "Some parts couldn’t be read."} Import the file again to retry.
                  </small>
                )}
              </div>
              <Status source={s} />
              <button className="fa-icon-btn" aria-label={"Delete " + s.name} title="Delete source" onClick={() => setRemoving(s)}>
                <Trash2 />
              </button>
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
