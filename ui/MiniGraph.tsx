import { useRef, useLayoutEffect, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Network, Pin, PinOff, X } from "lucide-react";
import "./mini.css";

const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
type Props = {
  children: ReactNode;
  pin: () => void;
  pinned: boolean;
  dismiss: () => void;
};

export function MiniGraph({ children, pin, pinned, dismiss }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [folded, fold] = useState(false);
  useLayoutEffect(() => {
    const panel = box.current!,
      parent = panel.parentElement!;
    const observer = new ResizeObserver(() => {
      if (!panel.style.left) return;
      panel.style.left =
        clamp(panel.offsetLeft, parent.clientWidth - panel.offsetWidth) + "px";
      panel.style.top =
        clamp(panel.offsetTop, parent.clientHeight - panel.offsetHeight) + "px";
    });
    observer.observe(parent);
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="mini-graph" data-folded={folded}>
      <div
        className="mini-bar"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as HTMLElement).closest("button"))
            return;
          const bar = e.currentTarget,
            panel = box.current!,
            parent = panel.parentElement!,
            x = e.clientX - panel.offsetLeft,
            y = e.clientY - panel.offsetTop;
          bar.setPointerCapture(e.pointerId);
          bar.onpointermove = (m) => {
            panel.style.right = panel.style.bottom = "auto";
            panel.style.left =
              clamp(m.clientX - x, parent.clientWidth - panel.offsetWidth) +
              "px";
            panel.style.top =
              clamp(m.clientY - y, parent.clientHeight - panel.offsetHeight) +
              "px";
          };
          bar.onlostpointercapture = () => (bar.onpointermove = null);
        }}
      >
        <Network />
        <span>Local graph</span>
        <i />
        {!folded && (
          <button
            aria-label={pinned ? "Unpin local graph" : "Pin local graph"}
            onClick={pin}
          >
            {pinned ? <PinOff /> : <Pin />}
          </button>
        )}
        <button
          aria-label={folded ? "Expand mini graph" : "Collapse mini graph"}
          onClick={() => fold(!folded)}
        >
          {folded ? <ChevronUp /> : <ChevronDown />}
        </button>
        <button aria-label="Close mini graph" onClick={dismiss}>
          <X />
        </button>
      </div>
      {!folded && children}
    </div>
  );
}
