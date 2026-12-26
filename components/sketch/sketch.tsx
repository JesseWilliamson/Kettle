"use client";

// A still sketch in a reply (cloud/SKETCHES.md), painted on a canvas in the
// page's colours by the drawing pad's engine, which is loaded with the first one.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { useStyle } from "@/lib/figures/use-style";
import { useLarge } from "@/components/interactive/enlarge";
import { Button } from "@/components/ui/button";
import { colors } from "@/lib/draw/palette";
import { useLook } from "@/lib/draw/theme";
import { layoutIn, LEAST_SCALE, type SketchRef } from "@/lib/schema/sketch";
import "@/components/interactive/interactive.css";
import "./sketch.css";

/** Of a canvas; phones refuse bigger ones. */
const MOST_PIXELS = 12_000_000;
const LARGEST_SCALE = 2.2;

/** Which of the two layouts to show in this room, and how big. */
function fit(data: SketchRef, room: { width: number; height?: number }) {
  const scaleOf = (p: SketchRef["wide"]) => Math.min(room.width / p.w, room.height ? Math.max(room.height / p.h, LEAST_SCALE) : 1, room.height ? LARGEST_SCALE : 1);
  const picture = data[layoutIn(room.width, data.wide)];
  return { picture, scale: Math.max(LEAST_SCALE, scaleOf(picture)) };
}

export const SketchFigure = memo(function SketchFigure({ data }: { data: SketchRef }) {
  const card = useRef<HTMLDialogElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLSpanElement>(null);
  const { large, place, toggle, close } = useLarge(card);
  const look = useLook();
  const { hand } = useStyle();
  const [room, setRoom] = useState<{ width: number; height?: number }>();
  const [sharp, setSharp] = useState(1);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState(0);

  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => {
      if (!el.clientWidth) return;
      const style = getComputedStyle(el);
      const sides = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const ends = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      // Large, the card is as big as the picture, so the window says how big that is.
      const edge = window.innerWidth < 640 ? 0 : 50;
      setRoom(large ? { width: Math.min(1100, window.innerWidth - edge) - sides, height: window.innerHeight - edge - ends } : { width: el.clientWidth - sides });
      setSharp(window.devicePixelRatio || 1);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [large, failed]);

  const shown = useMemo(() => room && fit(data, room), [data, room]);
  const { picture, scale = 1 } = shown ?? {};
  useEffect(() => {
    if (!picture || failed) return;
    let current = true;
    const pixels = Math.min(scale * sharp, Math.sqrt(MOST_PIXELS / (picture.w * picture.h)));
    import("@/lib/sketch/paint")
      .then(({ paint }) => paint(picture, pixels, colors(look), hand))
      .then((canvas) => {
        if (!current) return;
        canvas.removeAttribute("style");
        sheet.current?.replaceChildren(canvas);
      })
      .catch((e) => {
        console.error("sketch", e);
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [picture, scale, sharp, look, hand, failed, run]);

  if (failed)
    return (
      <div className="ia-card ia-note" role="figure" aria-label={data.alt}>
        <p>{data.alt}</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setFailed(false);
            setRun(run + 1);
          }}
        >
          Draw it again
        </Button>
      </div>
    );
  return (
    <div className="flow-root" style={large ? { height: place } : undefined}>
      <dialog
        open
        className="ia-card sk-card"
        ref={card}
        role={large ? "dialog" : "figure"}
        aria-label={data.alt}
        data-large={large || undefined}
        onCancel={(e) => {
          e.preventDefault();
          close();
        }}
        onClick={(e) => large && e.target === card.current && close()}
      >
        {large && (
          <Button variant="ghost" size="icon" className="sk-close" aria-label="Close" onClick={close}>
            <X aria-hidden />
          </Button>
        )}
        <div className="ia-frame sk-frame" ref={frame}>
          <button type="button" className="sk-open" aria-label={large ? "Make the sketch small again" : "Enlarge the sketch"} onClick={toggle}>
            <span ref={sheet} data-grows className="sk-sheet" style={picture && { width: picture.w * scale, height: picture.h * scale }} />
          </button>
        </div>
      </dialog>
    </div>
  );
});
