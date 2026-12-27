// Puts a drawing or a plot that was already sent back on the chat's pad.
import { dismiss, toast } from "@/components/toaster";
import { api, failure, type Drawing } from "@/lib/api";
import { plots, type PlotDraft } from "@/lib/plot/drafts";
import { readPlot } from "@/lib/plot/state";
import { partsOf } from "@/lib/schema/chat";
import { chatPad, drawings, latestDraft, replaceDraft, setDraft, type PadDraft } from "./pads";
import { unpack } from "./pack";
import { openPad } from "./panel";

/** The same strokes in the same places. */
const same = (a: PadDraft, b: PadDraft) => {
  const all = (d: PadDraft) => d.scene.map((e) => [e.id, e.x, e.y, e.height, e.text]);
  return JSON.stringify(all(a)) === JSON.stringify(all(b));
};
/** Something else was on the pad. */
function offerUndo(said: string, run: () => void) {
  const id = toast(said, { action: { label: "Undo", run: () => (dismiss(id), run()) } });
}

/** `known`: the teacher has seen it, so it only goes along once it has changed. */
export async function continueDrawing(chatId: string | undefined, drawing: Drawing, sent?: PadDraft, known = false) {
  const key = chatPad(chatId);
  try {
    let draft = sent;
    if (!draft) {
      if (!chatId) return;
      const [scene, { open }] = await Promise.all([api.drawing(chatId, drawing.id, "scene"), import("./render")]);
      draft = await open(scene);
    }
    const before = await latestDraft(key);
    const was = drawings.state(key).sent;
    if (before && same(before, draft)) {
      if (was && !known) setDraft(key, before);
      return openPad();
    }
    replaceDraft(key, draft);
    if (known) drawings.markSent(key);
    openPad();
    if (before)
      offerUndo("This replaced what was on the whiteboard.", () => {
        replaceDraft(key, before);
        if (was) drawings.markSent(key);
      });
  } catch (e) {
    toast("Couldn’t open the drawing. " + failure(e), { tone: "error" });
  }
}

/**
 * In the calculator again. The teacher has seen it, so it only goes along once
 * it has changed, unless it `goes` with a message that is being written anew.
 */
export async function continuePlot(chatId: string | undefined, plot: Drawing, { sent, goes = false }: { sent?: PlotDraft; goes?: boolean } = {}) {
  const key = chatPad(chatId);
  try {
    if (!sent && !chatId) return;
    const wanted = sent?.plot ?? readPlot((await unpack(await api.drawing(chatId!, plot.id, "scene")))[0]);
    const there = await plots.latest(key);
    if (there && JSON.stringify(there.plot) === JSON.stringify(wanted)) {
      if (goes) {
        plots.set(key, there);
        plots.leaveOut(key, false);
      }
      return openPad("plot");
    }
    const draft = sent ?? (await (await import("@/lib/plot/render")).renderPlot(wanted));
    if (!draft) throw Error("It is empty.");
    const before = await plots.latest(key);
    const { sent: known, out } = plots.state(key);
    plots.replace(key, draft);
    if (goes) plots.leaveOut(key, false);
    else plots.markSent(key);
    openPad("plot");
    if (!before) return;
    offerUndo("This replaced the plot in the calculator.", () => {
      plots.replace(key, before);
      if (known) plots.markSent(key);
      else if (out) plots.leaveOut(key, true);
    });
  } catch (e) {
    toast("Couldn’t open the plot. " + failure(e), { tone: "error" });
  }
}

/** All that a stored message was sent with, to go with the one written in its place. */
export async function bringBack(chatId: string | undefined, sent: Drawing) {
  const { drawing, plot } = partsOf(sent);
  if (plot?.scene) await continuePlot(chatId, plot, { goes: true });
  if (drawing?.scene) await continueDrawing(chatId, drawing);
}
