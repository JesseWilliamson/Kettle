"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import {
  AlertTriangle,
  Check,
  CloudOff,
  Ellipsis,
  Eye,
  FileText,
  Pencil,
  RotateCw,
  Trash2,
} from "lucide-react";
import { Markdown } from "@/components/chat/markdown";
import { EmptyState } from "@/components/empty-state";
import { DeleteFile } from "@/components/library/item-parts";
import { ViewHeader } from "@/components/shell/view-header";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api, ApiError, failure } from "@/lib/api";
import { when } from "@/lib/format";
import {
  deleteNote,
  edit,
  isWritten,
  keepBoth,
  keepMine,
  newNote,
  openNote,
  saveAsNew,
  saveNow,
  settle,
  useNotes,
  type Doc,
} from "@/lib/notes";
import { navigate } from "@/lib/route";
import { noteLimit, titleLimit } from "@/lib/schema/notes";
import { ensureGraph, loadGraph, useApp, watchGraph } from "@/lib/store";
import { FactCheck, InGraph } from "./note-knowledge";
import { PdfText } from "./pdf-text";

export default function NoteView({ id }: { id: string }) {
  return isWritten(id) ? <Written id={id} /> : <Imported id={id} />;
}
/** Keeps the graph fresh while a note is open: it says how reading and checking go. */
function useGraph() {
  useEffect(() => {
    void ensureGraph();
    watchGraph(true);
    return () => watchGraph(false);
  }, []);
}
const leave = () => navigate({ view: "library" }, { replace: true });

/** The bar, and the note as one readable column. */
const Shell = ({ label, bar, children }: { label: string; bar?: ReactNode; children: ReactNode }) => (
  <section className="flex min-h-0 flex-col" aria-label={label}>
    <ViewHeader>{bar}</ViewHeader>
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-10 pt-6 pb-24 [scrollbar-gutter:stable] *:mx-auto *:w-full *:max-w-[720px] max-desk:px-5 max-desk:pt-2 max-sm:px-4 max-sm:pb-14">
      {children}
    </div>
  </section>
);
const Menu = ({ onDelete }: { onDelete: () => void }) => (
  <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <Button variant="ghost" size="icon" aria-label="Note options" title="Note options">
        <Ellipsis />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" collisionPadding={8}>
      <DropdownMenuItem variant="destructive" onSelect={onDelete}>
        <Trash2 /> Delete
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);
const Missing = () => (
  <EmptyState
    icon={<FileText className="size-7" />}
    title="This note isn’t here"
    actions={
      <Button variant="outline" onClick={leave}>
        Go to Library
      </Button>
    }
  >
    It may have been deleted, or the link may be incomplete.
  </EmptyState>
);
const Loading = () => (
  <p className="flex items-center justify-center gap-2.5 p-16 text-muted-foreground" role="status">
    <Spinner /> Opening note…
  </p>
);
const Failed = ({ error, retry }: { error: string; retry: () => void }) => (
  <p className="py-16 text-center text-danger" role="alert">
    {error}{" "}
    <Button variant="link" size="text" onClick={retry}>
      Try again
    </Button>
  </p>
);

// Written here ---------------------------------------------------------------
const heading =
  "w-full bg-transparent text-[32px] leading-[1.2] font-[680] tracking-[-0.026em] outline-none placeholder:text-faint/70 max-sm:text-[27px]";
function Written({ id }: { id: string }) {
  const doc = useNotes((s) => s.docs[id]);
  const [preview, setPreview] = useState(false);
  const body = useRef<HTMLTextAreaElement>(null);
  const title = useRef<HTMLInputElement>(null);
  useGraph();
  useEffect(() => {
    openNote(id);
    // Another device may have changed it.
    const again = () => document.hidden || openNote(id);
    document.addEventListener("visibilitychange", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      void saveNow(id).then(() => settle(id));
    };
  }, [id]);
  const ready = doc?.load === "ready";
  useEffect(() => {
    if (ready && !doc.rev && !doc.title && !doc.text) title.current?.focus();
  }, [ready]);
  if (!ready)
    return (
      <Shell label="Note">
        {doc?.load === "missing" ? (
          <Missing />
        ) : doc?.load === "failed" ? (
          <Failed error={doc.error!} retry={() => openNote(id)} />
        ) : (
          <Loading />
        )}
      </Shell>
    );
  const empty = !doc.rev && !doc.title && !doc.text;
  return (
    <Shell
      label="Note"
      bar={
        <>
          <SaveState doc={doc} />
          <Button
            variant="ghost"
            className="h-[34px] gap-1.5 px-2.5"
            aria-pressed={preview}
            disabled={!preview && !doc.text.trim()}
            onClick={() => setPreview(!preview)}
          >
            {preview ? <Pencil /> : <Eye />} {preview ? "Edit" : "Preview"}
          </Button>
          {!empty && <Menu onDelete={() => deleteNote(id, leave)} />}
        </>
      }
    >
      <Trouble doc={doc} />
      <input
        ref={title}
        className={heading}
        aria-label="Title"
        placeholder="Untitled"
        maxLength={titleLimit}
        readOnly={preview}
        value={doc.title}
        onChange={(e) => edit(id, { title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          body.current?.focus();
        }}
      />
      {preview ? (
        <div className="mt-5">
          <Markdown text={doc.text} streaming={false} />
        </div>
      ) : (
        <textarea
          ref={body}
          className="mt-4 field-sizing-content min-h-[50dvh] flex-none resize-none bg-transparent text-[15.5px] leading-[1.7] outline-none placeholder:text-faint"
          aria-label="Note text"
          placeholder="Start writing. Markdown and $maths$ work here."
          maxLength={noteLimit}
          value={doc.text}
          onChange={(e) => edit(id, { text: e.target.value })}
        />
      )}
      {doc.rev > 0 && (
        <div className="mt-8 flex-none">
          <InGraph id={id} />
          <FactCheck id={id} text={doc.text} />
        </div>
      )}
      <p className="mt-8 border-t pt-3.5 text-[13px] leading-normal text-pretty text-faint">
        Chats can read this note. To talk about it, ask about it by name.
      </p>
    </Shell>
  );
}

function SaveState({ doc }: { doc: Doc }) {
  const look = "flex items-center gap-1.5 px-1.5 text-[13px] text-muted-foreground [&_svg]:size-3.5";
  // Trouble shows below the bar, with what to do about it.
  if (["failed", "conflict", "gone"].includes(doc.save))
    return (
      <span className={cn(look, "text-danger")}>
        <CloudOff aria-hidden="true" /> Not saved
      </span>
    );
  return (
    <span className={look} role="status">
      {doc.save !== "saved" ? (
        "Saving…"
      ) : doc.rev ? (
        <>
          <Check aria-hidden="true" /> Saved
        </>
      ) : null}
    </span>
  );
}
function Trouble({ doc }: { doc: Doc }) {
  const { id, save, error } = doc;
  if (save !== "failed" && save !== "conflict" && save !== "gone") return null;
  const [text, actions] =
    save === "failed"
      ? [
          "Couldn’t save this note. " + error + " Your words are kept on this device.",
          <Button key="retry" variant="outline" size="sm" onClick={() => void saveNow(id)}>
            <RotateCw /> Try again
          </Button>,
        ]
      : save === "conflict"
        ? [
            "This note was changed somewhere else. Your version isn’t saved yet.",
            <>
              <Button variant="outline" size="sm" onClick={() => keepBoth(id)}>
                Keep both
              </Button>
              <Button variant="outline" size="sm" onClick={() => keepMine(id)}>
                Replace with mine
              </Button>
            </>,
          ]
        : [
            "This note was deleted somewhere else. Your words are still here.",
            <Button key="new" variant="outline" size="sm" onClick={() => saveAsNew(id)}>
              Save as a new note
            </Button>,
          ];
  return (
    <div
      className="mb-6 flex flex-none flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-warn/40 bg-[color-mix(in_srgb,var(--warn)_10%,var(--background))] py-2.5 pr-2.5 pl-3.5 text-[13.5px]"
      role="alert"
    >
      <AlertTriangle className="size-4 text-warn" aria-hidden="true" />
      <span className="min-w-[200px] flex-1 text-pretty">{text}</span>
      <span className="flex gap-2">{actions}</span>
    </div>
  );
}

// Imported -------------------------------------------------------------------
/** Longer files are shown as they are: formatting them would freeze the page. */
const longest = 200_000;
function Imported({ id }: { id: string }) {
  const graph = useApp((s) => s.graph);
  const graphError = useApp((s) => s.graphError);
  const source = useApp((s) => s.index?.sources.get(id));
  const [deleting, setDeleting] = useState(false);
  const [text, setText] = useState<string>();
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const exists = !!source;
  const version = source?.importedAt;
  useGraph();
  useEffect(() => {
    if (!exists) return;
    let current = true;
    setError("");
    api.sourceText(id).then(
      (text) => current && setText(text),
      (e) =>
        current &&
        setError(
          e instanceof ApiError && e.status === 404
            ? "This file’s text is missing. Import the file again to read it here."
            : failure(e, "Couldn’t open this note."),
        ),
    );
    return () => void (current = false);
  }, [id, exists, version, attempt]);
  if (!source)
    return (
      <Shell label="Note">
        {graph ? <Missing /> : graphError ? <Failed error={graphError} retry={() => void loadGraph()} /> : <Loading />}
      </Shell>
    );
  const formatted = text !== undefined && text.length <= longest && !/\.(txt|text)$/i.test(source.path);
  return (
    <Shell label="Note" bar={<Menu onDelete={() => setDeleting(true)} />}>
      <h1 className={heading + " break-words"}>{source.name}</h1>
      <p className="mt-2.5 flex flex-wrap gap-x-1.5 text-[13px] text-muted-foreground">
        <span className="break-all">Imported from {source.path}</span> <span aria-hidden="true">·</span>{" "}
        <span>{when(source.importedAt)}</span> <span aria-hidden="true">·</span>{" "}
        <span>Read-only</span>
      </p>
      <InGraph id={id} source={source} />
      <FactCheck id={id} />
      <article className="mt-7" aria-label={source.name}>
        {error ? (
          <Failed error={error} retry={() => setAttempt(attempt + 1)} />
        ) : text === undefined ? (
          <Loading />
        ) : source.pdf ? (
          <PdfText text={text} formatted={formatted} pdf={source.pdf} />
        ) : formatted ? (
          <Markdown text={text} streaming={false} />
        ) : (
          <pre className="font-sans text-[15px] leading-[1.7] break-words whitespace-pre-wrap">{text}</pre>
        )}
      </article>
      <p className="mt-10 border-t pt-3.5 text-[13px] leading-normal text-pretty text-faint">
        Your graph is built from this exact text, so it can’t be edited here. To change it, edit the original file and
        import it again.
      </p>
      <DeleteFile source={deleting ? source : undefined} onClose={() => setDeleting(false)} onDeleted={leave} />
    </Shell>
  );
}
