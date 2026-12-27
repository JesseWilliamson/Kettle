"use client";

// Something small beside a place in the text: a menu, a bar, a field. It stays
// in the window, above the keyboard of a phone, and moves along when one scrolls.
import { useEffect, useLayoutEffect, useRef, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "cn";
import type { Anchor } from "./ui";

export const surface = "rounded-[12px] border border-input bg-popover text-popover-foreground shadow-pop";
const MARGIN = 8;

export function Float({
  at,
  side = "below",
  align = "start",
  gap = 6,
  onLeave,
  className,
  children,
  ...props
}: Omit<ComponentProps<"div">, "children"> & {
  at: Anchor;
  side?: "below" | "above";
  align?: "start" | "center";
  gap?: number;
  /** A press outside, or Escape inside. */
  onLeave?: () => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const where = useRef<"below" | "above">(undefined);
  const place = () => {
    const dom = box.current;
    const rect = at();
    if (!dom || !rect) return;
    const view = window.visualViewport;
    const under = document.querySelector<HTMLElement>(".ne-bar")?.offsetHeight ?? 0;
    const [top, height, width] = [view?.offsetTop ?? 0, (view?.height ?? innerHeight) - under, view?.width ?? innerWidth];
    const { offsetWidth: w, offsetHeight: h } = dom;
    const room = { below: top + height - rect.bottom - gap - MARGIN, above: rect.top - top - gap - MARGIN };
    // It stays on the side where it opened, so that it doesn't jump while one types.
    const other = side === "below" ? "above" : "below";
    where.current ??= room[side] < Math.min(h, 260) && room[other] > room[side] ? other : side;
    const y = where.current === "below" ? rect.bottom + gap : rect.top - gap - h;
    const x = align === "center" ? rect.left + rect.width / 2 - w / 2 : rect.left;
    dom.style.transform = `translate(${Math.round(Math.max(MARGIN, Math.min(x, width - w - MARGIN)))}px, ${Math.round(Math.max(top + MARGIN, Math.min(y, top + height - h - MARGIN)))}px)`;
    dom.style.setProperty("--room", Math.max(160, Math.min(380, room[where.current])) + "px");
    dom.style.visibility = rect.bottom < top - 40 || rect.top > top + height + 40 ? "hidden" : "visible";
  };
  useLayoutEffect(place);
  useEffect(() => {
    const view = window.visualViewport;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    view?.addEventListener("resize", place);
    view?.addEventListener("scroll", place);
    const watch = new ResizeObserver(place);
    watch.observe(box.current!);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      view?.removeEventListener("resize", place);
      view?.removeEventListener("scroll", place);
      watch.disconnect();
    };
  });
  const leave = useRef(onLeave);
  leave.current = onLeave;
  useEffect(() => {
    const press = (e: PointerEvent) => box.current?.contains(e.target as Node) || (e.target as HTMLElement).closest?.("[data-radix-popper-content-wrapper]") || leave.current?.();
    document.addEventListener("pointerdown", press, true);
    return () => document.removeEventListener("pointerdown", press, true);
  }, []);
  return createPortal(
    <div
      ref={box}
      className={cn("fixed top-0 left-0 z-60", className)}
      style={{ visibility: "hidden" }}
      onKeyDown={(e) => {
        if (e.key !== "Escape" || !onLeave) return;
        e.stopPropagation();
        onLeave();
      }}
      {...props}
    >
      <div className={cn("motion-safe:animate-pop", surface, "overflow-hidden")}>{children}</div>
    </div>,
    document.body,
  );
}
