"use client";

// A drawing or a plot outside its pad: what will be sent, what was sent in the
// chat, and the large view both open. All of them in the colours of the page.
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChartSpline, PenLine, Plus, RotateCw, X } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { api, type Drawing } from "@/lib/api";
import { leaveOut, usePad, type Sendable } from "@/lib/draw/pads";
import type { Made } from "@/lib/draw/recolor";
import { useThemed } from "@/lib/draw/theme";
import { plots } from "@/lib/plot/drafts";

type What = "drawing" | "plot";

function Viewer({ what, src, made, onClose, children }: { what: What; src?: string; made: Made; onClose: () => void; children?: ReactNode }) {
  const shown = useThemed(src, made, "--raised");
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[calc(100dvh-32px)] flex-col gap-3 rounded-2xl bg-raised p-3.5 pt-2.5 shadow-pop sm:max-w-[min(1100px,calc(100%-2rem))]"
        showCloseButton={false}
        aria-describedby={undefined}
      >
        <div className="flex items-center justify-between">
          <DialogTitle className="text-[15px]">Your {what}</DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label="Close">
              <X />
            </Button>
          </DialogClose>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 place-items-center p-3">
          {shown ? (
            <img className="max-h-full max-w-full object-contain" src={shown} alt={"Your " + what} />
          ) : (
            <span className="text-muted-foreground" role="status" aria-label={"Loading " + what}>
              <Spinner />
            </span>
          )}
        </div>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** For the row GoingOut is in, inside a `@container/pads`: where that is narrow, what goes
    out has a line of its own above the buttons, and a drawing and a plot a little sooner. */
export const padRow = "group/pads @max-[460px]/pads:has-[[data-going]]:flex-wrap @max-[560px]/pads:has-[[data-going=two]]:flex-wrap";
/** For what follows in that row, so that it stays on one line then. */
export const padRest =
  "contents min-w-0 flex-1 items-center gap-1 @max-[460px]/pads:group-has-[[data-going]]/pads:flex @max-[560px]/pads:group-has-[[data-going=two]]/pads:flex";
/** What goes with the next message or answer, drawn and plotted: each opens large, and can be left out. */
export function GoingOut({ padKey }: { padKey: string }) {
  const drawing = usePad(padKey);
  const plot = plots.use(padKey);
  // What was sent stays on its pad, and shows here again once it has changed.
  const [drawn, plotted] = [drawing.sent ? undefined : drawing.draft, plot.sent ? undefined : plot.draft];
  if (!drawn && !plotted) return null;
  return (
    <div
      data-going={plotted && drawn ? "two" : "one"}
      className={cn(
        "flex min-w-0 items-center gap-1 @max-[460px]/pads:order-first @max-[460px]/pads:mb-1 @max-[460px]/pads:basis-full",
        plotted && drawn && "@max-[560px]/pads:order-first @max-[560px]/pads:mb-1 @max-[560px]/pads:basis-full",
      )}
    >
      {drawn && <Going what="drawing" draft={drawn} out={drawing.out} onLeave={(out) => leaveOut(padKey, out)} />}
      {plotted && <Going what="plot" draft={plotted} out={plot.out} onLeave={(out) => plots.leaveOut(padKey, out)} />}
    </div>
  );
}
function Going({ what, draft, out, onLeave }: { what: What; draft: Sendable; out?: boolean; onLeave: (out: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const shown = useThemed(draft.picture.src, draft, "--raised", true);
  return (
    <div className="ml-1 flex min-w-0 cursor-default items-center gap-0.5" role="group" aria-label={"Your " + what}>
      <button
        type="button"
        className={cn(
          "-my-1 block h-[42px] max-w-24 min-w-[42px] cursor-zoom-in overflow-hidden rounded-lg border border-input p-0.5 transition-[border-color,opacity] hover:border-brand",
          out && "border-dashed opacity-45",
        )}
        style={{ aspectRatio: `${draft.picture.w} / ${draft.picture.h}` }}
        aria-label={"View your " + what}
        onClick={() => setOpen(true)}
      >
        {shown && <img className="size-full object-contain" src={shown} alt="" />}
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 rounded-full pointer-coarse:size-10 [&_svg]:size-3.5"
        aria-label={(out ? "Include " : "Leave out ") + what}
        title={out ? "Include it" : "Leave it out"}
        onClick={() => onLeave(!out)}
      >
        {out ? <Plus /> : <X />}
      </Button>
      {out && <span className="truncate text-[13px] text-muted-foreground @max-[300px]/pads:in-[[data-going=two]]:sr-only">Not sent</span>}
      {open && <Viewer what={what} src={draft.picture.src} made={draft} onClose={() => setOpen(false)} />}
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

/** A sent drawing or plot in the chat, as a part of its message. It opens large. */
export function SentDrawing({
  drawing,
  sent,
  chatId,
  onContinue,
  className,
}: {
  drawing: Drawing;
  /** Sent from this page: the drawing or plot itself. */
  sent?: Sendable;
  chatId?: string;
  /** Opens it on its pad again. Left out when it can't be. */
  onContinue?: () => void;
  className?: string;
}) {
  const { id, kind, images, text } = drawing;
  const what = kind ?? "drawing";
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
  // A drawing lies on the message like ink. A plot has edges, so it is framed, on the paper of its pad.
  const shown = useThemed(src, drawing, kind ? "--background" : "--secondary");
  const { w, h } = images.at(-1)!;
  if (failed && !src)
    return (
      <Button variant="outline" className={cn("h-auto min-h-11 whitespace-normal", className)} onClick={() => setTries(tries + 1)}>
        <RotateCw /> Couldn’t load the {what}. Try again
      </Button>
    );
  return (
    <>
      <button
        type="button"
        className={cn(
          "relative block h-[200px] max-w-full cursor-zoom-in overflow-hidden max-sm:h-40",
          kind && "m-1.5 max-w-[calc(100%-12px)] rounded-[14px] border border-input transition-[border-color] hover:border-brand",
          className,
        )}
        style={{ aspectRatio: `${Math.min(w, 2.4 * h)} / ${h}` }}
        aria-label={`Open your ${what}` + (text ? (kind ? ". On it: " : ". Text on it: ") + text.slice(0, 200) : "")}
        onClick={() => setOpen(true)}
      >
        {shown && <img className="size-full object-contain" src={shown} alt="" />}
      </button>
      {open && (
        <Viewer what={what} src={src} made={drawing} onClose={() => setOpen(false)}>
          {onContinue && (
            <Button
              variant="outline"
              className="self-start pointer-coarse:h-11"
              onClick={() => {
                setOpen(false);
                onContinue();
              }}
            >
              {kind ? <ChartSpline /> : <PenLine />} {kind ? "Open in the calculator" : "Continue from this drawing"}
            </Button>
          )}
        </Viewer>
      )}
    </>
  );
}
