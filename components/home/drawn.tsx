"use client";

// A sketch that draws itself once it is seen.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { colors } from "@/lib/draw/palette";
import { useLook } from "@/lib/draw/theme";
import type { Picture } from "@/lib/schema/sketch";
import "./look";
import { card } from "./try-it";

/** Below this the wide layout's words get too small to read. */
const LEAST = 0.72;

/** Fills the element it is in, whose size doesn't depend on it. */
export function Drawn({ wide, narrow, most, left }: { wide: Picture; narrow: Picture; /** Its largest scale. */ most: number; left?: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useLook();
  const [room, setRoom] = useState<{ w: number; h: number }>();
  const [seen, setSeen] = useState(false);
  /** Drawn once already: with other colours or another size it is simply there. */
  const drawn = useRef(false);

  useLayoutEffect(() => {
    const el = frame.current!;
    const measure = new ResizeObserver(() => setRoom({ w: el.clientWidth, h: el.clientHeight }));
    measure.observe(el);
    const watch = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { threshold: 0.4 });
    watch.observe(el);
    return () => {
      measure.disconnect();
      watch.disconnect();
    };
  }, []);

  const scaleOf = (p: Picture) => (room ? Math.min(most, room.w / p.w, room.h / p.h) : 0);
  const picture = scaleOf(wide) >= Math.min(LEAST, scaleOf(narrow)) ? wide : narrow;
  const scale = scaleOf(picture);
  useEffect(() => {
    const el = canvas.current;
    if (!scale || !seen || !el) return;
    let live = true;
    const sharp = scale * Math.min(3, window.devicePixelRatio || 1);
    const atOnce = drawn.current || matchMedia("(prefers-reduced-motion: reduce)").matches;
    // The question comes first: it can be answered before there is a drawing.
    Promise.allSettled([card])
      .then(() => import("./pen"))
      .then(({ drawOn }) => drawOn(el, picture, sharp, colors(look), atOnce, () => live))
      .then(() => {
        if (!live) return;
        drawn.current = true;
        el.dataset.drawn = "";
      })
      .catch((e) => console.error("sketch", e));
    return () => {
      live = false;
    };
  }, [picture, scale, look, seen]);

  return (
    <div ref={frame} className={"absolute inset-0 flex items-center " + (left ? "justify-start" : "justify-center")}>
      <canvas ref={canvas} style={{ width: picture.w * scale, height: picture.h * scale }} />
    </div>
  );
}
