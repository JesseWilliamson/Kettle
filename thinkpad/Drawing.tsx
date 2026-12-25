"use client";
// A drawing outside the canvas: the pictures that will be sent, a sent
// drawing in the chat, and the viewer both open.
import { useEffect, useState, type ReactNode } from "react";
import { Dialog } from "radix-ui";
import { ChevronLeft, ChevronRight, PenLine, RotateCw, X } from "lucide-react";
import { setSteps, shotsToSend, useSteps } from "./pads.ts";
import type { Drawing, Shot, Work } from "./types.ts";
import "./thinkpad.css";

const time = (seconds: number) => Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
const caption = (s: { at: number; change?: "erased" }, last: boolean) =>
  last ? "Finished drawing" : `After ${time(s.at)}${s.change ? ", before you changed it" : ""}`;
export const describe = (count: number) =>
  count < 2 ? "Finished drawing" : `Finished drawing and ${count - 1} earlier ${count === 2 ? "version" : "versions"}`;

type Picture = { w: number; h: number; at: number; change?: "erased"; src?: string };

function Viewer({
  pictures,
  start,
  onClose,
  foot,
}: {
  pictures: Picture[];
  start: number;
  onClose: () => void;
  foot?: ReactNode;
}) {
  const [picked, setPicked] = useState(start);
  const at = Math.min(picked, pictures.length - 1);
  const shot = pictures[at];
  const go = (by: number) => setPicked(Math.max(0, Math.min(pictures.length - 1, at + by)));
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fa-overlay" />
        <Dialog.Content
          className="drawing-viewer"
          aria-describedby={undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") go(-1);
            else if (e.key === "ArrowRight") go(1);
          }}
        >
          <div className="drawing-viewer-head">
            <Dialog.Title aria-live="polite">{caption(shot, at === pictures.length - 1)}</Dialog.Title>
            <Dialog.Close className="fa-icon-btn" aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          <div className="drawing-paper">
            {shot.src ? <img src={shot.src} alt={caption(shot, at === pictures.length - 1)} /> : <span className="fa-spinner" role="status" aria-label="Loading drawing" />}
          </div>
          {pictures.length > 1 && (
            <div className="drawing-film">
              <button type="button" className="fa-icon-btn" aria-label="Earlier" disabled={at === 0} onClick={() => go(-1)}>
                <ChevronLeft />
              </button>
              <Thumbs pictures={pictures} current={at} onPick={setPicked} />
              <button type="button" className="fa-icon-btn" aria-label="Later" disabled={at === pictures.length - 1} onClick={() => go(1)}>
                <ChevronRight />
              </button>
            </div>
          )}
          {foot && <div className="drawing-viewer-foot">{foot}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Thumbs({ pictures, current, onPick }: { pictures: Picture[]; current?: number; onPick: (i: number) => void }) {
  return (
    <ol className="drawing-thumbs">
      {pictures.map((p, i) => (
        <li key={i}>
          <button
            type="button"
            className="drawing-thumb"
            aria-label={"View: " + caption(p, i === pictures.length - 1)}
            aria-current={current === i || undefined}
            onClick={() => onPick(i)}
          >
            {p.src && <img src={p.src} alt="" />}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** Turns the pictures of work in progress on or off, for every drawing. */
export function StepsSwitch({ id }: { id: string }) {
  const steps = useSteps();
  return (
    <span className="pad-steps">
      <button type="button" id={id} role="switch" aria-checked={steps} className="pad-switch" onClick={() => setSteps(!steps)}>
        <i />
      </button>
      <label htmlFor={id}>Include earlier versions</label>
    </span>
  );
}

/** Exactly what will go with the answer or message, each picture openable. */
export function GoingOut({ work, switchId }: { work: Work; switchId: string }) {
  const steps = useSteps();
  const [open, setOpen] = useState<number>();
  const shots: Shot[] = shotsToSend(work, steps);
  return (
    <>
      <Thumbs pictures={shots} onPick={setOpen} />
      {open !== undefined && (
        <Viewer
          pictures={shots}
          start={open}
          onClose={() => setOpen(undefined)}
          foot={
            <>
              <p>These pictures are sent. Earlier versions show how you got there.</p>
              <StepsSwitch id={switchId + "-viewer"} />
            </>
          }
        />
      )}
    </>
  );
}

/** A sent drawing in the chat: a thumbnail that opens large. */
export function SentDrawing({
  drawing,
  load,
  onContinue,
}: {
  drawing: Drawing;
  /** Fetches one picture as a data or blob URL. */
  load: (index: number) => Promise<string>;
  /** Opens the drawing on the thinkpad again. Left out when it can't be. */
  onContinue?: () => void;
}) {
  const last = drawing.images.length - 1;
  const [sources, setSources] = useState<Record<number, string>>({});
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [tries, setTries] = useState(0);
  const src = (i: number) => drawing.local?.shots[i]?.src ?? sources[i];
  const missing = drawing.images.map((_, i) => i).filter((i) => !src(i) && (open || i === last));
  useEffect(() => {
    let current = true;
    setFailed(false);
    for (const i of missing)
      load(i).then(
        (s) => current && setSources((all) => ({ ...all, [i]: s })),
        () => current && setFailed(true),
      );
    return () => {
      current = false;
    };
    // The pictures of a drawing never change; what is missing follows from these.
  }, [drawing.id, open, tries]);
  const { w, h } = drawing.images[last];
  const pictures = drawing.images.map((d, i) => ({ ...d, src: src(i) }));
  if (failed && !src(last))
    return (
      <button type="button" className="drawing-failed" onClick={() => setTries(tries + 1)}>
        <RotateCw aria-hidden="true" /> Couldn’t load the drawing. Try again
      </button>
    );
  return (
    <div className="drawing-sent">
      <button
        type="button"
        className="drawing-card"
        aria-label={"Open your drawing" + (last ? `, with ${last} earlier ${last === 1 ? "version" : "versions"}` : "") + (drawing.text ? ". Text on it: " + drawing.text.slice(0, 200) : "")}
        onClick={() => setOpen(true)}
      >
        <span className="drawing-paper" style={{ aspectRatio: `${w} / ${h}` }}>
          {src(last) && <img src={src(last)} alt="" />}
        </span>
        {last > 0 && (
          <span className="drawing-count">
            {last} earlier {last === 1 ? "version" : "versions"}
          </span>
        )}
      </button>
      {open && (
        <Viewer
          pictures={pictures}
          start={last}
          onClose={() => setOpen(false)}
          foot={
            onContinue && (
              <button
                type="button"
                className="fa-btn"
                onClick={() => {
                  setOpen(false);
                  onContinue();
                }}
              >
                <PenLine /> Continue from this drawing
              </button>
            )
          }
        />
      )}
    </div>
  );
}
