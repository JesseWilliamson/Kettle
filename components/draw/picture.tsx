"use client";

// A drawing outside the canvas: what will be sent, a sent drawing in the chat,
// and the large view both open. All of them in the colours of the page.
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import { PenLine, Plus, RotateCw, X } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api, type Drawing } from "@/lib/api";
import { leaveOut, usePad, type PadDraft } from "@/lib/draw/pads";
import { useThemed } from "@/lib/draw/theme";

function Viewer({ src, accent, onClose, children }: { src?: string; accent?: string; onClose: () => void; children?: ReactNode }) {
  const shown = useThemed(src, accent, "--raised");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[calc(100dvh-32px)] flex-col gap-3 rounded-2xl bg-raised p-3.5 pt-2.5 shadow-pop sm:max-w-[min(1100px,calc(100%-2rem))]"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <div className="flex items-center justify-between">
          <DialogTitle className="text-[15px]">Your drawing</DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label="Close">
              <X />
            </Button>
          </DialogClose>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 place-items-center p-3">
          {shown ? (
            <img className="max-h-full max-w-full object-contain" src={shown} alt="Your drawing" />
          ) : (
            <span className="text-muted-foreground" role="status" aria-label="Loading drawing">
              <Spinner />
            </span>
          )}
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}

const corner =
  "absolute -top-2.5 -right-2 grid size-5 place-items-center rounded-full border border-input bg-popover text-muted-foreground shadow-soft transition-[color] before:absolute before:-inset-2.5 hover:text-foreground";

/** What goes with the next message or answer: it opens large, and can be left out. */
export function GoingOut({ padKey }: { padKey: string }) {
  const pad = usePad(padKey);
  const [open, setOpen] = useState(false);
  const shown = useThemed(pad.draft?.picture.src, pad.draft?.accent, "--raised", true);
  if (!pad.draft) return null;
  const { draft, out } = pad;
  return (
    <div className="ml-1 flex min-w-0 cursor-default items-center gap-3" role="group" aria-label="Your drawing">
      <span className="relative">
        <button
          type="button"
          className={cn(
            "-my-1 block h-[42px] max-w-24 min-w-[42px] cursor-zoom-in overflow-hidden rounded-md border border-input p-0.5 transition-[border-color,opacity] hover:border-brand",
            out && "border-dashed opacity-45",
          )}
          style={{ aspectRatio: `${draft.picture.w} / ${draft.picture.h}` }}
          aria-label="View your drawing"
          onClick={() => setOpen(true)}
        >
          {shown && <img className="size-full object-contain" src={shown} alt="" />}
        </button>
        <button
          type="button"
          className={corner}
          aria-label={out ? "Include drawing" : "Leave out drawing"}
          title={out ? "Include it" : "Leave it out"}
          onClick={() => leaveOut(padKey, !out)}
        >
          {out ? <Plus className="size-3" /> : <X className="size-3" />}
        </button>
      </span>
      {out && <span className="truncate text-[13px] text-muted-foreground">Not sent</span>}
      {open && <Viewer src={draft.picture.src} accent={draft.accent} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** Pictures fetched on this page, by drawing. */
const fetched = new Map<string, Promise<string>>();
function pictureUrl(chatId: string, { id, images }: Drawing) {
  let url = fetched.get(id);
  if (!url) {
    // Some have earlier versions before it.
    url = api.drawing(chatId, id, images.length - 1).then((blob) => URL.createObjectURL(blob));
    url.catch(() => fetched.delete(id));
    fetched.set(id, url);
  }
  return url;
}

/** A sent drawing in the chat, as a part of its message. It opens large. */
export function SentDrawing({
  drawing,
  sent,
  chatId,
  onContinue,
  className,
}: {
  drawing: Drawing;
  /** Sent from this page: the drawing itself. */
  sent?: PadDraft;
  chatId?: string;
  /** Opens the drawing on the pad again. Left out when it can't be. */
  onContinue?: () => void;
  className?: string;
}) {
  const { id, images, text, accent } = drawing;
  const [fetchedSrc, setFetchedSrc] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [tries, setTries] = useState(0);
  const src = sent?.picture.src ?? fetchedSrc;
  useEffect(() => {
    if (sent || !chatId) return;
    let current = true;
    setFailed(false);
    pictureUrl(chatId, drawing).then(
      (url) => current && setFetchedSrc(url),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [chatId, id, tries, !sent]);
  const shown = useThemed(src, accent, "--secondary");
  const { w, h } = images.at(-1)!;
  if (failed && !src)
    return (
      <Button variant="outline" className={cn("h-auto min-h-11 whitespace-normal", className)} onClick={() => setTries(tries + 1)}>
        <RotateCw /> Couldn’t load the drawing. Try again
      </Button>
    );
  return (
    <>
      <button
        type="button"
        className={cn("relative block h-[200px] max-w-full cursor-zoom-in overflow-hidden max-sm:h-40", className)}
        style={{ aspectRatio: `${Math.min(w, 2.4 * h)} / ${h}` }}
        aria-label={"Open your drawing" + (text ? ". Text on it: " + text.slice(0, 200) : "")}
        onClick={() => setOpen(true)}
      >
        {shown && <img className="size-full object-contain" src={shown} alt="" />}
      </button>
      {open && (
        <Viewer src={src} accent={accent} onClose={() => setOpen(false)}>
          {onContinue && (
            <Button
              variant="outline"
              className="self-start pointer-coarse:h-11"
              onClick={() => {
                setOpen(false);
                onContinue();
              }}
            >
              <PenLine /> Continue from this drawing
            </Button>
          )}
        </Viewer>
      )}
    </>
  );
}
