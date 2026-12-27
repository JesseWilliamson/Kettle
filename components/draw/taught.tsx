"use client";

// What the teacher did on the whiteboard or the calculator, as a part of its
// reply: a picture of it, a line about it, and the way there.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PenLine } from "lucide-react";
import { KeepsEnd } from "@/components/keeps-end";
import { Button } from "@/components/ui/button";
import type { BoardRef } from "@/lib/draw/hand";
import type { Sendable } from "@/lib/draw/pads";
import { boardOf, openTaughtBoard } from "@/lib/draw/teach";
import { useThemed } from "@/lib/draw/theme";

/** Pictures made on this page. */
const made = new WeakMap<object, Promise<Sendable | undefined>>();
function drawn<Ref extends object>(ref: Ref, draw: (ref: Ref) => Promise<Sendable | undefined>) {
  let picture = made.get(ref);
  if (!picture) {
    picture = draw(ref);
    picture.catch(() => made.delete(ref));
    made.set(ref, picture);
  }
  return picture;
}

/** `of` is what the picture is made from, and the same object as long as it is the same. */
export function TaughtCard<Ref extends object>({ of, name, shows, draw, open, opener, children }: { of: Ref; name: string; shows: string; draw: (of: Ref) => Promise<Sendable | undefined>; open: () => Promise<unknown>; opener: ReactNode; children?: ReactNode }) {
  const frame = useRef<HTMLElement>(null);
  const [picture, setPicture] = useState<Sendable>();
  // Drawn once it comes near: a long chat may have many.
  useEffect(() => {
    let current = true;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        watch.disconnect();
        drawn(of, draw).then(
          (next) => current && setPicture(next),
          (e) => console.error("taught", e),
        );
      },
      { rootMargin: "400px" },
    );
    watch.observe(frame.current!);
    return () => {
      current = false;
      watch.disconnect();
    };
  }, [of]);
  const shown = useThemed(picture?.picture.src, picture ?? {}, "--background");
  const go = () => void open().catch((e) => console.error("taught", e));
  return (
    <KeepsEnd>
      <figure ref={frame} aria-label={`${name}: ${shows}`} className="flex w-fit max-w-full flex-col overflow-hidden rounded-[14px] border border-input">
        <button type="button" className="block h-[250px] max-w-full cursor-pointer bg-background max-sm:h-[200px]" style={{ aspectRatio: picture ? `${picture.picture.w} / ${picture.picture.h}` : "1.4" }} tabIndex={-1} aria-hidden="true" onClick={go}>
          {shown && <img className="size-full animate-in object-contain duration-200 fade-in-0" src={shown} alt="" />}
        </button>
        {/* As wide as the picture, however long the words are. */}
        <figcaption className="flex w-0 min-w-full flex-col gap-1.5 border-t bg-raised px-3 py-2 text-[13px] leading-[1.45]">
          <span className="wrap-anywhere">{shows}</span>
          {children}
          <Button variant="outline" size="sm" className="self-start pointer-coarse:h-11" onClick={go}>
            {opener}
          </Button>
        </figcaption>
      </figure>
    </KeepsEnd>
  );
}

export function TaughtBoard({ board, chatId }: { board: BoardRef; chatId?: string }) {
  return (
    <TaughtCard
      of={board}
      name="On the whiteboard"
      shows={board.shows}
      draw={(ref) => boardOf(chatId, ref, true)}
      open={() => openTaughtBoard(chatId, board)}
      opener={
        <>
          <PenLine /> Open on the whiteboard
        </>
      }
    />
  );
}
