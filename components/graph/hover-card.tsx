import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Statement } from "@/components/statement";

const gap = 16;
/** What the proposition under the pointer says, once the pointer has rested on it. */
export function HoverCard({ text, at }: { text?: string; at: { x: number; y: number } }) {
  const [shown, setShown] = useState<string>();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setShown(undefined);
    if (!text) return;
    const timer = window.setTimeout(() => setShown(text), 450);
    return () => clearTimeout(timer);
  }, [text]);
  const visible = !!shown && shown === text;
  // Above the pointer, as the name is below the dot; inside the graph.
  useLayoutEffect(() => {
    const el = box.current;
    const area = el?.offsetParent;
    if (!el || !area) return;
    const x = Math.max(8, Math.min(at.x - el.offsetWidth / 2, area.clientWidth - el.offsetWidth - 8));
    const y = at.y - el.offsetHeight - gap;
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y < 8 ? at.y + 48 : y)}px)`;
  }, [visible]);
  if (!visible) return null;
  return (
    <div
      ref={box}
      role="tooltip"
      className="pointer-events-none absolute top-0 left-0 z-3 w-max max-w-[min(340px,calc(100%-16px))] rounded-[10px] border border-(--graph-edge) bg-(--graph-pop) px-3 py-2 text-[13px] leading-[1.5] text-pretty shadow-(--graph-shadow) animate-in duration-120 fade-in-0"
    >
      <Statement text={shown} />
    </div>
  );
}
