import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { Dialog, DialogClose, DialogOverlay, DialogPortal, DialogTitle } from "@/components/ui/dialog";
import { GraphButton } from "./graph-button";

/**
 * A bottom sheet for narrow screens. Only its grip drags, so scrolling and
 * sliders never dismiss it.
 */
export function GraphSheet({
  title,
  close,
  closed,
  closeLabel,
  children,
}: {
  title: string;
  close: () => void;
  closed?: (e: Event) => void;
  closeLabel: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const start = useRef<{ y: number; time: number; pointer: number } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    function place() {
      const el = box.current;
      if (!el || !viewport) return;
      el.style.setProperty("--graph-vh", viewport.height + "px");
      el.style.setProperty("--graph-bottom", Math.max(0, innerHeight - viewport.height - viewport.offsetTop) + "px");
    }
    place();
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, []);
  function end(e: PointerEvent) {
    const drag = start.current;
    if (!drag || drag.pointer !== e.pointerId) return;
    const dy = e.clientY - drag.y;
    start.current = null;
    if (box.current) box.current.style.removeProperty("transform");
    if (e.type === "pointerup" && (dy > 82 || (dy > 38 && dy / (e.timeStamp - drag.time) > 0.55))) close();
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogPortal>
        <DialogOverlay className="bg-[#06080a66] data-[state=open]:animate-none" />
        <DialogPrimitive.Content
          ref={box}
          className="graph-theme fixed inset-x-0 bottom-(--graph-bottom,0px) z-81 mx-auto flex max-h-[calc(var(--graph-vh,100dvh)*0.83)] w-[min(100%,560px)] animate-[graph-sheet_0.16s_ease-out] flex-col overflow-hidden rounded-t-[20px] border border-b-0 border-(--graph-hair) bg-(--graph-side) px-4 pb-[max(env(safe-area-inset-bottom),12px)] text-(--graph-ink) shadow-[0_-8px_48px_#0003] outline-none [@media(max-height:520px)]:max-h-[calc(var(--graph-vh,100dvh)-12px)]"
          aria-describedby={undefined}
          onKeyDown={(e) => e.stopPropagation()}
          onCloseAutoFocus={closed}
          onOpenAutoFocus={(e) => {
            // Focusing a field would bring up the keyboard.
            e.preventDefault();
            (e.target as HTMLElement).focus({ preventScroll: true });
          }}
        >
          {/* fa-graph-grip is a hook for the tests. */}
          <div
            className="fa-graph-grip h-[23px] flex-none cursor-grab touch-none after:mx-auto after:mt-[9px] after:block after:h-1 after:w-10 after:rounded-[10px] after:bg-(--graph-dim) after:opacity-60 [@media(max-height:520px)]:h-3.5 [@media(max-height:520px)]:after:mt-[5px]"
            aria-hidden="true"
            onPointerDown={(e) => {
              if (start.current) return;
              start.current = { y: e.clientY, time: e.timeStamp, pointer: e.pointerId };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (box.current && start.current?.pointer === e.pointerId)
                box.current.style.transform = "translateY(" + Math.max(0, e.clientY - start.current.y) + "px)";
            }}
            onPointerUp={end}
            onPointerCancel={end}
            onLostPointerCapture={end}
          />
          <div className="mb-1 flex flex-none items-center justify-between gap-1">
            <DialogTitle className="truncate text-[17px] leading-[1.3] font-bold tracking-[-0.02em]">
              {title}
            </DialogTitle>
            <DialogClose asChild>
              <GraphButton className="min-h-11 min-w-11 touch-manipulation" aria-label={closeLabel}>
                <X className="size-[19px]" />
              </GraphButton>
            </DialogClose>
          </div>
          {children}
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
