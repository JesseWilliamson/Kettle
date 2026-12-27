// The plot of each chat, kept in this browser like the drawings (lib/draw/pads.ts)
// and beside them. A plot isn't used up by sending it, since people go on
// exploring: it stays on the pad, marked as sent, and goes again once it has changed.
import { createPads, takeDrawing, type PadDraft, type PadState, type Sendable } from "@/lib/draw/pads";
import { readPlot, type Plot } from "./state";

/** The plot, and what is sent of it: see renderPlot(). */
export type PlotDraft = Sendable & { plot: Plot };
export type PlotState = PadState<PlotDraft>;

const pads = createPads<PlotDraft>({
  database: "plots",
  revive: (stored) => ({ ...(stored as PlotDraft), plot: readPlot((stored as PlotDraft).plot) }),
  stays: true,
});
/**
 * For the calculator: setMarked(key, true) with every change the person makes,
 * and set(key, draft) once it has been drawn, without a draft when it is empty.
 * Both take the mark "sent" away.
 */
export const plots = {
  ...pads,
  /** A message with it wasn't taken, so it goes with the next one, unless there is something newer to go. */
  giveBack(key: string, draft: PlotDraft) {
    const now = pads.state(key);
    if (now.marked || (now.draft && !now.sent)) return;
    // The open calculator needn't be told when it is the one it shows.
    if (now.draft === draft) pads.set(key, draft);
    else pads.replace(key, draft);
  },
};

/** What goes with a message or an answer from the two pads of a chat. */
export type Along = { drawn?: PadDraft; plotted?: PlotDraft };
/** Both as they are now. Once they are sent, the drawing's pad is to be emptied; the plot is marked by the session. */
export async function takeAlong(key: string): Promise<Along> {
  const [drawn, plotted] = await Promise.all([takeDrawing(key), plots.take(key)]);
  return { drawn, plotted };
}
