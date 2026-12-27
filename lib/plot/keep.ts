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
  /** Counts plots put here from outside: a picture of the one before is out of date. */
  let turn = 0;
  let rendering: Promise<void> = Promise.resolve();

  function draw(): Promise<void> {
    clearTimeout(due);
    const plot = pad()?.store.getState().plot;
    if (!dirty || !plot) return rendering;
    dirty = false;
    const mine = turn;
    rendering = rendering
      .then(() => renderPlot(plot))
      .then(
        // One that has changed since stays marked, until its own picture is there.
        (next) => void (mine === turn && (plots.set(key(), next), dirty && plots.setMarked(key(), true))),
        (e) => console.error("plot", e),
      );
    return rendering;
  }
  return {
    /** The person changed something: also where they look. */
    changed(plot: Plot) {
      const { draft, marked } = plots.state(key());
      // Looking around on an empty one is nothing to send.
      if (!dirty && !draft && !marked && isEmpty(plot)) return;
      dirty = true;
      plots.setMarked(key(), !isEmpty(plot));
      clearTimeout(due);
      due = setTimeout(draw, SETTLE_MS);
    },
    flush: draw,
    show(draft?: PlotDraft) {
      turn++;
      dirty = false;
      clearTimeout(due);
      pad()?.show(draft?.plot);
    },
  };
}
export type Keeper = ReturnType<typeof keep>;
