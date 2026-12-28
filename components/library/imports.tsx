"use client";

// Bringing files into the Library: choosing them, the upload queue, and answers
// being checked for the graph.
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { cn } from "cn";
import {
  AlertTriangle,
  Check,
  CircleHelp,
  CircleX,
  Clock,
  Files,
  FolderOpen,
  MessageSquare,
  RotateCw,
  Upload,
} from "lucide-react";
import { Card } from "@/components/page";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ViewLink } from "@/components/view-link";
import { failure, type Job } from "@/lib/api";
import { plural } from "@/lib/format";
import {
  acceptedFiles,
  cancelImport,
  clearQueue,
  enqueue,
  fromDrop,
  fromInput,
  leftUnfinished,
  readFiles,
  keepEdited, replaceEdited, retryFailed,
  useQueue,
  type Item,
  type Picked,
} from "@/lib/imports";
import { useApp } from "@/lib/store";

/** Reads files that were chosen or dropped and queues them. */
export function useImporter() {
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState("");
  async function read(picked: Picked[]) {
    if (!picked.length) return;
    setReading(true);
    setProblem("");
    try {
      const { files, skipped } = await readFiles(picked);
      if (!files.length)
        setProblem(
          skipped.length
            ? "Nothing to import: " + plural(skipped.length, "file") + " skipped. Choose PDF, Markdown or text files."
            : "Nothing to import. Choose PDF, Markdown or text files.",
        );
      else enqueue(files, skipped);
    } catch (e) {
      setProblem(failure(e, "Couldn’t read those files."));
    } finally {
      setReading(false);
    }
  }
  useEffect(() => {
    void leftUnfinished().then((left) => {
      if (left) toast("Learnbetter was closed while it was reading a PDF. Choose the file again to go on.", { ms: 10000 });
    });
  }, []);
  return {
    reading,
    problem,
    read,
    drop: (data: DataTransfer) => fromDrop(data).then(read, () => setProblem("Couldn’t read the dropped files.")),
  };
}
export type Importer = ReturnType<typeof useImporter>;

/** Opens a menu to choose files or a folder. */
export function ImportButton({ importer }: { importer: Importer }) {
  const files = useRef<HTMLInputElement>(null);
  const folder = useRef<HTMLInputElement>(null);
  useEffect(() => folder.current?.setAttribute("webkitdirectory", ""), []);
  const input = {
    type: "file",
    multiple: true,
    hidden: true,
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      void importer.read(fromInput(e.currentTarget.files));
      e.currentTarget.value = "";
    },
  };
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="max-sm:px-3" aria-label="Import" disabled={importer.reading}>
            {importer.reading ? <Spinner /> : <Upload />} <span className="max-sm:hidden">Import</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" collisionPadding={8} className="w-[264px]">
          <DropdownMenuItem onSelect={() => files.current?.click()}>
            <Files /> Choose files
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => folder.current?.click()}>
            <FolderOpen /> Choose folder
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <p className="px-2.5 py-1.5 text-[12.5px] leading-normal text-muted-foreground">
            PDF, Markdown, text or ZIP files. You can also drop them on this page.
          </p>
        </DropdownMenuContent>
      </DropdownMenu>
      <input ref={files} {...input} accept={acceptedFiles} aria-label="Choose files to import" />
      <input ref={folder} {...input} aria-label="Choose a folder to import" />
    </>
  );
}

const size = (bytes: number) =>
  bytes >= 1024 * 1024 ? (bytes / 1024 / 1024).toFixed(1) + " MB" : Math.max(1, Math.round(bytes / 1024)) + " KB";

const itemStates = {
  waiting: "Waiting",
  reading: "Reading…",
  same: "Already in your Library",
  uploading: "Uploading…",
  added: "Added",
  updated: "Updated",
  edited: "Edited in Learnbetter",
  cancelled: "Not imported",
};
function ItemIcon({ state }: { state: Item["state"] }) {
  switch (state) {
    case "reading":
    case "uploading":
      return <Spinner className="size-[13px] text-brand" />;
    case "edited":
      return <CircleHelp className="size-[15px] text-warn" aria-hidden="true" />;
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

export function Queue() {
  const { items, skipped, running } = useQueue();
  if (!items.length && !skipped.length) return null;
  const done = items.filter((i) => i.state === "added" || i.state === "updated").length;
  const failed = items.filter((i) => i.state === "failed").length;
  const cancelled = items.filter((i) => i.state === "cancelled").length;
  const same = items.filter((i) => i.state === "same").length;
  const finished = items.filter((i) => !["waiting", "reading", "uploading"].includes(i.state)).length;
  const imported = done || !same ? plural(done, "file") + " imported" : "Nothing new to import";
  const label = running
    ? "Importing " + Math.min(finished + 1, items.length) + " of " + items.length
    : failed
      ? imported + ", " + failed + " failed"
      : cancelled
        ? imported + ", " + cancelled + " cancelled"
        : imported;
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
        value={finished + items.reduce((n, i) => n + (i.state === "reading" ? (i.part ?? 0) : 0), 0)}
        aria-label="Import progress"
      />
      {!running && done > 0 && (
        <p className="mt-1.5 text-[13px] text-muted-foreground">
          They’re being read now. Each file shows its progress below.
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
            <small className={cn("text-[12.5px] text-muted-foreground tabular-nums", i.state === "failed" && "text-danger max-sm:col-start-2 max-sm:row-start-2 max-sm:-mt-1")}>
              {i.state === "failed" ? i.error : ((i.state === "reading" && i.progress) || itemStates[i.state])}
            </small>
            <small className="min-w-12 text-right text-[12.5px] text-faint tabular-nums max-sm:hidden">
              {size(i.bytes)}
            </small>
            {i.state === "edited" && (
              <span className="col-start-2 -col-end-1 flex flex-wrap items-center gap-1.5 pb-1">
                {i.error && <small className="w-full text-[12.5px] text-danger" role="alert">{i.error}</small>}
                <Button variant="outline" size="sm" className="pointer-coarse:h-11" aria-label={"Replace " + i.path} onClick={() => void replaceEdited(i)}>
                  Replace
                </Button>
                <Button variant="outline" size="sm" className="pointer-coarse:h-11" aria-label={"Keep mine: " + i.path} onClick={() => keepEdited(i)}>
                  Keep mine
                </Button>
              </span>
            )}
            {i.note && <small className="col-start-2 -col-end-1 -mt-1 text-[12.5px] text-pretty text-muted-foreground">{i.note}</small>}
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
export function Activity({ jobs }: { jobs: Job[] }) {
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

