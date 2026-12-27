// Dragging with a mouse at once, by touch after holding. What is dragged follows
// as a copy; where it would go is asked of the view.
import { useEffect, useRef, useState, type PointerEvent as Press } from "react";

/** `edge`: which side of the thing at `id` it would go to. */
export type Place = { id: string; edge?: "before" | "after" };
/** The element with this data attribute at a point, beside the dragged one, and how far one is into it. */
export function under(x: number, y: number, name: string): { id: string; box: DOMRect } | undefined {
  for (const at of document.elementsFromPoint(x, y)) {
    const found = at.closest<HTMLElement>(`[data-${name}]`);
    if (found) return { id: found.getAttribute("data-" + name)!, box: found.getBoundingClientRect() };
  }
}
export function useDrag<P extends object>({ find, drop, scroller }: { find: (x: number, y: number, id: string) => P | null; drop: (id: string, place: P) => void; scroller?: () => HTMLElement | null }) {
  const [state, setState] = useState<{ id: string; place: P | null } | null>(null);
  const live = useRef({ find, drop, scroller });
  live.current = { find, drop, scroller };
  const stop = useRef(() => {});
  useEffect(() => () => stop.current(), []);
  const press = (id: string) => (e: Press<HTMLElement>) => {
    if (e.button || (e.target as HTMLElement).closest("input, textarea")) return;
    const source = e.currentTarget.closest<HTMLElement>("[data-drag]") ?? e.currentTarget;
    const touch = e.pointerType === "touch";
    const start = { x: e.clientX, y: e.clientY };
    let ghost: HTMLElement | undefined;
    let place: P | null = null;
    let [x, y, frame] = [start.x, start.y, 0];
    const begin = () => {
      const box = source.getBoundingClientRect();
      ghost = source.cloneNode(true) as HTMLElement;
      ghost.removeAttribute("id");
      ghost.inert = true;
      ghost.classList.add("db-ghost");
      Object.assign(ghost.style, { width: Math.min(box.width, 420) + "px", height: box.height + "px", "--x": box.left - start.x + "px", "--y": box.top - start.y + "px" });
      ghost.style.setProperty("--x", Math.max(box.left - start.x, -200) + "px");
      ghost.style.setProperty("--y", box.top - start.y + "px");
      document.body.append(ghost);
      document.body.classList.add("db-dragging");
      if (touch) navigator.vibrate?.(8);
      window.getSelection()?.removeAllRanges();
      const tick = () => {
        // Near an edge, what is behind scrolls.
        const area = live.current.scroller?.();
        const page = source.closest<HTMLElement>(".note-page");
        const near = (at: number, from: number, to: number) => (at < from + 40 ? -(from + 40 - at) / 4 : at > to - 40 ? (at - to + 40) / 4 : 0);
        if (area) {
          const b = area.getBoundingClientRect();
          area.scrollLeft += near(x, Math.max(0, b.left), Math.min(innerWidth, b.right));
        }
        if (page) {
          const b = page.getBoundingClientRect();
          page.scrollTop += near(y, b.top, b.bottom);
        }
        look();
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
    const look = () => {
      if (!ghost) return;
      ghost.style.transform = `translate(calc(${x}px + var(--x)), calc(${y}px + var(--y)))`;
      const next = live.current.find(x, y, id);
      if (JSON.stringify(next) !== JSON.stringify(place) || !state) setState({ id, place: (place = next) });
    };
    const hold = touch ? window.setTimeout(begin, 320) : 0;
    const move = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      [x, y] = [e.clientX, e.clientY];
      const far = Math.hypot(x - start.x, y - start.y);
      if (!ghost && touch && far > 8) return end();
      if (!ghost && !touch && far > 5) begin();
    };
    const pointer = e.pointerId;
    const still = (e: TouchEvent) => ghost && e.preventDefault();
    const quiet = (e: Event) => (e.preventDefault(), e.stopPropagation());
    const end = () => {
      window.clearTimeout(hold);
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", end);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("touchmove", still);
      window.removeEventListener("contextmenu", still as any);
      ghost?.remove();
      document.body.classList.remove("db-dragging");
      ghost = undefined;
      setState(null);
    };
    const up = () => {
      const to = ghost && place;
      if (ghost) {
        // The click that follows isn't one.
        window.addEventListener("click", quiet, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", quiet, true));
      }
      end();
      if (to) live.current.drop(id, to);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ghost) quiet(e), end();
    };
    stop.current = end;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", end);
    window.addEventListener("keydown", key, true);
    window.addEventListener("touchmove", still, { passive: false });
    window.addEventListener("contextmenu", still as any);
  };
  return { press, dragging: state?.id, place: state?.place ?? null };
}
