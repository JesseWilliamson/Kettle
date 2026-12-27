"use client";

// A note: its title, its tags, its text. Everything else is in the menu and in
// a panel that is closed at first (cloud/NOTES.md).
import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "cn";
import { AlertTriangle, Check, ChevronsRight, CloudOff, Copy, CopyPlus, Ellipsis, FileText, Maximize2, PanelRight, Printer, RotateCw, Smile, Tag, Trash2 } from "lucide-react";
import { duplicateRow } from "@/components/database/peek";
import { Crumb, RowProperties } from "@/components/database/row";
import { EmptyState } from "@/components/empty-state";
import { useMedia } from "@/components/graph/use-media";
import { ViewHeader } from "@/components/shell/view-header";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { NoteVersion } from "@/lib/api";
import { change, useDatabases } from "@/lib/databases";
import { propertyOf, setProperty, splitFront } from "@/lib/editor/front";
import { showTag } from "@/lib/library";
import { deleteNote, duplicateNote, edit, keepBoth, keepMine, noteNow, openNote, saveAsNew, saveNow, settle, useNotes, type Doc } from "@/lib/notes";
import { navigate } from "@/lib/route";
import { titleLimit } from "@/lib/schema/notes";
import { ensureGraph, watchGraph } from "@/lib/store";
import { Disputed } from "./claims";
import type { NoteEditor } from "./editor/note-editor";
import { NotePanel, type PanelProps } from "./note-panel";
import { IconPicker, TagRow } from "./properties";
import { useChecks } from "./use-checks";
import { VersionDialog } from "./versions";

const loadEditor = () => import("./editor/note-editor");
const Editor = dynamic(loadEditor, { ssr: false, loading: () => <Loading /> });
const ClaimCard = dynamic(() => import("./editor/claim-card"), { ssr: false });
const leave = () => navigate({ view: "library" }, { replace: true });

/** Beside another page, a row has its own small bar. */
type Beside = { close: () => void; open: () => void };
export default function NoteView({ id, peek }: { id: string; peek?: Beside }) {
  const doc = useNotes((s) => s.docs[id]);
  // The graph says how reading and checking go.
  useEffect(() => {
    void ensureGraph();
    void loadEditor();
    watchGraph(true);
    return () => watchGraph(false);
  }, []);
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
  if (doc?.load === "ready") return <Page doc={doc} peek={peek} />;
  return (
    <section className="flex min-h-0 flex-col" aria-label="Note">
      {peek ? <PeekBar {...peek} /> : <ViewHeader />}
      {doc?.load === "missing" ? <Missing /> : doc?.load === "failed" ? <Failed error={doc.error!} retry={() => openNote(id)} /> : <Loading />}
    </section>
  );
}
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
    <Spinner /> <span className="sr-only">Opening note…</span>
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

const PeekBar = ({ close, open, children }: Beside & { children?: ReactNode }) => (
  <header className="flex h-[52px] flex-none items-center gap-0.5 px-3">
    <Button variant="ghost" size="icon" aria-label="Close" title="Close" onClick={close}><ChevronsRight /></Button>
    <Button variant="ghost" size="icon" aria-label="Open as a page" title="Open as a page" onClick={open}><Maximize2 /></Button>
    <div className="ml-auto flex items-center gap-1.5">{children}</div>
  </header>
);

function Page({ doc, peek }: { doc: Doc; peek?: Beside }) {
  const { id, database } = doc;
  // The title of a row belongs to its database.
  const table = useDatabases((s) => (database ? s.held[database] : undefined));
  const row = !!database && table?.load !== "missing";
  const name = (title: string) => (row ? change(database, [{ do: "set", row: id, title }]) : edit(id, { title }));
  const [editor, setEditor] = useState<NoteEditor | null>(null);
  const [panel, setPanel] = useState(false);
  const [version, setVersion] = useState<NoteVersion>();
  const [icons, setIcons] = useState(false);
  const [tagging, setTagging] = useState(false);
  const beside = useMedia("(min-width: 1100px)");
  const title = useRef<HTMLTextAreaElement>(null);
  const checks = useChecks(id, doc.text, doc.rev > 0);
  const { front } = splitFront(doc.text);
  const icon = propertyOf(front, "icon");
  const wide = propertyOf(front, "wide") === "true";
  const empty = !doc.rev && !doc.title && !doc.text;
  const set = useCallback(
    (key: string, value: string | string[] | undefined) => {
      const now = noteNow(id);
      if (now) edit(id, { text: setProperty(now.text, key, value) });
    },
    [id],
  );
  useEffect(() => {
    // Also of a database's own page, which begins without a name.
    if (!doc.title && (!doc.text || /^!\[\[db_\w+\]\]$/.test(splitFront(doc.text).body.trim()))) title.current?.focus();
  }, []);
  // Marks what is disputed.
  const marked = JSON.stringify(checks.disputed.map(({ id, quote }) => ({ id, quote })));
  useEffect(() => editor?.setClaims(JSON.parse(marked)), [editor, marked]);
  // An address can lead to a page of a PDF or to a heading.
  useEffect(() => {
    if (!editor || !location.hash) return;
    const hash = decodeURIComponent(location.hash.slice(1));
    const at = document.getElementById(hash);
    if (/^page-/.test(hash)) at?.scrollIntoView({ block: "start" });
    else editor.toHeading(hash);
  }, [editor]);
  const use = async (claimId: string) => {
    const claim = checks.claims.find((c) => c.id === claimId);
    if (!claim?.correction || !editor) return;
    const { parse } = await import("@/lib/editor/text");
    if (!editor.correct(claim.id, parse(claim.correction))) return void toast("That sentence has changed since, so it was left as it is.");
    editor.ui.setState({ claim: null });
    toast("Your note now has the suggested wording.", { ms: 8000, action: { label: "Undo", run: () => editor.undo() } });
  };
  const details: PanelProps = {
    doc,
    checks,
    onClose: () => setPanel(false),
    onUse: (claim) => void use(claim),
    onShow: (claim) => (beside || setPanel(false), editor?.showClaim(claim)),
    onVersion: setVersion,
  };
  const menu = <Menu doc={doc} wide={wide} peek={!!peek} onWide={() => set("wide", wide ? undefined : "true")} onIcon={() => setIcons(true)} onTag={() => setTagging(true)} onLeave={peek?.close ?? leave} />;
  return (
    <section className="flex min-h-0 max-w-full" aria-label="Note">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {peek ? <PeekBar {...peek}><SaveState doc={doc} />{menu}</PeekBar> : <ViewHeader title={row && <Crumb database={database} />}>
          <SaveState doc={doc} />
          {!empty && (
            <>
              <Button variant="ghost" size="icon" className="relative pointer-coarse:size-11" aria-label="Details" title="Details" aria-expanded={panel} onClick={() => setPanel(!panel)}>
                <PanelRight />
                {checks.disputed.length > 0 && !panel && <span className="absolute top-1.5 right-1.5 size-[7px] rounded-full bg-warn" aria-hidden="true" />}
              </Button>
              {menu}
            </>
          )}
        </ViewHeader>}
        <div
          className={cn(
            "note-page flex min-h-0 flex-1 flex-col overflow-y-auto px-16 pt-6 [scrollbar-gutter:stable] *:mx-auto *:w-full max-sm:px-4 max-sm:pt-2 pointer-coarse:px-5",
            wide ? "*:max-w-[1600px]" : "*:max-w-[720px]",
            peek && "px-14 pt-0",
          )}
        >
          <Trouble doc={doc} />
          <header className="group/head flex-none">
            <div className="flex h-8 items-center gap-0.5 text-faint opacity-0 transition-opacity group-focus-within/head:opacity-100 group-hover/head:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:hidden">
              {!icon && (
                <Button variant="ghost" size="sm" className="-ml-2 h-7 text-faint" onClick={() => setIcons(true)}>
                  <Smile /> Add icon
                </Button>
              )}
              <Button variant="ghost" size="sm" className={cn("h-7 text-faint", icon && "-ml-2")} onClick={() => setTagging(true)}>
                <Tag /> Add tag
              </Button>
            </div>
            <IconPicker icon={icon} open={icons} onOpen={setIcons} onPick={(icon) => set("icon", icon)} />
            <textarea
              ref={title}
              className="field-sizing-content block w-full resize-none overflow-hidden bg-transparent text-[36px] leading-[1.2] font-[680] tracking-[-0.026em] outline-none placeholder:text-faint/60 max-sm:text-[29px]"
              rows={1}
              aria-label="Title"
              placeholder="Untitled"
              maxLength={titleLimit}
              value={doc.title}
              readOnly={row && !table?.db}
              onChange={(e) => name(e.target.value.replace(/\s*\n\s*/g, " "))}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || !editor) return;
                const { selectionStart, value } = e.currentTarget;
                const down = e.key === "ArrowDown" && !e.shiftKey && !value.includes("\n", selectionStart) && selectionStart === value.length;
                if (e.key !== "Enter" && !down) return;
                e.preventDefault();
                editor.focusStart(e.key === "Enter");
              }}
            />
            <TagRow front={front} editing={tagging} onEditing={setTagging} onChange={(tags) => set("tags", tags)} onOpen={showTag} />
            {row && <RowProperties id={id} database={database} />}
          </header>
          <div className="mt-3 flex min-h-[40dvh] flex-none flex-col">
            <Editor
              id={id}
              text={doc.text}
              onReady={setEditor}
              onTag={showTag}
              toTitle={() => {
                const field = title.current!;
                field.focus();
                field.setSelectionRange(field.value.length, field.value.length);
              }}
            />
          </div>
          {/* Below the text one can go on writing. */}
          <div
            className="min-h-[26dvh] flex-1 cursor-text"
            aria-hidden="true"
            onMouseDown={(e) => {
              e.preventDefault();
              editor?.focusEnd();
            }}
          />
        </div>
      </div>
      {panel &&
        (beside ? (
          <aside className="note-panel flex w-[340px] flex-none flex-col border-l" aria-label="Details">
            <NotePanel {...details} />
          </aside>
        ) : (
          <Sheet open onOpenChange={setPanel}>
            <SheetContent className="w-[min(360px,88vw)] gap-0" showCloseButton={false} aria-describedby={undefined}>
              <SheetTitle className="sr-only">Details</SheetTitle>
              <NotePanel {...details} />
            </SheetContent>
          </Sheet>
        ))}
      {editor && (
        <ClaimCard editor={editor}>
          {(claimId) => {
            const claim = checks.disputed.find((c) => c.id === claimId);
            return claim && <Disputed claim={claim} onUse={() => void use(claim.id)} onDismiss={() => (editor.ui.setState({ claim: null }), void checks.dismiss(claim, true))} />;
          }}
        </ClaimCard>
      )}
      {version && <VersionDialog id={id} version={version} onClose={() => setVersion(undefined)} />}
    </section>
  );
}

function Menu({ doc, wide, peek, onWide, onIcon, onTag, onLeave }: { doc: Doc; wide: boolean; peek: boolean; onWide: () => void; onIcon: () => void; onTag: () => void; onLeave: () => void }) {
  const copy = () => {
    const now = noteNow(doc.id)!;
    const { body } = splitFront(now.text);
    navigator.clipboard.writeText((now.title ? "# " + now.title + "\n\n" : "") + body).then(
      () => toast("Copied as Markdown."),
      () => toast("Couldn’t copy.", { tone: "error" }),
    );
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label="Note options" title="Note options">
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" collisionPadding={8} className="w-[210px]">
        <DropdownMenuItem onSelect={onIcon}>
          <Smile /> Icon
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={onTag}>
          <Tag /> Tags
        </DropdownMenuItem>
        <DropdownMenuItem role="menuitemcheckbox" aria-checked={wide} className={cn("max-sm:hidden", peek && "hidden")} onSelect={onWide}>
          <Maximize2 /> Full width {wide && <Check className="ml-auto" />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => (doc.database ? void duplicateRow(doc.database, doc.id) : duplicateNote(doc.id))}>
          <CopyPlus /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={copy}>
          <Copy /> Copy as Markdown
        </DropdownMenuItem>
        <DropdownMenuItem className={cn(peek && "hidden")} onSelect={() => setTimeout(() => window.print(), 150)}>
          <Printer /> Print
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => deleteNote(doc.id, onLeave)}>
          <Trash2 /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Says nothing while all is well. */
function SaveState({ doc: { save } }: { doc: Doc }) {
  const [late, setLate] = useState(false);
  const waiting = save === "unsaved" || save === "saving";
  useEffect(() => {
    if (!waiting) return setLate(false);
    const timer = setTimeout(() => setLate(true), 6000);
    return () => clearTimeout(timer);
  }, [waiting]);
  const look = "flex items-center gap-1.5 px-1.5 text-[13px] text-muted-foreground [&_svg]:size-3.5";
  // Trouble shows below the bar, with what to do about it.
  if (["failed", "conflict", "gone"].includes(save))
    return (
      <span className={cn(look, "text-danger")}>
        <CloudOff aria-hidden="true" /> Not saved
      </span>
    );
  return (
    <span className={look} role="status">
      {waiting && late && "Not saved yet"}
    </span>
  );
}
function Trouble({ doc }: { doc: Doc }) {
  const { id, save, error } = doc;
  if (save !== "failed" && save !== "conflict" && save !== "gone") return null;
  const [text, actions]: [string, ReactNode] =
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
