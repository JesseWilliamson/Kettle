"use client";

// Files with a message: the cards over the message box and in what was sent, the
// large view they open, and dropping files on the chat.
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "cn";
import { Check, FileText, Image as ImageIcon, LibraryBig, Paperclip, X } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { addToLibrary, inLibrary, partOf, type Going } from "@/lib/attachments";
import { failure, type Attached } from "@/lib/api";
import { plural } from "@/lib/format";
import { pagesOf } from "@/lib/pdf/pages";
import type { Session } from "@/lib/sessions";
import { useApp } from "@/lib/store";

type Part = Parameters<typeof partOf>[1];
function usePart(file: Attached, part: Part | undefined, chatId?: string) {
  const [found, setFound] = useState<string>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (part === undefined) return;
    let live = true;
    partOf(file, part, chatId).then((value) => live && setFound(value), () => live && setFailed(true));
    return () => void (live = false);
  }, [file.id, part, chatId]);
  return { found, failed };
}

/** What waits in the message box to go with the next message or answer. */
export function GoingFiles({ files, onRemove }: { files: Going[]; onRemove: (key: string) => void }) {
  if (!files.length) return null;
  return (
    <ul className="my-1 -ml-1 flex max-h-[40dvh] flex-wrap gap-1.5 overflow-y-auto" aria-label="Attached files">
      {files.map((f) => (
        <Card key={f.key} name={f.name} doing={f.doing} file={f.file} onRemove={() => onRemove(f.key)} />
      ))}
    </ul>
  );
}
export const SentFiles = ({ files, chatId, className }: { files: Attached[]; chatId?: string; className?: string }) => (
  <ul className={cn("flex max-w-full flex-wrap gap-1.5", className)} aria-label="Attached files">
    {files.map((f) => (
      <Card key={f.id} name={f.name} file={f} chatId={chatId} />
    ))}
  </ul>
);

const about = (file: Attached) => (file.kind === "picture" ? "Picture" : file.pdf ? "PDF · " + plural(file.pdf.pages, "page") : "Text");

function Card({ name, doing, file, chatId, onRemove }: { name: string; doing?: string; file?: Attached; chatId?: string; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const Icon = file?.kind === "picture" ? ImageIcon : file ? FileText : Paperclip;
  return (
    <li className="flex h-14 w-[230px] max-w-full items-center rounded-xl border border-input bg-raised pr-1 pointer-coarse:w-[270px]">
      <button
        type="button"
        className="flex h-full min-w-0 flex-1 cursor-zoom-in items-center gap-2.5 rounded-xl p-1.5 text-left disabled:cursor-default"
        disabled={!file}
        aria-label={file && "Open " + name}
        title={name}
        onClick={() => setOpen(true)}
      >
        <span className="grid size-[42px] flex-none place-items-center overflow-hidden rounded-lg bg-secondary text-muted-foreground [&>svg]:size-[18px]">
          {!file ? <Spinner /> : file.kind === "picture" ? <Thumb file={file} chatId={chatId} /> : <Icon aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-[550]">{name}</span>
          <span className="block truncate text-xs text-muted-foreground tabular-nums" role={file ? undefined : "status"}>
            {file ? about(file) : doing + "…"}
          </span>
        </span>
      </button>
      {file && file.kind !== "picture" && <ToLibrary file={file} chatId={chatId} />}
      {onRemove && (
        <Button type="button" variant="ghost" size="icon" className="size-7 rounded-full pointer-coarse:size-10 [&_svg]:size-3.5!" aria-label={"Remove " + name} title="Remove" onClick={onRemove}>
          <X />
        </Button>
      )}
      {open && file && <Viewer file={file} chatId={chatId} onClose={() => setOpen(false)} />}
    </li>
  );
}
function Thumb({ file, chatId }: { file: Attached; chatId?: string }) {
  const { found } = usePart(file, "picture", chatId);
  return found ? <img className="size-full object-cover" src={found} alt="" /> : <ImageIcon aria-hidden="true" />;
}

function ToLibrary({ file, chatId }: { file: Attached; chatId?: string }) {
  useApp((s) => s.graph?.sources);
  const [adding, setAdding] = useState(false);
  const [taken, setTaken] = useState(false);
  const there = inLibrary(file);
  const label = there ? "In your Library" : "Add to Library";
  const add = (replace: boolean) => {
    setTaken(false);
    setAdding(true);
    addToLibrary(file, chatId, replace)
      .then(
        (added) => (added ? toast(`Added “${file.name}” to your Library.`) : setTaken(true)),
        (e) => toast(failure(e, "Couldn’t add this file to your Library."), { tone: "error" }),
      )
      .finally(() => setAdding(false));
  };
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 rounded-full aria-disabled:cursor-default aria-disabled:text-faint pointer-coarse:size-10 [&_svg]:size-[15px]!"
        aria-label={label + ": " + file.name}
        title={label}
        aria-disabled={there || adding || undefined}
        onClick={() => !there && !adding && add(false)}
      >
        {adding ? <Spinner /> : there ? <Check /> : <LibraryBig />}
      </Button>
      <AlertDialog open={taken} onOpenChange={setTaken}>
        <AlertDialogContent>
          <AlertDialogTitle>Replace “{file.name}”?</AlertDialogTitle>
          <AlertDialogDescription>Your Library already has a note from a file with this name. If you replace it, the note stays as an earlier version.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep mine</AlertDialogCancel>
            <Button type="button" onClick={() => add(true)}>
              Replace
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function Viewer({ file, chatId, onClose }: { file: Attached; chatId?: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[calc(100dvh-32px)] flex-col gap-3 rounded-2xl bg-raised p-3.5 pt-2.5 shadow-pop sm:max-w-[min(1100px,calc(100%-2rem))]"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <div className="flex items-center justify-between gap-3">
          <DialogTitle className="truncate text-[15px] leading-normal">{file.name}</DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label="Close">
              <X />
            </Button>
          </DialogClose>
        </div>
        {file.kind === "picture" ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 place-items-center">
            <Picture file={file} part="picture" chatId={chatId} alt={file.name} />
          </div>
        ) : (
          <Words file={file} chatId={chatId} />
        )}
      </DialogContent>
    </Dialog>
  );
}
const waiting = (failed: boolean) => (failed ? <p className="text-sm text-muted-foreground">This couldn’t be loaded. Try again later.</p> : <Spinner />);
function Picture({ file, part, chatId, alt }: { file: Attached; part: Part; chatId?: string; alt: string }) {
  const { found, failed } = usePart(file, part, chatId);
  return found ? <img className="max-h-full max-w-full object-contain" src={found} alt={alt} /> : waiting(failed);
}
/** The text as the teacher gets it, a PDF's by its pages. */
function Words({ file, chatId }: { file: Attached; chatId?: string }) {
  const { found, failed } = usePart(file, "text", chatId);
  const plain = "text-[13.5px] leading-relaxed wrap-anywhere whitespace-pre-wrap";
  return (
    <div className="min-h-0 flex-1 overflow-y-auto rounded-lg bg-background p-4 focus-visible:outline-offset-0" tabIndex={0} role="region" aria-label={"Text of " + file.name}>
      {found === undefined ? (
        waiting(failed)
      ) : !file.pdf ? (
        <pre className={cn(plain, "font-mono text-[12.5px]")}>{found}</pre>
      ) : (
        pagesOf(found).map((p) => (
          <section key={p.page} className="mx-auto mb-6 max-w-[760px]" aria-label={"Page " + p.page}>
            <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">Page {p.page}</h3>
            {file.scans?.includes(p.page) ? <Picture file={file} part={p.page} chatId={chatId} alt={"Page " + p.page} /> : <p className={plain}>{found.slice(p.start, p.end).trim()}</p>}
          </section>
        ))
      )}
    </div>
  );
}

/** Files dropped anywhere on a chat go with its next message. */
export function useDrop(session?: Session): { over: ReactNode } & Pick<ComponentProps<"section">, "onDragOver" | "onDragLeave" | "onDrop"> {
  const [dragging, setDragging] = useState(false);
  const mine = (e: React.DragEvent) => !!session && e.dataTransfer.types.includes("Files");
  return {
    onDragOver(e) {
      if (!mine(e)) return;
      e.preventDefault();
      setDragging(true);
    },
    onDragLeave(e) {
      if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setDragging(false);
    },
    onDrop(e) {
      if (!mine(e)) return;
      e.preventDefault();
      setDragging(false);
      session!.addFiles([...e.dataTransfer.files]);
    },
    over: dragging && (
      <div className="pointer-events-none absolute inset-2 z-50 grid place-items-center rounded-xl border-2 border-dashed border-brand bg-[color-mix(in_srgb,var(--brand)_10%,var(--background)_82%)]">
        <p className="flex items-center gap-2.5 text-base font-semibold">
          <Paperclip className="size-5" aria-hidden="true" /> Drop files to attach them
        </p>
      </div>
    ),
  };
}
