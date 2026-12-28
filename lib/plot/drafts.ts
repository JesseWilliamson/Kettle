// The plot of each chat, kept in this browser like the drawings (lib/draw/pads.ts)
// and beside them. A plot isn't used up by sending it, since people go on
// exploring: it stays on the pad, marked as sent, and goes again once it has changed.
import { preferences } from "@/lib/account";
import { VIEW } from "@/lib/schema/timeline";
import { note } from "@/lib/timeline/log";
import { plotChanges, rowsGone } from "@/lib/timeline/plot";
import { looksLike, showsAnother, stepped } from "@/lib/timeline/states";
import { createPads, drawings, takeDrawing, type LivePad, type PadDraft, type PadState, type Sendable } from "@/lib/draw/pads";
import type { Pad } from "./pad";
import { isEmpty, readPlot, type Plot } from "./state";

/** The plot, and what is sent of it: see renderPlot(). */
export type PlotDraft = Sendable & { plot: Plot };
export type PlotState = PadState<PlotDraft>;
/** The open calculator. What is done through `pad` is a step to undo, as if the person had done it; `show` begins anew. */
export type LivePlot = LivePad<PlotDraft> & { readonly pad?: Pad };

const pads = createPads<PlotDraft, LivePlot>({
  database: "plots",
  revive: (stored) => ({ ...(stored as PlotDraft), plot: readPlot((stored as PlotDraft).plot) }),
  stays: true,
});
/**
 * What the person has plotted that has no draft yet, since its picture takes a
 * moment: the newest there is of a pad, whether the calculator is still open or not.
 */
export type Ahead = { key: string; plot: Plot; /** Until its draft is there. */ making?: Promise<void>; /** Only the teacher changed it, so it needn't go with the next message. */ quiet?: boolean };
const ahead = new Map<string, Ahead>();
/** The same for a page that is being left, which has no time for a picture. */
const LEFT = "plot:left:";
function left(key: string, plot?: Plot) {
  try {
    if (plot) preferences.setItem(LEFT + key, JSON.stringify(plot));
    else preferences.removeItem(LEFT + key);
  } catch (e) {
    console.warn("plot storage", e);
  }
}
function settle(key: string) {
  ahead.delete(key);
  left(key);
}

/** What is changed until then on one pad is the teacher's doing. */
let teaching: { key: string; until: number } | undefined;
const opened = new Set<(key: string) => void>();

/**
 * For the calculator: setMarked(key, true) with every change the person makes,
 * and set(key, draft) once it has been drawn, without a draft when it is empty.
 * Both take the mark "sent" away.
 */
export const plots = {
  ...pads,
  /** The person changed it, or the teacher did (see quietly). */
  changed(key: string, plot: Plot) {
    const { sent, draft, marked } = pads.state(key);
    const before = ahead.get(key);
    const byTeacher = teaching?.key === key && performance.now() < teaching.until;
    const was = before?.plot ?? draft?.plot;
    const changes = byTeacher ? [] : plotChanges(was, plot);
    const gone = rowsGone(was, plot, changes);
    const altered = changes.flatMap((c) => c.ids);
    changes.forEach((change) => note(key, change, change.ids[0] === VIEW || gone.includes(change.ids[0])));
    if (changes.length) stepped(key, "plot", { plot }, { at: changes[0].at, to: changes[0].at, gone, altered, moved: altered.filter((id) => id === VIEW) });
    else looksLike(key, "plot", { plot });
    const now = before ?? { key, plot };
    now.plot = plot;
    now.quiet = byTeacher && (before ? before.quiet : sent || !(draft || marked));
    ahead.set(key, now);
    if (now.quiet) return;
    pads.setMarked(key, !isEmpty(plot));
  },
  ahead: (key: string): Ahead | undefined => ahead.get(key),
  /** The draft of `plot` is there. It counts unless another plot was put on the pad meanwhile. */
  made(from: Ahead, plot: Plot, draft?: PlotDraft) {
    if (ahead.get(from.key) !== from) return;
    pads.set(from.key, draft);
    if (from.quiet) pads.markSent(from.key);
    if (from.plot === plot) settle(from.key);
    else if (!from.quiet) pads.setMarked(from.key, !isEmpty(from.plot));
  },
  /** For so long, changes of this pad are the teacher's. What the person has seen to be sent, or never made, isn't sent for them. */
  quietly: (ms: number, key: string) => void (teaching = { key, until: performance.now() + ms }),
  /** Tells when the calculator of a chat has opened. */
  onOpen: (run: (key: string) => void) => void opened.add(run),
  /** What the calculator opens with, and whether that still needs a draft. */
  newest(key: string): { plot?: Plot; undrawn?: boolean } {
    const now = ahead.get(key);
    if (now) return { plot: now.plot };
    try {
      const stored = preferences.getItem(LEFT + key);
      if (stored) return { plot: readPlot(JSON.parse(stored)), undrawn: true };
    } catch (e) {
      console.warn("plot storage", e);
    }
    return { plot: pads.state(key).draft?.plot };
  },
  /** The page is being left. */
  leave: (key: string) => ahead.has(key) && left(key, ahead.get(key)!.plot),
  setLive(pad?: LivePlot) {
    const before = pads.live()?.key;
    pads.setLive(pad);
    if (pad) {
      opened.forEach((run) => run(pad.key));
      looksLike(pad.key, "plot", { plot: plots.newest(pad.key).plot }, pads.state(pad.key).sent);
    }
    // Closed before its draft was there: it still has to go with the next message.
    const undrawn = before === undefined ? undefined : ahead.get(before);
    if (undrawn && !undrawn.quiet) pads.setMarked(undrawn.key, !isEmpty(undrawn.plot));
  },
  replace(key: string, draft?: PlotDraft) {
    settle(key);
    pads.replace(key, draft);
    showsAnother(key, "plot", { plot: draft?.plot });
  },
  async latest(key: string) {
    if (pads.live()?.key !== key) await ahead.get(key)?.making;
    return pads.latest(key);
  },
  async take(key: string) {
    if (ahead.get(key)?.quiet) return;
    if (pads.live()?.key !== key) await ahead.get(key)?.making;
    return pads.take(key);
  },
  move(from: string, to: string) {
    const now = ahead.get(from);
    left(from);
    if (now) {
      ahead.delete(from);
      now.key = to;
      ahead.set(to, now);
    }
    if (teaching?.key === from) teaching.key = to;
    pads.move(from, to);
  },
  forget(chatId: string) {
    for (const key of ahead.keys()) if (key.startsWith(chatId + "/")) settle(key);
    pads.forget(chatId);
  },
  /** A message with it wasn't taken, so it goes with the next one, unless there is something newer to go. */
  giveBack(key: string, draft: PlotDraft) {
    const now = pads.state(key);
    if (now.marked || (now.draft && !now.sent)) return;
    // The open calculator needn't be told when it is the one it shows.
    if (now.draft === draft) pads.set(key, draft);
    else plots.replace(key, draft);
  },
};

/** Which of the two pads of a chat are kept back. */
export const leftOut = (key: string) => ({ board: drawings.state(key).out, plot: plots.state(key).out });
/** What goes with a message or an answer from the two pads of a chat. */
export type Along = { drawn?: PadDraft; plotted?: PlotDraft };
/** Both as they are now. Once they are sent, the session marks them. */
export async function takeAlong(key: string): Promise<Along> {
  const [drawn, plotted] = await Promise.all([takeDrawing(key), plots.take(key)]);
  return { drawn, plotted };
}
