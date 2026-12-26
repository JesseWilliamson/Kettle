import { useCallback, useRef, type RefObject } from "react";
import { Statement } from "@/components/statement";
import type { Proposition, Recall } from "@/lib/api";
import { bandOf, bands } from "@/lib/graph-data";
import type { Spot } from "@/lib/graph-engine";
import { fromAnswers } from "@/lib/schema/knowledge";

/** How well it is known, in a few words. */
export function known({ provenance }: Proposition, recall?: Recall) {
  if (!recall || bandOf(recall) === "untested") return provenance.some(fromAnswers) ? "No estimate yet" : "Not tested yet";
  const percent = Math.round(recall.now * 100) + " %";
  if (recall.unshown) return percent + (recall.unshown === "gap" ? ", still to learn" : ", explained but not tested yet");
  return percent + " likely to recall";
}

/** Puts the card to the right of its dot and the dot's name. Without room there
    it goes to the left, and on a narrow screen above, or below the name. */
export function placeCard(el: HTMLElement | null, spot?: Spot) {
  const area = el?.offsetParent;
  if (!el || !area || !spot) return;
  const { x, y, r, side, bottom } = spot;
  const [width, height] = [el.offsetWidth, el.offsetHeight];
  const [w, h] = [area.clientWidth, area.clientHeight];
  const within = (n: number, max: number) => Math.max(8, Math.min(n, max - 8));
  const reach = Math.max(r, side) + 12;
  let left = x + reach;
  let top = within((y - r + bottom) / 2 - height / 2, h - height);
  if (left + width > w - 8) left = x - reach - width;
  if (left < 8) {
    left = within(x - width / 2, w - width);
    top = y - r - height - 10;
    if (top < 8) top = bottom + 8;
  }
  el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  el.style.visibility = x < 0 || y < 0 || x > w || y > h ? "hidden" : "";
}

/** What the proposition under the pointer, or the selected one, says. */
export function NodeCard({
  node,
  recall,
  card,
  spot,
}: {
  node: Proposition;
  recall?: Recall;
  card: RefObject<HTMLDivElement | null>;
  spot: RefObject<Spot | undefined>;
}) {
  const mount = useCallback((el: HTMLDivElement | null) => {
    card.current = el;
    placeCard(el, spot.current);
  }, []);
  const band = bandOf(recall);
  return (
    <div ref={mount} role="tooltip" aria-label={node.name} className="pointer-events-none absolute top-0 left-0 z-3 w-max max-w-[min(360px,calc(100%-16px))]">
      <div
        key={node.id}
        className="graph-card rounded-[10px] border border-(--graph-edge) bg-(--graph-pop) px-3.5 py-2.5 text-[15px] leading-[1.5] text-pretty shadow-(--graph-shadow)"
      >
        <p>
          <Statement text={node.statement} />
        </p>
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-(--graph-muted) tabular-nums">
          {band !== "untested" && (
            <i className="size-[7px] rounded-full" style={{ background: bands.find((b) => b.band === band)!.color }} aria-hidden="true" />
          )}
          {known(node, recall)}
        </p>
      </div>
    </div>
  );
}
