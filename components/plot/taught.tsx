"use client";

// What the teacher did on the calculator, as a part of its reply: a picture of
// it, what was changed of the person's own, and the way there.
import { useEffect, useRef, useState } from "react";
import { ChartSpline } from "lucide-react";
import { Markdown } from "@/components/chat/markdown";
import { KeepsEnd } from "@/components/keeps-end";
import { Button } from "@/components/ui/button";
import { useThemed } from "@/lib/draw/theme";
import type { PlotDraft } from "@/lib/plot/drafts";
import type { CalculatorRef } from "@/lib/plot/hand";
import { openTaught, taughtPlot } from "@/lib/plot/teach";

/** Pictures made on this page. */
const made = new WeakMap<CalculatorRef, Promise<PlotDraft | undefined>>();
function drawn(ref: CalculatorRef, chatId?: string) {
  let picture = made.get(ref);
  if (!picture) {
    picture = Promise.all([import("@/lib/plot/render"), taughtPlot(chatId, ref)]).then(([{ renderPlot }, plot]) => renderPlot(plot));
    picture.catch(() => made.delete(ref));
    made.set(ref, picture);
  }
  return picture;
}

export function Taught({ calculator, chatId }: { calculator: CalculatorRef; chatId?: string }) {
  const { shows, changed } = calculator;
  const frame = useRef<HTMLElement>(null);
  const [picture, setPicture] = useState<PlotDraft>();
  // Drawn once it comes near: a long chat may have many.
  useEffect(() => {
    let current = true;
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        watch.disconnect();
        drawn(calculator, chatId).then(
          (next) => current && setPicture(next),
          (e) => console.error("plot", e),
        );
      },
      { rootMargin: "400px" },
    );
    watch.observe(frame.current!);
    return () => {
      current = false;
      watch.disconnect();
    };
  }, [calculator, chatId]);
  const shown = useThemed(picture?.picture.src, picture ?? {}, "--background");
  const open = () => void openTaught(chatId, calculator).catch((e) => console.error("plot", e));
  return (
    <KeepsEnd>
      <figure ref={frame} aria-label={"On the calculator: " + shows} className="flex w-fit max-w-full flex-col overflow-hidden rounded-[14px] border border-input">
        <button type="button" className="block h-[250px] max-w-full cursor-pointer bg-background max-sm:h-[200px]" style={{ aspectRatio: picture ? `${picture.picture.w} / ${picture.picture.h}` : "1.4" }} tabIndex={-1} aria-hidden="true" onClick={open}>
          {shown && <img className="size-full animate-in object-contain duration-200 fade-in-0" src={shown} alt="" />}
        </button>
        {/* As wide as the picture, however long the words are. */}
        <figcaption className="flex w-0 min-w-full flex-col gap-1.5 border-t bg-raised px-3 py-2 text-[13px] leading-[1.45]">
          <span className="wrap-anywhere">{shows}</span>
          {changed?.map((line, i) => (
            <div key={i} className="text-muted-foreground [&_*]:text-[13px]">
              <Markdown text={line} streaming={false} />
            </div>
          ))}
          <Button variant="outline" size="sm" className="self-start pointer-coarse:h-11" onClick={open}>
            <ChartSpline /> Open in the calculator
          </Button>
        </figcaption>
      </figure>
    </KeepsEnd>
  );
}
