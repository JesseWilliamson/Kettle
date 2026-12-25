"use client";

// A drawing outside the canvas: the pictures that will be sent, a sent
// drawing in the chat, and the viewer both open.
import { useEffect, useId, useState, type ReactNode } from "react";
import { cn } from "cn";
import { ChevronLeft, ChevronRight, PenLine, RotateCw, X } from "lucide-react";
import { Spinner } from "@/components/spinner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { api, type Drawing } from "@/lib/api";
import { setSteps, shotsToSend, useSteps } from "@/lib/thinkpad/pads";
import type { Work } from "@/lib/thinkpad/types";

type Picture = Drawing["images"][number] & { src?: string };

const time = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
const caption = (p: Picture, last: boolean) =>
  last ? "Finished drawing" : `After ${time(p.at)}${p.change ? ", before you changed it" : ""}`;
const versions = (count: number) => `${count} earlier ${count === 1 ? "version" : "versions"}`;
/** Says what goes: "Finished drawing and 2 earlier versions". */
export const describe = (count: number) => "Finished drawing" + (count > 1 ? " and " + versions(count - 1) : "");

function Viewer({
  pictures,
  start,
  onClose,
  children,
}: {
  pictures: Picture[];
  start: number;
  onClose: () => void;
  /** What can be done with the drawing. */
  children?: ReactNode;
}) {
  const [picked, setPicked] = useState(start);
  const at = Math.min(picked, pictures.length - 1);
  const shot = pictures[at];
  const name = caption(shot, at === pictures.length - 1);
  const go = (by: number) => setPicked(Math.max(0, Math.min(pictures.length - 1, at + by)));
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="flex h-[calc(100dvh-32px)] flex-col gap-3 rounded-2xl bg-raised p-3.5 pt-2.5 shadow-pop sm:max-w-[min(1100px,calc(100%-2rem))]"
        showCloseButton={false}
        aria-describedby={undefined}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(-1);
          else if (e.key === "ArrowRight") go(1);
        }}
      >
        <div className="flex items-center justify-between">
          <DialogTitle className="text-[15px]" aria-live="polite">
            {name}
          </DialogTitle>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" className="pointer-coarse:size-11" aria-label="Close">
              <X />
            </Button>
          </DialogClose>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-1 place-items-center rounded-lg bg-white p-3">
          {shot.src ? (
            <img className="max-h-full max-w-full object-contain" src={shot.src} alt={name} />
          ) : (
            <span className="text-neutral-500" role="status" aria-label="Loading drawing">
              <Spinner />
            </span>
          )}
        </div>
        {pictures.length > 1 && (
          <div className="flex items-center justify-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="pointer-coarse:size-11"
              aria-label="Earlier"
              disabled={at === 0}
              onClick={() => go(-1)}
            >
              <ChevronLeft />
            </Button>
            <Thumbs pictures={pictures} current={at} onPick={setPicked} />
            <Button
              variant="ghost"
              size="icon"
              className="pointer-coarse:size-11"
              aria-label="Later"
              disabled={at === pictures.length - 1}
              onClick={() => go(1)}
            >
              <ChevronRight />
            </Button>
          </div>
        )}
        {children && <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">{children}</div>}
      </DialogContent>
    </Dialog>
  );
}

function Thumbs({ pictures, current, onPick }: { pictures: Picture[]; current?: number; onPick: (i: number) => void }) {
  return (
    <ol className="flex gap-1.5">
      {pictures.map((p, i) => (
        <li key={i}>
          <button
            type="button"
            className="block size-11 overflow-hidden rounded-md border border-input bg-white p-[3px] outline-offset-1 transition-[border-color] hover:border-brand aria-current:outline-2 aria-current:outline-brand"
            aria-label={"View: " + caption(p, i === pictures.length - 1)}
            aria-current={current === i || undefined}
            onClick={() => onPick(i)}
          >
            {p.src && <img className="size-full object-contain" src={p.src} alt="" />}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Turns the pictures of work in progress on or off, for every drawing. */
export function StepsSwitch() {
  const id = useId();
  return (
    <span className="inline-flex items-center gap-2 text-[13px] pointer-coarse:min-h-11">
      <Switch id={id} className="data-[state=checked]:bg-brand" checked={useSteps()} onCheckedChange={setSteps} />
      <label htmlFor={id} className="cursor-pointer">
        Include earlier versions
      </label>
    </span>
  );
}

/** Exactly what will go with the answer or message, each picture openable. */
export function GoingOut({ work }: { work: Work }) {
  const [open, setOpen] = useState<number>();
  const shots = shotsToSend(work, useSteps());
  return (
    <>
      <Thumbs pictures={shots} onPick={setOpen} />
      {open !== undefined && (
        <Viewer pictures={shots} start={open} onClose={() => setOpen(undefined)}>
          <p className="text-[13px] text-muted-foreground">
            These pictures are sent. Earlier versions show how you got there.
          </p>
          <StepsSwitch />
        </Viewer>
      )}
    </>
  );
}

/** Pictures fetched on this page, by drawing and position. */
const fetched = new Map<string, Promise<string>>();
function pictureUrl(chatId: string, drawing: string, part: number) {
  const key = drawing + "/" + part;
  let url = fetched.get(key);
  if (!url) {
    url = api.drawing(chatId, drawing, part).then((blob) => URL.createObjectURL(blob));
    url.catch(() => fetched.delete(key));
    fetched.set(key, url);
  }
  return url;
}

/** A sent drawing in the chat: a thumbnail that opens large. */
export function SentDrawing({
  drawing,
  work,
  chatId,
  onContinue,
  className,
}: {
  drawing: Drawing;
  /** Sent from this page: the pictures themselves. */
  work?: Work;
  chatId?: string;
  /** Opens the drawing on the thinkpad again. Left out when it can't be. */
  onContinue?: () => void;
  className?: string;
}) {
  const { id, images, text } = drawing;
  const last = images.length - 1;
  const [sources, setSources] = useState<Record<number, string>>({});
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [tries, setTries] = useState(0);
  const local = work?.shots.slice(-images.length);
  const pictures: Picture[] = images.map((image, i) => ({ ...image, src: local?.[i]?.src ?? sources[i] }));
  useEffect(() => {
    if (local || !chatId) return;
    let current = true;
    setFailed(false);
    // The earlier versions only once they are looked at.
    for (let i = open ? 0 : last; i <= last; i++)
      pictureUrl(chatId, id, i).then(
        (src) => current && setSources((all) => ({ ...all, [i]: src })),
        () => current && setFailed(true),
      );
    return () => {
      current = false;
    };
  }, [chatId, id, open, tries, !local]);
  const { w, h, src } = pictures[last];
  if (failed && !src)
    return (
      <Button
        variant="outline"
        className={cn("h-auto min-h-11 whitespace-normal", className)}
        onClick={() => setTries(tries + 1)}
      >
        <RotateCw /> Couldn’t load the drawing. Try again
      </Button>
    );
  return (
    <>
      <button
        type="button"
        className={cn(
          "relative block h-[200px] max-w-full cursor-zoom-in overflow-hidden rounded-xl border border-input bg-white p-1.5 transition-[border-color] hover:border-brand max-sm:h-40",
          last > 0 && "pb-9",
          className,
        )}
        style={{ aspectRatio: `${Math.min(w, 2.4 * h)} / ${h}` }}
        aria-label={
          "Open your drawing" +
          (last ? ", with " + versions(last) : "") +
          (text ? ". Text on it: " + text.slice(0, 200) : "")
        }
        onClick={() => setOpen(true)}
      >
        {src && <img className="size-full object-contain" src={src} alt="" />}
        {last > 0 && (
          <span className="absolute right-2 bottom-2 rounded-full bg-neutral-900/80 px-2.5 py-0.5 text-xs font-[550] text-white">
            {versions(last)}
          </span>
        )}
      </button>
      {open && (
        <Viewer pictures={pictures} start={last} onClose={() => setOpen(false)}>
          {onContinue && (
            <Button
              variant="outline"
              className="pointer-coarse:h-11"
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
