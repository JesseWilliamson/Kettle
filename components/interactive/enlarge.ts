import { useLayoutEffect, useRef, useState, type RefObject } from "react";

const OPENS = { duration: 420, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };
const CLOSES = { duration: 240, easing: "cubic-bezier(0.4, 0, 0.2, 1)" };
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** What is seen to grow: the picture in the card, or all of the card. */
const grows = (card: HTMLElement) => card.querySelector<HTMLElement>("[data-grows]") ?? card;

/** Its place in the reply, and how the card looks there. */
type Home = { x: number; y: number; width: number; look: { backgroundColor: string; borderColor: string } };
/** Moves and shrinks the card so that what grows lies over its place in the reply. */
function over(card: HTMLElement, home: Home) {
  const outer = card.getBoundingClientRect();
  const inner = grows(card).getBoundingClientRect();
  const scale = inner.width ? home.width / inner.width : 1;
  const x = home.x - outer.x - scale * (inner.x - outer.x);
  const y = home.y - outer.y - scale * (inner.y - outer.y);
  return { transformOrigin: "0 0", transform: `translate(${x}px, ${y}px) scale(${scale})`, ...home.look };
}

/**
 * Shows a card of a reply as a modal over everything and back again: it grows
 * out of its place and returns to it. It stays the same element: moving a
 * page's frame in the document would reload it. What is behind can't be reached
 * meanwhile, and `place` is the height the reply keeps for it.
 */
export function useLarge(card: RefObject<HTMLDialogElement | null>) {
  const [large, setLarge] = useState(false);
  const [place, setPlace] = useState(0);
  /** Where it was, from the corner of the element around it, which stays. */
  const home = useRef<Home>(null);
  const closing = useRef(false);
  const target = (el: HTMLElement): Home => {
    const around = el.parentElement!.getBoundingClientRect();
    return { ...home.current!, x: around.x + home.current!.x, y: around.y + home.current!.y };
  };
  useLayoutEffect(() => {
    const el = card.current!;
    if (!large) return;
    closing.current = false;
    el.removeAttribute("open");
    el.showModal();
    // After the card has taken its new size, still before it is painted.
    queueMicrotask(() => {
      if (el.isConnected && !still()) el.animate([over(el, target(el)), { transformOrigin: "0 0", transform: "none" }], OPENS);
    });
    return () => {
      // These lay out the page before the card is back: its place is held
      // meanwhile, or a chat at its end would scroll.
      const around = el.parentElement!;
      around.style.minHeight = `${place}px`;
      el.getAnimations().forEach((a) => a.cancel());
      delete el.dataset.closing;
      el.close();
      el.setAttribute("open", "");
      around.style.minHeight = "";
    };
  }, [large]);
  const open = () => {
    const el = card.current!;
    const around = el.parentElement!.getBoundingClientRect();
    const { x, y, width } = grows(el).getBoundingClientRect();
    const { backgroundColor, borderColor } = getComputedStyle(el);
    home.current = { x: x - around.x, y: y - around.y, width, look: { backgroundColor, borderColor } };
    setPlace(around.height);
    setLarge(true);
  };
  const close = () => {
    const el = card.current;
    if (!large || closing.current) return;
    if (!el || still()) return setLarge(false);
    closing.current = true;
    el.dataset.closing = "";
    // Closed in the middle of opening, it goes back from where it is.
    const { transform, backgroundColor, borderColor } = getComputedStyle(el);
    const from = { transformOrigin: "0 0", transform, backgroundColor, borderColor };
    el.getAnimations().forEach((a) => a.cancel());
    const back = el.animate([from, over(el, target(el))], { ...CLOSES, fill: "forwards" });
    back.onfinish = () => setLarge(false);
  };
  return { large, place, toggle: () => (large ? close() : open()), close };
}
