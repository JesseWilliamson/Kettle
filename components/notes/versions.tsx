"use client";

// How a note was before, and going back to it.
import { useEffect, useState } from "react";
import { Markdown } from "@/components/chat/markdown";
import { Spinner } from "@/components/spinner";
import { toast } from "@/components/toaster";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, failure, type NoteVersion } from "@/lib/api";
import { splitFront } from "@/lib/editor/front";
import { edit, goBack, noteNow } from "@/lib/notes";
import { Section } from "./note-panel";

const time = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
export function Versions({ versions, onOpen }: { versions: NoteVersion[]; onOpen: (version: NoteVersion) => void }) {
  const [all, setAll] = useState(false);
  if (!versions.length) return null;
  return (
    <Section title="Earlier versions">
      <ul className="-mx-2">
        {versions.slice(0, all ? undefined : 5).map((v) => (
          <li key={v.rev}>
            <button type="button" className="flex w-full items-baseline justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[13.5px] hover:bg-accent pointer-coarse:py-3" onClick={() => onOpen(v)}>
              {time.format(new Date(v.at))}
              <span className="text-[12px] text-faint tabular-nums">{v.chars.toLocaleString()} characters</span>
            </button>
          </li>
        ))}
      </ul>
      {versions.length > 5 && (
        <Button variant="link" size="text" className="mt-1 text-[13px] pointer-coarse:min-h-11" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : "Show all " + versions.length}
        </Button>
      )}
    </Section>
  );
}
export function VersionDialog({ id, version, onClose }: { id: string; version: NoteVersion; onClose: () => void }) {
  const [was, setWas] = useState<{ title: string; text: string }>();
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    api.noteVersion(id, version.rev).then(
      (v) => current && setWas(v),
      (e) => current && setError(failure(e, "Couldn’t open this version.")),
    );
    return () => void (current = false);
  }, [id, version.rev]);
  const back = () => {
    const now = noteNow(id);
    if (!was || !now) return;
    const before = { title: now.title, text: now.text };
    goBack(id, was);
    onClose();
    toast("The note is as it was.", { ms: 9000, action: { label: "Undo", run: () => edit(id, before) } });
  };
  return (
    <Dialog open onOpenChange={(open) => open || onClose()}>
      <DialogContent className="flex max-h-[84dvh] flex-col sm:max-w-[680px]">
        <DialogHeader>
          <DialogTitle>{was?.title || "Untitled"}</DialogTitle>
          <DialogDescription>{time.format(new Date(version.at))}</DialogDescription>
        </DialogHeader>
        <div className="min-h-[120px] flex-1 overflow-y-auto border-y py-4" tabIndex={0} aria-label="The note as it was">
          {error ? <p className="text-danger" role="alert">{error}</p> : was ? <Markdown text={splitFront(was.text).body.slice(0, 100_000)} streaming={false} /> : <Spinner label="Opening" />}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button disabled={!was} onClick={back}>Go back to this</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
