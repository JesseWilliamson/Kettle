import { useLayoutEffect, useState, type RefObject } from "react";

/**
 * Shows a card of a reply as a modal over everything and back again. It stays
 * the same element: moving a page's frame in the document would reload it. What
 * is behind can't be reached meanwhile, and `place` is the height the reply
 * keeps for it.
 */
export function useLarge(card: RefObject<HTMLDialogElement | null>) {
  const [large, setLarge] = useState(false);
  const [place, setPlace] = useState(0);
  useLayoutEffect(() => {
    const el = card.current!;
    if (!large) return;
    el.removeAttribute("open");
    el.showModal();
    return () => {
      el.close();
      el.setAttribute("open", "");
    };
  }, [large]);
  const toggle = () => {
    if (!large) setPlace(card.current!.offsetHeight);
    setLarge(!large);
  };
  return { large, place, toggle, close: () => setLarge(false) };
}
