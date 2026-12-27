// Follows the open plot and keeps its draft in drafts.ts current: what is sent
// with the next message, and what is there again after a reload.
import { plots, type PlotDraft } from "./drafts";
import type { Pad } from "./pad";
import { renderPlot } from "./render";
import { isEmpty, type Plot } from "./state";

/** As for a drawing: long enough that a formula isn't drawn letter by letter. */
const SETTLE_MS = 700;

export function keep(pad: () => Pad | undefined, key: () => string) {
  let due: ReturnType<typeof setTimeout> | undefined;
  let dirty = false;
  let rendering: Promise<void> = Promise.resolve();

  function draw(): Promise<void> {
    clearTimeout(due);
    const from = plots.ahead(key());
    if (!dirty || !from) return rendering;
    dirty = false;
    const { plot } = from;
    rendering = rendering
      .then(() => renderPlot(plot))
      .then(
        (next) => plots.made(from, plot, next),
        (e) => console.error("plot", e),
      );
    from.making = rendering;
    return rendering;
  }
  return {
    /** The person changed something: also where they look. */
    changed(plot: Plot) {
      const { draft, marked } = plots.state(key());
      // Looking around on an empty one is nothing to send.
      if (!dirty && !draft && !marked && !plots.ahead(key()) && isEmpty(plot)) return;
      dirty = true;
      plots.changed(key(), plot);
      clearTimeout(due);
      due = setTimeout(draw, SETTLE_MS);
    },
    flush: draw,
    show(draft?: PlotDraft) {
      dirty = false;
      clearTimeout(due);
      pad()?.show(draft?.plot);
    },
  };
}
export type Keeper = ReturnType<typeof keep>;
